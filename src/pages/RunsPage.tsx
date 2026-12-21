import { ErrorBanner } from "@common/components/ErrorBanner";
import type { GuideConfig } from "@common/components/GuideTour";
import { SearchInput } from "@common/components/SearchInput";
import { usePagedNav } from "@common/hooks/usePagedNav";
import { useThemeStore } from "@common/stores/themeStore";
import axios from "axios";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { mapPalette } from "../components/mapColors";
import { PageShell } from "../components/PageShell";
import { RelationMap, type MapFocus } from "../components/RelationMap";
import { useLoadError } from "../hooks/useLoadError";
import { ChainPanel } from "../panels/ChainPanel";
import { ControlPanel } from "../panels/ControlPanel";
import { HistoryRail } from "../panels/HistoryRail";
import { LogModal } from "../panels/LogModal";
import { ProjectPanel } from "../panels/ProjectPanel";
import { QueuePanel } from "../panels/QueuePanel";
import { getCurrent, getPipelines, getProject, listProjects, listRunJobs, listRuns } from "../services/buildService";
import type { ActivePipeline, CurrentRuns, Job, ProjectDetail, ProjectItem, Run, RunFilters } from "../types/build";
import { activeTriggerIds, activeTriggerNames, countByStatus, nowStates, runStates } from "../utils/chain";
import { loadFailText } from "../utils/error";
import { filterProjects } from "../utils/projects";
import { countsText, isActive, pollMs, runSpan } from "../utils/runs";
import { shortTime } from "../utils/time";

const PAGE_SIZE = 20;
const NOW_LABEL = "지금 진행 중인 연쇄 빌드";
/** 본문이 이보다 좁으면 기록 레일을 맵 위 가로 목록으로 올린다 */
const NARROW_PX = 1100;
/** 본문이 이만큼 넓으면 연쇄 요약을 처음부터 열어 둔다 (레일 + 요약을 빼고도 맵이 넉넉하다) */
const ROOMY_PX = 1360;

const RUNS_GUIDE: GuideConfig = {
  id: "build/runs@8",
  steps: [
    { target: "sidebar", title: "메뉴", body: "빌드 현황의 연쇄 빌드가 기본 화면이고, 권한이 있으면 빌드 설정에 프로젝트 등록이 보입니다." },
    { target: "runs-control", title: "연쇄 빌드 상태", body: "AutoFlow 연쇄 빌드가 동작 중인지, 일시중지나 정지인지 한 줄로 보여 줍니다. 지금 빌드 중인 프로젝트 · 대기 수와, 마지막으로 누가 언제 왜 바꿨는지도 같은 줄에 있습니다. 일시중지 · 정지면 아래에 색 띠로 영향을 알립니다." },
    { target: "runs-control-buttons", title: "상태 바꾸기", body: "일시중지는 새 릴리스를 대기열에 쌓아 두고, 정지는 대기 중인 것을 취소하고 새 릴리스를 건너뜁니다. 어느 쪽이든 지금 빌드 중인 것은 끝까지 가고 배포 신호는 계속 나갑니다. 바꿀 때 이유를 적어야 합니다." },
    { target: "runs-rail", title: "기록", body: "맨 위 '지금' 은 진행 중인 연쇄 빌드, 그 아래는 지난 릴리스입니다. 항목을 누르면 오른쪽 맵이 그때의 결과로 칠해지고, 다시 빌드된 프로젝트 목록이 맵 오른쪽에 뜹니다. 가는 막대는 성공 · 실패 비율이고 왼쪽 빨간 선은 실패가 있다는 표시입니다. 위아래 화살표로 옮기고 Enter 로 고릅니다." },
    { target: "runs-map", title: "의존 관계 맵", body: "왼쪽 '바탕' 칸이 아무것도 쓰지 않는 프로젝트이고, 오른쪽 칸으로 갈수록 그것을 쓰는 프로젝트입니다(1단계, 2단계 …). 아무와도 이어지지 않은 프로젝트는 맨 아래 '의존 없음' 줄에 있습니다. 점 하나가 프로젝트, 선이 의존입니다. 모양은 유형, 크기는 릴리스되면 다시 빌드되는 프로젝트 수, 색은 연쇄 빌드 상태(빌드 중 · 대기 · 성공 · 실패 …)이고 이름 아래에 대기 순번 · 빌드 시간이 붙습니다. 연쇄 빌드가 아니어도 GitLab 에서 빌드가 돌고 있는 프로젝트는 퍼지는 고리와 함께 'master 빌드 중 3분' 처럼 브랜치 이름이 붙습니다. 대기 중인 프로젝트는 곧 돌 차례일수록 선명하고, 다음 차례에는 고리와 '다음' 이 붙습니다. 끌어서 옮기고 휠로 확대하며, 위 줄의 '맞춤' · '전체 화면' 을 씁니다. 범례는 맵 아래에 있습니다. 점을 누르면 그 프로젝트가 릴리스될 때 다시 빌드되는 프로젝트가 나오고, 실패한 프로젝트는 '로그 보기' 로 넓은 창에서 로그를 봅니다." },
    { target: "runs-search", title: "프로젝트 찾기", body: "이름을 입력하면 맞는 점만 밝게 남고, Enter 를 누르면 첫 번째 것을 고릅니다." },
  ],
};

/** 연쇄 빌드 — 상태 줄 · [기록 레일 | 관계 맵(+ 겹쳐 뜨는 연쇄 요약 · 프로젝트 정보)]. 한 화면에 들어온다. */
export function RunsPage() {
  const { theme, isDarkMode } = useThemeStore();
  const c = theme.colors;
  const pal = useMemo(() => mapPalette(c, isDarkMode), [c, isDarkMode]);

  // ── 기록 거르기: 이름은 Enter(또는 칸을 벗어날 때) 적용 ──
  const [nameDraft, setNameDraft] = useState("");
  const [filters, setFilters] = useState<RunFilters>({});
  const applyName = () => {
    const name = nameDraft.trim() || undefined;
    if (name !== filters.project_name) setFilters({ ...filters, project_name: name });
  };
  const key = JSON.stringify(filters);

  // ── 기록 목록 ──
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

  // ── 프로젝트 자체 빌드: 대기열에 없는 GitLab 파이프라인(사람이 릴리스한 것 등). 못 읽으면 앞 내용을 둔다 ──
  const [pipes, setPipes] = useState<ActivePipeline[]>([]);
  const loadPipes = useCallback(
    () =>
      getPipelines()
        .then((p) => setPipes(p.items))
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    void loadPipes();
  }, [loadPipes]);

  // ── 자동 새로 고침: 진행 중 10초, 아니면 30초. 보고 있는 페이지 그대로, 기존 줄을 둔 채 바꿔 끼운다(nav.refresh).
  //    탭이 가려져 있으면 쉰다 (아무도 안 보는 탭이 세션을 늘리거나 여러 탭이 같이 토큰을 갱신하지 않게) ──
  const [tick, setTick] = useState(0);
  const refreshRef = useRef(nav.refresh);
  refreshRef.current = nav.refresh;
  const refreshAll = useCallback(async () => {
    await Promise.all([loadCurrent(), loadPipes(), refreshRef.current()]);
    setTick((t) => t + 1);
  }, [loadCurrent, loadPipes]);
  const interval = pollMs(current, pipes.length > 0);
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
  const loadProjects = useCallback(() => {
    setProjectsError(null);
    listProjects()
      .then((p) => {
        setProjects(p.items);
        setProjectsError(null);
      })
      .catch((e: unknown) => setProjectsError(loadFailText(e)));
  }, []);
  useEffect(() => loadProjects(), [loadProjects]);
  const typeById = useMemo(() => new Map((projects ?? []).map((p) => [p.project_id, p.project_type])), [projects]);
  const nameById = useMemo(() => new Map((projects ?? []).map((p) => [p.project_id, p.project_name])), [projects]);
  const known = useMemo(() => new Set(typeById.keys()), [typeById]);
  const typeOf = useCallback((id: number) => typeById.get(id), [typeById]);

  // 지금 진행 중인 연쇄 — 진행 중인 릴리스(trigger)의 job 목록 (이미 끝난 것 포함)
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

  // ── 주소: ?run=<id> 고른 연쇄(없으면 지금), ?project=<id> 고른 프로젝트 ──
  const [params, setParams] = useSearchParams();
  const viewId = Number(params.get("run")) || null;
  const selectedId = Number(params.get("project")) || null;
  const go = useCallback(
    (next: { run?: number | null; project?: number | null }) => {
      setParams((prev) => {
        const p = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(next)) {
          if (v === null || v === undefined) p.delete(k);
          else p.set(k, String(v));
        }
        return p;
      });
    },
    [setParams],
  );
  const pick = useCallback((id: number | null) => go({ project: id }), [go]);

  // 기록에서 고른 릴리스 — 맵을 그 결과로 칠한다. 목록의 다른 쪽에 있어도(주소로 들어옴) job 만으로 칠할 수 있다
  const viewRun = viewId !== null ? (nav.items.find((r) => r.id === viewId) ?? null) : null;
  const [viewJobs, setViewJobs] = useState<Job[] | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);
  // 목록이 새로 고쳐져 집계가 바뀌면 다시 읽는다 (진행 중인 릴리스를 골랐을 때는 새로 고침마다)
  const viewSig = viewRun ? `${JSON.stringify(viewRun.counts)}|${viewRun.done_at}|${viewRun.done_at === null ? tick : 0}` : "";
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

  const active = isActive(current);
  const originNames = useMemo(() => activeTriggerNames(current), [current]);
  /** 고른 연쇄의 원인 프로젝트 이름 (목록에 없으면 job 에서 읽는다) */
  const viewName = viewRun?.project_name ?? viewJobs?.[0]?.trigger_project_name ?? null;
  const states = useMemo(() => (viewId !== null ? runStates(viewJobs ?? []) : nowStates(current, activeJobs)), [viewId, viewJobs, current, activeJobs]);
  // GitLab 빌드는 "지금" 을 볼 때만 칠한다 — 과거 릴리스를 고르면 그때의 결과만
  const builds = useMemo(() => new Map(viewId === null ? pipes.map((p) => [p.project_id, p]) : []), [viewId, pipes]);
  const ownBuilds = useMemo(
    () => pipes.filter((p) => !states.has(p.project_id) && typeById.has(p.project_id)).map((p) => ({ ...p, project_name: nameById.get(p.project_id) ?? String(p.project_id) })),
    [pipes, states, typeById, nameById],
  );
  const origins = useMemo(() => {
    const names = new Set(viewId !== null ? (viewName ? [viewName] : []) : originNames);
    if (viewRun) return new Set([viewRun.project_id]);
    return new Set((projects ?? []).filter((p) => names.has(p.project_name)).map((p) => p.project_id));
  }, [viewId, viewRun, viewName, originNames, projects]);
  /** 요약 패널 · 로그 창이 쓰는, 지금 보고 있는 연쇄의 job 목록(빌드 순서) */
  const chainJobs = useMemo<Job[] | null>(() => {
    if (viewId !== null) return viewJobs;
    if (!current) return null;
    return activeJobs.length > 0 ? activeJobs : [current.building, ...current.waiting].filter((j): j is Job => j !== null);
  }, [viewId, viewJobs, current, activeJobs]);
  const viewLabel = viewId !== null ? `${viewRun ? `${shortTime(viewRun.created_at)} ` : ""}${viewName ?? ""} 릴리스` : NOW_LABEL;

  // ── 고른 프로젝트 ──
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
        setDetailError(axios.isAxiosError(e) && e.response?.status === 404 ? "등록되지 않은 프로젝트입니다." : loadFailText(e));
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

  // ── 연쇄 요약 패널: 닫을 수 있고, 기록 항목을 다시 누르면 열린다 ──
  //    처음에는 맵이 넉넉할 때만 열어 둔다(좁으면 맵을 가리므로 닫아 두고, 기록 항목을 누르면 연다)
  const [summaryChoice, setSummaryOpen] = useState<boolean | null>(null);
  const selectRun = (id: number | null) => {
    setSummaryOpen(true);
    go({ run: id, project: null });
  };
  /** 요약을 보여 줄 연쇄가 있는가 — "지금" 인데 진행 중인 것이 없으면 없다 */
  const hasChain = viewId !== null || active;
  const chainTitle = viewId !== null ? (viewName ?? "…") : originNames.join(", ") || "연쇄 빌드";

  // ── 실패 로그 창 ──
  const [logJobId, setLogJobId] = useState<number | null>(null);
  const logJobs = useMemo(() => (chainJobs ?? []).filter((j) => j.has_log), [chainJobs]);
  const openLog = useCallback((job: Job) => setLogJobId(job.id), []);

  // ── 좁은 화면이면 레일을 맵 위로 ──
  const boardRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const [roomy, setRoomy] = useState(false);
  useEffect(() => {
    const el = boardRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const read = () => {
      setNarrow(el.clientWidth > 0 && el.clientWidth < NARROW_PX);
      setRoomy(el.clientWidth >= ROOMY_PX);
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const summaryOpen = summaryChoice ?? roomy;
  const muted = { color: c.textMuted, fontSize: theme.fontSize.sm };
  const loadingMap = projects === null && !projectsError;
  const startedAt = viewId !== null ? (viewRun?.created_at ?? viewJobs?.[0]?.created_at ?? null) : (chainJobs?.[0]?.created_at ?? null);

  return (
    <PageShell title="연쇄 빌드" description="릴리스가 나면 그 프로젝트를 쓰는 프로젝트를 AutoFlow 가 차례로 다시 빌드합니다" guide={RUNS_GUIDE}>
      <ControlPanel control={current?.control ?? null} waitingCount={current?.waiting.length ?? 0} onChanged={() => void refreshAll()}>
        <QueuePanel current={current} error={currentError} ownBuilds={ownBuilds} />
      </ControlPanel>

      {projectsError && <ErrorBanner inCard={false} onRetry={loadProjects}>{projectsError}</ErrorBanner>}

      {/* 기록 레일과 맵을 한 카드 위에 — 화면의 나머지 높이를 채운다 */}
      <div
        ref={boardRef}
        style={{
          display: "flex",
          flexDirection: narrow ? "column" : "row",
          flex: 1,
          minHeight: narrow ? "640px" : "520px",
          minWidth: 0,
          overflow: "hidden",
          background: c.surface,
          border: `1px solid ${c.border}`,
          borderRadius: theme.radius.lg,
        }}
      >
        <HistoryRail
          current={current}
          originNames={originNames}
          runs={nav.items}
          selectedId={viewId}
          onSelect={selectRun}
          nameDraft={nameDraft}
          onNameDraft={setNameDraft}
          onApplyName={applyName}
          failedOnly={filters.failed === 1}
          onFailedOnly={(v) => setFilters({ ...filters, failed: v ? 1 : undefined })}
          loading={nav.loading}
          error={loadError}
          filtered={Boolean(filters.project_name || filters.failed)}
          page={nav.page}
          totalPages={nav.totalPages}
          total={nav.total}
          totalCapped={nav.totalCapped}
          hasPrev={nav.hasPrev}
          hasNext={nav.hasNext}
          onPrev={nav.prev}
          onNext={nav.next}
          horizontal={narrow}
        />
        <RelationMap
          embedded
          projects={projects ?? []}
          states={states}
          builds={builds}
          origins={origins}
          focus={focus}
          matches={matches}
          onSelect={pick}
          counts={countByStatus(states)}
          header={
            // 무엇을 보고 있는지는 왼쪽 레일의 선택이 말한다 — 여기는 불러오는 중 · 오류 · 검색 결과만
            loadingMap || viewError || matched !== null ? (
              <>
                {loadingMap && <span style={muted}>불러오는 중...</span>}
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
            ) : null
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
              style={{ width: "180px" }}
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
                origin={origins.has(selectedId)}
                own={builds.get(selectedId)}
                viewLabel={viewLabel}
                backLabel={hasChain ? `${chainTitle} 릴리스` : null}
                onBack={() => {
                  setSummaryOpen(true);
                  pick(null);
                }}
                onOpenLog={openLog}
              />
            ) : hasChain && summaryOpen ? (
              <ChainPanel
                title={chainTitle}
                refName={viewRun?.ref}
                startedAt={startedAt}
                span={viewId !== null ? (viewRun ? runSpan(viewRun) : "") : "진행 중"}
                summary={viewRun ? countsText(viewRun.counts) : summaryOf(states)}
                jobs={chainJobs}
                error={viewId !== null ? viewError : null}
                states={states}
                typeOf={typeOf}
                onPick={pick}
                onOpenLog={openLog}
                onClose={() => setSummaryOpen(false)}
              />
            ) : null
          }
        />
      </div>

      {logJobId !== null && logJobs.some((j) => j.id === logJobId) && <LogModal jobs={logJobs} jobId={logJobId} onSelect={setLogJobId} onClose={() => setLogJobId(null)} />}
    </PageShell>
  );
}

/** 맵에 칠한 상태에서 만든 결과 요약 ("빌드 중 1 · 대기 29 · 성공 2") — 목록에 없는 연쇄 · "지금" 에 쓴다 */
function summaryOf(states: ReadonlyMap<number, { job: Job }>): string {
  const counts = { waiting: 0, building: 0, success: 0, failed: 0, skipped: 0, dropped: 0, cancelled: 0 };
  const keys = [null, "waiting", "building", "success", "failed", "skipped", "dropped", "cancelled"] as const;
  for (const s of states.values()) {
    const k = keys[s.job.status];
    if (k) counts[k] += 1;
  }
  return countsText(counts);
}
