import type { GuideConfig } from "@common/components/GuideTour";
import { TABLE_ROW_H, TABLE_THEAD_H } from "@common/components/BaseTable";
import { Button } from "@common/components/Button";
import { Pagination } from "@common/components/Pagination";
import { SearchInput } from "@common/components/SearchInput";
import { TableBlock } from "@common/components/TableBlock";
import { TableEmptyState } from "@common/components/TableEmptyState";
import { usePagedNav } from "@common/hooks/usePagedNav";
import { useThemeStore } from "@common/stores/themeStore";
import axios from "axios";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { RelationMap, type MapFocus } from "../components/RelationMap";
import { PageShell } from "../components/PageShell";
import { JOB_STATUS } from "../constants";
import { StatusBadge } from "../components/StatusBadge";
import { useLoadError } from "../hooks/useLoadError";
import { ControlPanel } from "../panels/ControlPanel";
import { ProjectPanel } from "../panels/ProjectPanel";
import { QueuePanel } from "../panels/QueuePanel";
import { RunJobs } from "../panels/RunJobs";
import { getCurrent, getProject, listProjects, listRunJobs, listRuns } from "../services/buildService";
import type { CurrentRuns, Job, ProjectDetail, ProjectItem, Run, RunFilters } from "../types/build";
import { activeTriggerIds, activeTriggerNames, countByStatus, nowStates, runStates } from "../utils/chain";
import { loadFailText } from "../utils/error";
import { filterProjects } from "../utils/projects";
import { canExpand, countsText, isActive, pollMs, runState } from "../utils/runs";
import { shortTime } from "../utils/time";

const PAGE_SIZE = 20;
const COLS = 6;
const NOW_LABEL = "지금 진행 중인 연쇄 빌드";

const RUNS_GUIDE: GuideConfig = {
  id: "build/runs@4",
  steps: [
    { target: "sidebar", title: "메뉴", body: "연쇄 빌드가 기본 화면이고, 권한이 있으면 룰 동기화가 보입니다." },
    { target: "runs-control", title: "연쇄 빌드 상태", body: "AutoFlow 연쇄 빌드가 동작 중인지, 일시중지나 정지인지 보여 줍니다. 마지막으로 누가 언제 왜 바꿨는지와, 지금 빌드 중인 프로젝트 · 대기 수도 여기 있습니다." },
    { target: "runs-control-buttons", title: "상태 바꾸기", body: "일시중지는 새 릴리스를 대기열에 쌓아 두고, 정지는 대기 중인 것을 취소하고 새 릴리스를 건너뜁니다. 어느 쪽이든 지금 빌드 중인 것은 끝까지 가고 배포 신호는 계속 나갑니다. 바꿀 때 이유를 적어야 합니다." },
    { target: "runs-map", title: "의존 관계 맵", body: "점 하나가 프로젝트, 선이 의존입니다. 모양은 유형, 크기는 릴리스되면 다시 빌드되는 프로젝트 수, 색은 연쇄 빌드 상태(빌드 중 · 대기 · 성공 · 실패 …)이고 이름 아래에 대기 순번 · 빌드 시간이 붙습니다. 가는 청록 선이 이 연쇄에 걸린 연결입니다. 끌어서 옮기고 휠로 확대하며, 진행 중이면 10초마다 색이 저절로 바뀝니다. 범례는 왼쪽 아래, 전체 화면(Full)은 오른쪽 아래에 있습니다." },
    { target: "runs-search", title: "프로젝트 찾기", body: "이름을 입력하면 맞는 점만 밝게 남고, Enter 를 누르면 첫 번째 것을 고릅니다." },
    { target: "runs-project", title: "프로젝트 정보", body: "릴리스되면 다시 빌드되는 프로젝트(순서대로), 자동으로 다시 빌드되지 않는 프로젝트, 직접 쓰는 프로젝트입니다. 실패했으면 여기서 로그도 볼 수 있습니다. 이름을 누르면 그 프로젝트로 넘어갑니다." },
    { target: "runs-table", title: "연쇄 빌드 기록", body: "한 줄이 릴리스 한 건입니다. 줄을 누르면 위 맵이 그 릴리스의 결과로 칠해지고(\"지금 상태로\"로 돌아옴), 왼쪽 ▶ 를 누르면 다시 빌드된 프로젝트 목록과 실패 로그가 펼쳐집니다." },
  ],
};

/** 연쇄 빌드 — 상태 · 의존 관계 맵(+ 겹쳐 뜨는 프로젝트 정보) · 기록. */
export function RunsPage() {
  const { theme } = useThemeStore();
  const c = theme.colors;

  // ── 기록 거르기: 이름은 Enter(또는 칸을 벗어날 때) 적용 ──
  const [nameDraft, setNameDraft] = useState("");
  const [filters, setFilters] = useState<RunFilters>({});
  const applyName = () => {
    const name = nameDraft.trim() || undefined;
    if (name !== filters.project_name) setFilters({ ...filters, project_name: name });
  };
  const key = JSON.stringify(filters);

  // ── 기록 표 ──
  const { error: loadError, track } = useLoadError();
  const fetcher = useCallback(
    (cursor: string | undefined, snap: number | undefined, size: number) =>
      // 첫 페이지는 snapshot_idx 를 보내지 않는다 — 새로 고칠 때 그 사이 들어온 릴리스가 맨 위에 보이게
      track(listRuns(filters, cursor, cursor === undefined ? undefined : snap, size)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, track],
  );
  const nav = usePagedNav<Run>({ fetcher, size: PAGE_SIZE, deps: [key] });

  // ── 상태 · 지금 진행 중 ──
  const [current, setCurrent] = useState<CurrentRuns | null>(null);
  const [currentError, setCurrentError] = useState<string | null>(null);
  const loadCurrent = useCallback(
    () =>
      getCurrent()
        .then((cur) => {
          setCurrent(cur);
          setCurrentError(null);
        })
        .catch((e: unknown) => setCurrentError(loadFailText(e))),
    [],
  );
  useEffect(() => {
    void loadCurrent();
  }, [loadCurrent]);

  // ── 자동 새로 고침: 진행 중 10초, 아니면 30초. 보고 있는 페이지 그대로, 기존 줄을 둔 채 바꿔 끼운다(nav.refresh).
  //    탭이 가려져 있으면 쉰다 (아무도 안 보는 탭이 세션을 늘리거나 여러 탭이 같이 토큰을 갱신하지 않게) ──
  const [tick, setTick] = useState(0);
  const refreshRef = useRef(nav.refresh);
  refreshRef.current = nav.refresh;
  const refreshAll = useCallback(async () => {
    await Promise.all([loadCurrent(), refreshRef.current()]);
    setTick((t) => t + 1);
  }, [loadCurrent]);
  const interval = pollMs(current);
  useEffect(() => {
    const t = window.setInterval(() => {
      if (!document.hidden) void refreshAll();
    }, interval);
    // 다른 탭에 있다가 돌아오면 바로 한 번
    const onVisible = () => {
      if (!document.hidden) void refreshAll();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [interval, refreshAll]);

  // ── 맵: 룰(프로젝트 · 의존)은 한 번만 읽는다. 상태만 바뀌는 새로 고침에는 배치가 그대로다 ──
  const [projects, setProjects] = useState<ProjectItem[] | null>(null);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  useEffect(() => {
    listProjects()
      .then((p) => {
        setProjects(p.items);
        setProjectsError(null);
      })
      .catch((e: unknown) => setProjectsError(loadFailText(e)));
  }, []);
  const known = useMemo(() => new Set((projects ?? []).map((p) => p.project_id)), [projects]);

  // 지금 진행 중인 연쇄에서 이미 끝난 것 — 진행 중인 릴리스(trigger)의 job 목록
  const triggerIds = activeTriggerIds(current);
  const triggerKey = triggerIds.join(",");
  const [activeJobs, setActiveJobs] = useState<Job[]>([]);
  useEffect(() => {
    if (triggerKey === "") {
      setActiveJobs([]);
      return;
    }
    let alive = true;
    Promise.all(triggerKey.split(",").map((id) => listRunJobs(Number(id))))
      .then((pages) => alive && setActiveJobs(pages.flatMap((p) => p.items)))
      .catch(() => {}); // 못 읽으면 앞 내용을 둔다 — 빌드 중 · 대기는 current 로 충분하다
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triggerKey, tick]);

  // 기록에서 고른 릴리스 — 맵을 그 결과로 칠한다
  const [viewRun, setViewRun] = useState<Run | null>(null);
  const [viewJobs, setViewJobs] = useState<Job[] | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);
  // 표가 새로 고쳐지면 고른 줄도 새 내용으로 (진행 중인 릴리스를 골랐을 때)
  const viewLatest = viewRun ? (nav.items.find((r) => r.id === viewRun.id) ?? viewRun) : null;
  const viewId = viewRun?.id ?? null;
  const viewSig = viewLatest ? `${JSON.stringify(viewLatest.counts)}|${viewLatest.done_at}|${viewLatest.done_at === null ? tick : 0}` : "";
  useEffect(() => {
    setViewJobs(null);
    setViewError(null);
  }, [viewId]);
  useEffect(() => {
    if (viewId === null) return;
    let alive = true;
    listRunJobs(viewId)
      .then((p) => {
        if (!alive) return;
        setViewJobs(p.items);
        setViewError(null);
      })
      .catch((e: unknown) => alive && setViewError(loadFailText(e)));
    return () => {
      alive = false;
    };
  }, [viewId, viewSig]);

  const states = useMemo(() => (viewRun ? runStates(viewJobs ?? []) : nowStates(current, activeJobs)), [viewRun, viewJobs, current, activeJobs]);
  const origins = useMemo(() => {
    if (viewRun) return new Set([viewRun.project_id]);
    const names = new Set(activeTriggerNames(current));
    return new Set((projects ?? []).filter((p) => names.has(p.project_name)).map((p) => p.project_id));
  }, [viewRun, current, projects]);
  // 룰에서 빠진 프로젝트의 job 은 맵에 노드가 없다 — 맵 아래에 따로 적는다
  const offGraph = useMemo(
    () => (projects === null ? [] : [...states.values()].filter((st) => !known.has(st.job.project_id))),
    [states, known, projects],
  );
  const originNames = viewRun ? [] : activeTriggerNames(current);
  const viewLabel = viewRun ? `${shortTime(viewRun.created_at)} ${viewRun.project_name} 릴리스` : NOW_LABEL;

  // ── 고른 프로젝트 (주소 ?project=<id>) ──
  const [params, setParams] = useSearchParams();
  const selectedId = Number(params.get("project")) || null;
  const pick = useCallback(
    (id: number | null) => {
      setParams(id === null ? {} : { project: String(id) });
    },
    [setParams],
  );
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  useEffect(() => {
    if (selectedId === null) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    let alive = true;
    setDetailLoading(true);
    getProject(selectedId)
      .then((d) => {
        if (!alive) return;
        setDetail(d);
        setDetailError(null);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setDetail(null);
        setDetailError(axios.isAxiosError(e) && e.response?.status === 404 ? "룰에 없는 프로젝트입니다." : loadFailText(e));
      })
      .finally(() => alive && setDetailLoading(false));
    return () => {
      alive = false;
    };
  }, [selectedId]);
  const focus = useMemo<MapFocus | null>(() => {
    if (selectedId === null) return null;
    const mine = detail?.project.project_id === selectedId ? detail : null;
    return {
      selectedId,
      rebuild: new Set((mine?.rebuild_order ?? []).map((r) => r.project_id)),
      related: new Set([...(mine?.dependencies ?? []), ...(mine?.not_rebuilt ?? [])].map((r) => r.project_id)),
    };
  }, [selectedId, detail]);

  // ── 맵 이름 검색 ──
  const [search, setSearch] = useState("");
  const matched = useMemo(() => (search.trim() === "" ? null : filterProjects(projects ?? [], search, undefined)), [projects, search]);
  const matches = useMemo(() => (matched === null ? null : new Set(matched.map((p) => p.project_id))), [matched]);

  // ── 기록 표: 펼친 줄 ──
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const toggle = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const graphRef = useRef<HTMLDivElement>(null);
  const showRun = (r: Run) => {
    if (viewRun?.id === r.id) {
      setViewRun(null);
      return;
    }
    setViewRun(r);
    graphRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  };

  const th = { padding: "0 16px", whiteSpace: "nowrap" as const, height: `${TABLE_THEAD_H}px`, boxSizing: "border-box" as const };
  const td = { padding: "0 16px", whiteSpace: "nowrap" as const, height: `${TABLE_ROW_H}px`, boxSizing: "border-box" as const };
  const muted = { color: c.textMuted, fontSize: theme.fontSize.sm };

  return (
    <PageShell title="연쇄 빌드" guide={RUNS_GUIDE}>
      <ControlPanel control={current?.control ?? null} waitingCount={current?.waiting.length ?? 0} onChanged={() => void refreshAll()}>
        <QueuePanel current={current} error={currentError} />
      </ControlPanel>

      <div ref={graphRef} style={{ display: "flex", flexDirection: "column", gap: "8px", flexShrink: 0 }}>
        {projectsError && (
          <span role="alert" style={{ color: c.danger }}>
            {projectsError}
          </span>
        )}
        <RelationMap
          projects={projects ?? []}
          states={states}
          origins={origins}
          focus={focus}
          matches={matches}
          onSelect={pick}
          counts={countByStatus(states)}
          header={
            <>
              <b aria-live="polite" style={{ fontSize: theme.fontSize.base, fontWeight: 700 }}>
                {viewLabel}
              </b>
              {viewRun ? (
                <>
                  <StatusBadge meta={runState(viewLatest ?? viewRun)} />
                  {canExpand(viewRun) && <span style={muted}>{countsText((viewLatest ?? viewRun).counts)}</span>}
                  <Button type="button" variant="secondary" onClick={() => setViewRun(null)} style={{ padding: "2px 10px", fontSize: theme.fontSize.sm }}>
                    지금 상태로
                  </Button>
                </>
              ) : (
                <span style={muted}>
                  {projects === null && !projectsError
                    ? "불러오는 중..."
                    : isActive(current)
                      ? `${originNames.length > 0 ? `· ${originNames.join(" · ")} 릴리스 ` : ""}· ${interval / 1000}초마다 새로 고침`
                      : "· 없음 — 아래 기록에서 줄을 누르면 그 결과를 볼 수 있습니다"}
                </span>
              )}
              {viewError && (
                <span role="alert" style={{ color: c.danger, fontSize: theme.fontSize.sm }}>
                  {viewError}
                </span>
              )}
              {matched !== null && (
                <span style={{ ...muted, width: "100%" }}>
                  {matched.length > 0 ? `${matched.length}개 맞음 — Enter 를 누르면 ${matched[0].project_name} 선택` : "맞는 프로젝트가 없습니다"}
                </span>
              )}
            </>
          }
          tools={
            <SearchInput
              data-guide="runs-search"
              aria-label="프로젝트 이름 찾기"
              placeholder="프로젝트 찾기 (Enter)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matched && matched.length > 0) {
                  pick(matched[0].project_id);
                  setSearch("");
                }
                if (e.key === "Escape") setSearch("");
              }}
              style={{ width: "150px", padding: "3px 8px", fontSize: "11px" }}
            />
          }
          panel={
            selectedId !== null ? (
              <ProjectPanel
                selectedId={selectedId}
                detail={detail}
                loading={detailLoading}
                error={detailError}
                known={known}
                onPick={pick}
                state={states.get(selectedId)}
                viewLabel={viewLabel}
              />
            ) : null
          }
        />
        {offGraph.length > 0 && (
          <div aria-label="맵에 없는 프로젝트" style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", fontSize: theme.fontSize.sm, color: c.text }}>
            <span style={muted}>룰에 없어 맵에 없는 프로젝트:</span>
            {offGraph.map((st) => (
              <span key={st.job.id} style={{ display: "inline-flex", gap: "4px", alignItems: "center" }}>
                <b style={{ fontWeight: 600 }}>{st.job.project_name}</b>
                <StatusBadge meta={JOB_STATUS[st.job.status]} />
              </span>
            ))}
            <span style={muted}>— 자세한 내용은 아래 기록에서 ▶ 로 펼쳐 보세요.</span>
          </div>
        )}
      </div>

      <div data-guide="runs-filter" style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap", flexShrink: 0, marginTop: "8px" }}>
        <b style={{ fontSize: theme.fontSize.lg, fontWeight: 700, color: c.text }}>기록</b>
        <SearchInput
          aria-label="원인 프로젝트"
          placeholder="원인 프로젝트 (Enter)"
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") applyName();
          }}
          onBlur={applyName}
        />
        <label htmlFor="runs-failed" style={{ display: "inline-flex", gap: "6px", alignItems: "center", color: c.text, fontSize: theme.fontSize.base }}>
          <input
            id="runs-failed"
            type="checkbox"
            checked={filters.failed === 1}
            onChange={(e) => setFilters({ ...filters, failed: e.target.checked ? 1 : undefined })}
          />
          실패만
        </label>
        <span style={muted}>한 줄 = 릴리스 한 건. 줄을 누르면 맵에 그 결과를 칠하고, ▶ 를 누르면 다시 빌드된 프로젝트를 펼칩니다.</span>
      </div>

      <TableBlock guide="runs-table" style={{ flex: "none", minHeight: "240px" }}>
        {loadError && nav.items.length > 0 && (
          <span role="alert" style={{ color: c.danger, fontSize: theme.fontSize.sm, marginBottom: "8px" }}>
            {loadError} (아래는 마지막으로 읽은 내용입니다)
          </span>
        )}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", color: c.text, fontSize: theme.fontSize.base, textAlign: "center" }}>
            <thead>
              <tr style={{ borderBottom: `2px solid ${c.surfaceMuted}`, height: `${TABLE_THEAD_H}px` }}>
                <th style={{ ...th, width: "28px", padding: "0 0 0 12px" }} aria-label="펼치기" />
                <th style={th}>시작</th>
                <th style={th}>원인 프로젝트</th>
                <th style={th}>대상 수</th>
                <th style={th}>결과</th>
                <th style={th}>끝</th>
              </tr>
            </thead>
            <tbody>
              {nav.items.map((r) => {
                const expandable = canExpand(r);
                const open = expandable && expanded.has(r.id);
                const viewing = viewRun?.id === r.id;
                return (
                  <Fragment key={r.id}>
                    <tr
                      aria-selected={viewing}
                      title={viewing ? "맵에 표시 중 — 다시 누르면 지금 상태로" : "누르면 맵에 이 릴리스의 결과를 칠합니다"}
                      onClick={() => showRun(r)}
                      style={{
                        borderBottom: `1px solid ${c.surfaceMuted}`,
                        cursor: "pointer",
                        height: `${TABLE_ROW_H}px`,
                        background: viewing ? c.surfaceMuted : "transparent",
                        boxShadow: viewing ? `inset 3px 0 0 ${c.primary}` : undefined,
                      }}
                    >
                      <td style={{ ...td, padding: "0 0 0 12px" }}>
                        {expandable && (
                          <button
                            type="button"
                            aria-expanded={open}
                            aria-label={`${r.project_name} 릴리스 ${open ? "접기" : "펼치기"}`}
                            title={open ? "접기" : "다시 빌드된 프로젝트 펼치기"}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggle(r.id);
                            }}
                            style={{
                              border: `1px solid ${c.border}`,
                              borderRadius: theme.radius.sm,
                              background: c.surface,
                              color: c.text,
                              cursor: "pointer",
                              padding: "2px 7px",
                              fontSize: theme.fontSize.sm,
                            }}
                          >
                            {open ? "▼" : "▶"}
                          </button>
                        )}
                      </td>
                      <td style={td} title={r.created_at}>
                        {shortTime(r.created_at)}
                      </td>
                      <td style={td}>
                        <b style={{ fontWeight: 600 }}>{r.project_name}</b>
                        {r.ref && <span style={{ color: c.textMuted, fontSize: theme.fontSize.sm, fontFamily: "monospace" }}> {r.ref}</span>}
                        {viewing && <span style={{ color: c.primary, fontSize: theme.fontSize.sm, fontWeight: 700 }}> · 맵에 표시 중</span>}
                      </td>
                      <td style={td}>{r.job_count}</td>
                      <td style={td}>
                        <span style={{ display: "inline-flex", gap: "8px", alignItems: "center" }}>
                          <StatusBadge meta={runState(r)} />
                          {expandable && <span style={muted}>{countsText(r.counts)}</span>}
                        </span>
                      </td>
                      <td style={td} title={r.done_at ?? undefined}>
                        {expandable ? shortTime(r.done_at) : "-"}
                      </td>
                    </tr>
                    {open && (
                      <tr style={{ borderBottom: `1px solid ${c.surfaceMuted}` }}>
                        <td colSpan={COLS} style={{ padding: 0, maxWidth: 0 }}>
                          <RunJobs run={r} tick={tick} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {nav.loading && nav.items.length === 0 && <TableEmptyState>불러오는 중...</TableEmptyState>}
        {!nav.loading && loadError && nav.items.length === 0 && (
          <TableEmptyState>
            <span role="alert" style={{ color: c.danger }}>
              {loadError}
            </span>
          </TableEmptyState>
        )}
        {!nav.loading && !loadError && nav.items.length === 0 && (
          <TableEmptyState>{filters.project_name || filters.failed ? "조건에 맞는 기록이 없습니다." : "연쇄 빌드 기록이 없습니다."}</TableEmptyState>
        )}
        <div style={{ marginTop: "auto" }}>
          <Pagination
            page={nav.page}
            totalPages={nav.totalPages}
            total={nav.total}
            totalCapped={nav.totalCapped}
            hasPrev={nav.hasPrev}
            hasNext={nav.hasNext}
            onPrev={nav.prev}
            onNext={nav.next}
            loading={nav.loading}
          />
        </div>
      </TableBlock>
    </PageShell>
  );
}
