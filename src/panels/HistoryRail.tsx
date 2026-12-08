import { SearchInput } from "@common/components/SearchInput";
import { useThemeStore } from "@common/stores/themeStore";
import { useMemo, type CSSProperties, type KeyboardEvent } from "react";
import { mapPalette, statusColor } from "../components/mapColors";
import { JOB_STATUS, RUN_STATE } from "../constants";
import type { CurrentRuns, Run, RunCounts } from "../types/build";
import { canExpand, countSegments, countsShort, isActive, runSpan, runState } from "../utils/runs";
import { shortTime } from "../utils/time";

const mix = (a: string, pct: number, b: string) => `color-mix(in srgb, ${a} ${pct}%, ${b})`;

/** 결과 막대 — job 상태 비율을 색 조각으로 이은 가는 막대. 이 목록에서 색을 쓰는 것은 이것뿐이다 */
function ResultBar({ counts, width = 64 }: { counts: RunCounts; width?: number }) {
  const { theme, isDarkMode } = useThemeStore();
  const pal = useMemo(() => mapPalette(theme.colors, isDarkMode), [theme, isDarkMode]);
  const segs = countSegments(counts);
  const label = segs.map((s) => `${JOB_STATUS[s.status].label} ${s.count}`).join(", ");
  return (
    <span role="img" aria-label={`결과: ${label || "없음"}`} title={label} style={{ display: "inline-flex", width: `${width}px`, height: "4px", borderRadius: "2px", overflow: "hidden", gap: "1px", flexShrink: 0 }}>
      {segs.map((s) => (
        <span key={s.status} style={{ flexGrow: s.count, flexBasis: 0, minWidth: "2px", background: statusColor(pal, s.status) }} />
      ))}
    </span>
  );
}

/**
 * 기록 레일 — 맵을 그 시점으로 돌려 보는 목록. 맨 위 "지금" 은 늘 있고, 그 아래가 지난 릴리스(최신순).
 * 항목을 누르면 맵이 그 연쇄의 결과로 칠해진다. 위/아래 화살표로 옮기고 Enter 로 고른다.
 * horizontal: 좁은 화면 — 맵 위에 놓는 가로로 넘기는 한 줄 목록.
 */
export function HistoryRail({
  current,
  originNames,
  runs,
  selectedId,
  onSelect,
  nameDraft,
  onNameDraft,
  onApplyName,
  failedOnly,
  onFailedOnly,
  loading,
  error,
  filtered,
  page,
  totalPages,
  total,
  totalCapped,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  horizontal = false,
}: {
  current: CurrentRuns | null;
  /** 지금 진행 중인 연쇄를 시작시킨 프로젝트 */
  originNames: string[];
  runs: Run[];
  /** 고른 릴리스 — null 이면 "지금" */
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  nameDraft: string;
  onNameDraft: (v: string) => void;
  onApplyName: () => void;
  failedOnly: boolean;
  onFailedOnly: (v: boolean) => void;
  loading: boolean;
  error: string | null;
  /** 거르는 중인가 (빈 목록 문구) */
  filtered: boolean;
  page: number;
  totalPages: number | null;
  total: number | null;
  totalCapped: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  horizontal?: boolean;
}) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const muted: CSSProperties = { color: c.textMuted, fontSize: theme.fontSize.sm };
  const num: CSSProperties = { fontVariantNumeric: "tabular-nums" };
  const line = mix(c.border, 55, "transparent");

  // 위/아래(가로일 때는 좌/우) 화살표로 항목 사이를 옮긴다. Enter · Space 는 버튼이 스스로 처리한다
  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-rail-item]")];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = items[Math.max(0, Math.min(items.length - 1, (at < 0 ? 0 : at) + step))];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  const item = (selected: boolean, failed: boolean): CSSProperties => ({
    display: "flex",
    flexDirection: "column",
    gap: "5px",
    width: "100%",
    minHeight: horizontal ? "100%" : undefined,
    padding: "9px 12px 9px 14px",
    border: "none",
    borderBottom: horizontal ? "none" : `1px solid ${line}`,
    borderRight: horizontal ? `1px solid ${line}` : "none",
    background: selected ? mix(c.primaryHover, 13, "transparent") : "transparent",
    // 고른 항목은 굵은 강조선, 실패가 있는 항목은 얇은 빨간 표시
    boxShadow: selected ? `inset 3px 0 0 ${c.primaryHover}` : failed ? `inset 2px 0 0 ${c.danger}` : undefined,
    color: c.text,
    fontFamily: theme.fontFamily,
    fontSize: theme.fontSize.base,
    textAlign: "left",
    cursor: "pointer",
  });
  const row: CSSProperties = { display: "flex", alignItems: "baseline", gap: "6px", minWidth: 0 };
  const name: CSSProperties = { fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
  const liStyle: CSSProperties = horizontal ? { flex: "0 0 224px", scrollSnapAlign: "start" } : {};

  const active = isActive(current);
  const nowText = current === null ? "불러오는 중..." : active ? `${originNames.length > 0 ? `${originNames.join(", ")} 릴리스` : "연쇄 빌드"} 진행 중` : "진행 중인 연쇄 빌드 없음";
  const nowCounts: RunCounts | null =
    current && active ? { waiting: current.waiting.length, building: current.building ? 1 : 0, success: 0, failed: 0, skipped: 0, dropped: 0, cancelled: 0 } : null;
  const pagerButton = (enabled: boolean): CSSProperties => ({
    border: `1px solid ${line}`,
    background: "transparent",
    color: enabled ? c.text : c.textMuted,
    borderRadius: theme.radius.sm,
    padding: "2px 9px",
    fontFamily: theme.fontFamily,
    fontSize: theme.fontSize.sm,
    cursor: enabled ? "pointer" : "default",
    opacity: enabled ? 1 : 0.5,
  });

  const pager = (
    <>
      <span style={{ ...muted, ...num, whiteSpace: "nowrap" }}>
        {page} / {totalPages ?? "?"}
        {total !== null && ` · 총 ${total}${totalCapped ? "+" : ""}건`}
      </span>
      <span style={{ display: "inline-flex", gap: "4px" }}>
        <button type="button" onClick={onPrev} disabled={!hasPrev || loading} style={pagerButton(hasPrev && !loading)}>
          이전
        </button>
        <button type="button" onClick={onNext} disabled={!hasNext || loading} style={pagerButton(hasNext && !loading)}>
          다음
        </button>
      </span>
    </>
  );

  return (
    <section
      aria-label="기록"
      data-guide="runs-rail"
      style={{
        display: "flex",
        flexDirection: "column",
        width: horizontal ? "100%" : "264px",
        flexShrink: 0,
        minHeight: 0,
        borderRight: horizontal ? "none" : `1px solid ${line}`,
        borderBottom: horizontal ? `1px solid ${line}` : "none",
        color: c.text,
        fontFamily: theme.fontFamily,
      }}
    >
      <div style={{ display: "flex", gap: "8px", alignItems: "center", padding: "10px 12px 8px 14px", flexShrink: 0 }}>
        <b style={{ fontSize: theme.fontSize.base, fontWeight: 700 }}>기록</b>
        <SearchInput
          aria-label="원인 프로젝트"
          placeholder="원인 프로젝트"
          value={nameDraft}
          onChange={(e) => onNameDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") onApplyName();
          }}
          onBlur={onApplyName}
          style={{ flex: 1, minWidth: 0, width: horizontal ? "160px" : undefined, maxWidth: horizontal ? "200px" : undefined, padding: "3px 8px", fontSize: theme.fontSize.sm }}
        />
        <label htmlFor="runs-failed" style={{ display: "inline-flex", gap: "4px", alignItems: "center", fontSize: theme.fontSize.sm, whiteSpace: "nowrap", cursor: "pointer" }}>
          <input id="runs-failed" type="checkbox" checked={failedOnly} onChange={(e) => onFailedOnly(e.target.checked)} style={{ margin: 0 }} />
          실패만
        </label>
        {horizontal && <span style={{ flex: 1 }} />}
        {horizontal && pager}
      </div>

      {error && runs.length > 0 && (
        <span role="alert" style={{ color: c.danger, fontSize: theme.fontSize.sm, padding: "0 14px 6px" }}>
          {error}
        </span>
      )}

      <ul
        aria-label="연쇄 빌드 기록"
        onKeyDown={onKeyDown}
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          display: "flex",
          flexDirection: horizontal ? "row" : "column",
          flex: horizontal ? "none" : 1,
          minHeight: 0,
          scrollbarWidth: "thin",
          scrollbarColor: `${c.borderStrong} transparent`,
          overflowY: horizontal ? "hidden" : "auto",
          overflowX: horizontal ? "auto" : "hidden",
          scrollSnapType: horizontal ? "x proximity" : undefined,
          borderTop: `1px solid ${line}`,
        }}
      >
        <li style={liStyle}>
          <button type="button" data-rail-item aria-current={selectedId === null ? "true" : undefined} onClick={() => onSelect(null)} style={item(selectedId === null, false)}>
            <span style={row}>
              <b style={{ fontWeight: 700 }}>지금</b>
              <span style={{ ...muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nowText}</span>
            </span>
            {nowCounts && (
              <span style={{ ...row, alignItems: "center" }}>
                <ResultBar counts={nowCounts} />
                <span style={{ ...muted, ...num }}>
                  빌드 중 {nowCounts.building} · 대기 {nowCounts.waiting}
                </span>
              </span>
            )}
          </button>
        </li>
        {runs.map((r) => {
          const selected = selectedId === r.id;
          const state = runState(r);
          const failed = r.counts.failed > 0;
          const title = `${r.project_name} 릴리스 ${r.created_at}`;
          if (!canExpand(r))
            // 다시 빌드할 것 없음 · 정지 중이라 건너뜀 — 한 줄짜리 흐린 항목
            return (
              <li key={r.id} style={liStyle}>
                <button type="button" data-rail-item aria-current={selected ? "true" : undefined} title={title} onClick={() => onSelect(r.id)} style={{ ...item(selected, false), opacity: selected ? 1 : 0.62 }}>
                  <span style={row}>
                    <span style={name}>{r.project_name}</span>
                    <span style={{ ...muted, whiteSpace: "nowrap" }}>{state.label}</span>
                    <span style={{ ...muted, ...num, marginLeft: "auto", whiteSpace: "nowrap" }}>{shortTime(r.created_at)}</span>
                  </span>
                </button>
              </li>
            );
          return (
            <li key={r.id} style={liStyle}>
              <button type="button" data-rail-item aria-current={selected ? "true" : undefined} title={title} onClick={() => onSelect(r.id)} style={item(selected, failed)}>
                <span style={row}>
                  <span style={name}>{r.project_name}</span>
                  {r.ref && <span style={{ color: c.textMuted, fontSize: theme.fontSize.xs, fontFamily: "ui-monospace, Menlo, Consolas, monospace", whiteSpace: "nowrap" }}>{r.ref}</span>}
                  <span style={{ ...muted, ...num, marginLeft: "auto", whiteSpace: "nowrap" }}>{shortTime(r.created_at)}</span>
                </span>
                <span style={{ ...row, alignItems: "center" }}>
                  <ResultBar counts={r.counts} />
                  <span style={{ ...muted, ...num, color: failed ? c.text : c.textMuted, whiteSpace: "nowrap" }}>{countsShort(r.counts)}</span>
                  <span style={{ ...muted, ...num, marginLeft: "auto", whiteSpace: "nowrap", color: state === RUN_STATE.active ? c.warning : c.textMuted }}>{runSpan(r)}</span>
                </span>
              </button>
            </li>
          );
        })}
        {runs.length === 0 && (
          <li style={{ padding: "16px 14px", ...muted }}>
            {loading ? (
              "불러오는 중..."
            ) : error ? (
              <span role="alert" style={{ color: c.danger }}>
                {error}
              </span>
            ) : filtered ? (
              "조건에 맞는 기록이 없습니다."
            ) : (
              "연쇄 빌드 기록이 없습니다."
            )}
          </li>
        )}
      </ul>

      {!horizontal && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", padding: "7px 12px 8px 14px", borderTop: `1px solid ${line}`, flexShrink: 0 }}>
          {pager}
        </div>
      )}
    </section>
  );

}
