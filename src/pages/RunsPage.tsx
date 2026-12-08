import type { GuideConfig } from "@common/components/GuideTour";
import { TABLE_ROW_H, TABLE_THEAD_H } from "@common/components/BaseTable";
import { Pagination } from "@common/components/Pagination";
import { SearchInput } from "@common/components/SearchInput";
import { TableBlock } from "@common/components/TableBlock";
import { TableEmptyState } from "@common/components/TableEmptyState";
import { usePagedNav } from "@common/hooks/usePagedNav";
import { useThemeStore } from "@common/stores/themeStore";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { PageShell } from "../components/PageShell";
import { StatusBadge } from "../components/StatusBadge";
import { useLoadError } from "../hooks/useLoadError";
import { ControlPanel } from "../panels/ControlPanel";
import { QueuePanel } from "../panels/QueuePanel";
import { RunJobs } from "../panels/RunJobs";
import { getCurrent, listRuns } from "../services/buildService";
import type { CurrentRuns, Run, RunFilters } from "../types/build";
import { loadFailText } from "../utils/error";
import { canExpand, countsText, pollMs, runState } from "../utils/runs";
import { shortTime } from "../utils/time";

const PAGE_SIZE = 20;
const COLS = 6;

const RUNS_GUIDE: GuideConfig = {
  id: "build/runs",
  steps: [
    { target: "sidebar", title: "메뉴", body: "연쇄 빌드 현황, 의존 관계가 있고, 권한이 있으면 룰 동기화가 보입니다." },
    { target: "runs-control", title: "연쇄 빌드 상태", body: "AutoFlow 연쇄 빌드가 동작 중인지, 일시중지나 정지인지 보여 줍니다. 마지막으로 누가 언제 왜 바꿨는지도 여기 있습니다." },
    { target: "runs-control-buttons", title: "상태 바꾸기", body: "일시중지는 새 릴리스를 대기열에 쌓아 두고, 정지는 대기 중인 것을 취소하고 새 릴리스를 건너뜁니다. 어느 쪽이든 지금 빌드 중인 것은 끝까지 가고 배포 신호는 계속 나갑니다. 바꿀 때 이유를 적어야 합니다." },
    { target: "runs-current", title: "지금 진행 중", body: "지금 빌드 중인 프로젝트 하나와 얼마나 됐는지, 그 뒤에 기다리는 프로젝트를 빌드할 순서대로 보여 줍니다. 진행 중이면 10초마다 저절로 새로 고칩니다." },
    { target: "runs-filter", title: "기록 거르기", body: "원인 프로젝트 이름으로 찾거나, 실패가 있었던 것만 볼 수 있습니다." },
    { target: "runs-table", title: "연쇄 빌드 기록", body: "한 줄이 릴리스 한 건입니다. 줄을 누르면 그 릴리스 때문에 다시 빌드된 프로젝트와 결과가 펼쳐지고, 실패한 프로젝트를 누르면 실패 로그가 나옵니다." },
  ],
};

/** 연쇄 빌드 현황 — 상태 · 지금 진행 중 · 기록. */
export function RunsPage() {
  const { theme } = useThemeStore();
  const c = theme.colors;

  // ── 거르기: 이름은 Enter(또는 칸을 벗어날 때) 적용 ──
  const [nameDraft, setNameDraft] = useState("");
  const [filters, setFilters] = useState<RunFilters>({});
  const applyName = () => {
    const name = nameDraft.trim() || undefined;
    if (name !== filters.project_name) setFilters({ ...filters, project_name: name });
  };
  const key = JSON.stringify(filters);

  // ── 기록 표 ──
  // 타이머가 부른 요청인지 — fetcher 는 refresh() 안에서 곧바로(같은 틱에) 불리므로 그때만 true 다
  const background = useRef(false);
  const { error: loadError, track } = useLoadError();
  const fetcher = useCallback(
    (cursor: string | undefined, snap: number | undefined, size: number) =>
      // 첫 페이지는 snapshot_idx 를 보내지 않는다 — 새로 고칠 때 그 사이 들어온 릴리스가 맨 위에 보이게
      track(listRuns(filters, cursor, cursor === undefined ? undefined : snap, size, { background: background.current })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, track],
  );
  const nav = usePagedNav<Run>({ fetcher, size: PAGE_SIZE, deps: [key] });

  // ── 상태 · 지금 진행 중 ──
  const [current, setCurrent] = useState<CurrentRuns | null>(null);
  const [currentError, setCurrentError] = useState<string | null>(null);
  const loadCurrent = useCallback(
    (bg = false) =>
      getCurrent({ background: bg })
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

  // ── 자동 새로 고침: 진행 중 10초, 아니면 30초. 보고 있는 페이지 그대로, 기존 줄을 둔 채 바꿔 끼운다(nav.refresh) ──
  const [tick, setTick] = useState(0);
  const refreshRef = useRef(nav.refresh);
  refreshRef.current = nav.refresh;
  const refreshAll = useCallback(
    async (bg: boolean) => {
      background.current = bg;
      const table = refreshRef.current();
      background.current = false;
      await Promise.all([loadCurrent(bg), table]);
      setTick((t) => t + 1);
    },
    [loadCurrent],
  );
  const interval = pollMs(current);
  useEffect(() => {
    const t = window.setInterval(() => {
      if (!document.hidden) void refreshAll(true);
    }, interval);
    // 다른 탭에 있다가 돌아오면 바로 한 번
    const onVisible = () => {
      if (!document.hidden) void refreshAll(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [interval, refreshAll]);

  // ── 펼친 줄 ──
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const toggle = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const th = { padding: "0 16px", whiteSpace: "nowrap" as const, height: `${TABLE_THEAD_H}px`, boxSizing: "border-box" as const };
  const td = { padding: "0 16px", whiteSpace: "nowrap" as const, height: `${TABLE_ROW_H}px`, boxSizing: "border-box" as const };

  return (
    <PageShell title="연쇄 빌드 현황" guide={RUNS_GUIDE}>
      <ControlPanel control={current?.control ?? null} waitingCount={current?.waiting.length ?? 0} onChanged={() => void refreshAll(false)} />
      <QueuePanel current={current} error={currentError} />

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
        <span style={{ fontSize: theme.fontSize.sm, color: c.textMuted }}>
          한 줄 = 릴리스 한 건. 줄을 누르면 그 때문에 다시 빌드된 프로젝트가 펼쳐집니다. ({interval / 1000}초마다 새로 고침)
        </span>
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
                return (
                  <Fragment key={r.id}>
                    <tr
                      onClick={expandable ? () => toggle(r.id) : undefined}
                      style={{
                        borderBottom: `1px solid ${c.surfaceMuted}`,
                        cursor: expandable ? "pointer" : "default",
                        height: `${TABLE_ROW_H}px`,
                        opacity: expandable ? 1 : 0.7,
                        background: open ? c.surfaceMuted : "transparent",
                      }}
                    >
                      <td style={{ ...td, padding: "0 0 0 12px" }}>
                        {expandable && (
                          <button
                            type="button"
                            aria-expanded={open}
                            aria-label={`${r.project_name} 릴리스 ${open ? "접기" : "펼치기"}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggle(r.id);
                            }}
                            style={{ border: "none", background: "none", color: c.textMuted, cursor: "pointer", padding: "4px", fontSize: theme.fontSize.sm }}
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
                      </td>
                      <td style={td}>{r.job_count}</td>
                      <td style={td}>
                        <span style={{ display: "inline-flex", gap: "8px", alignItems: "center" }}>
                          <StatusBadge meta={runState(r)} />
                          {expandable && <span style={{ color: c.textMuted, fontSize: theme.fontSize.sm }}>{countsText(r.counts)}</span>}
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
