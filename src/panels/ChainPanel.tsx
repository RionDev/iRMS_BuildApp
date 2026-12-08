import { useThemeStore } from "@common/stores/themeStore";
import { useMemo, type CSSProperties } from "react";
import { Card } from "../components/Card";
import { Elapsed } from "../components/Elapsed";
import { mapPalette, statusColor } from "../components/mapColors";
import { TypeGlyph } from "../components/TypeGlyph";
import { JOB_STATUS, JOB_STATUS_TITLE, JobStatus } from "../constants";
import type { Job } from "../types/build";
import type { NodeState } from "../utils/chain";
import { durationText, shortTime } from "../utils/time";

/**
 * 맵 오른쪽에 겹쳐 뜨는 연쇄 요약 — 고른 릴리스(또는 "지금") 때문에 다시 빌드된 프로젝트를 빌드 순서대로.
 * 줄을 누르면 맵에서 그 노드를 고른다. 실패 줄에는 사유와 "로그 보기"(넓은 창으로 열린다).
 */
export function ChainPanel({
  title,
  refName,
  startedAt,
  span,
  summary,
  jobs,
  error,
  states,
  typeOf,
  onPick,
  onOpenLog,
  onClose,
}: {
  /** 원인 프로젝트 이름 */
  title: string;
  refName?: string | null;
  startedAt: string | null;
  /** 걸린 시간 글 ("1시간 41분" / "진행 중") */
  span: string;
  /** 결과 요약 ("성공 17 · 실패 1") */
  summary: string;
  /** null 이면 불러오는 중 */
  jobs: Job[] | null;
  error: string | null;
  /** 맵에 칠한 상태 — 대기 순번을 여기서 읽는다 */
  states: ReadonlyMap<number, NodeState>;
  /** 룰에 있는 프로젝트의 유형. 룰에 없으면(맵에 노드가 없으면) undefined */
  typeOf: (projectId: number) => number | undefined;
  onPick: (projectId: number) => void;
  onOpenLog: (job: Job) => void;
  onClose: () => void;
}) {
  const { theme, isDarkMode } = useThemeStore();
  const c = theme.colors;
  const pal = useMemo(() => mapPalette(c, isDarkMode), [c, isDarkMode]);
  const muted: CSSProperties = { color: c.textMuted, fontSize: theme.fontSize.sm };
  const num: CSSProperties = { fontVariantNumeric: "tabular-nums" };
  const cell: CSSProperties = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };

  return (
    <Card guide="runs-chain" style={{ maxHeight: "100%", flexShrink: 1, padding: "10px 0 6px", gap: "6px", fontSize: theme.fontSize.sm }}>
      <div style={{ display: "flex", flexDirection: "column", gap: "3px", padding: "0 12px" }}>
        <div style={{ display: "flex", gap: "8px", alignItems: "baseline" }}>
          <h2 style={{ margin: 0, fontSize: theme.fontSize.xl, ...cell }}>{title} 릴리스</h2>
          {refName && <span style={{ ...muted, fontFamily: "ui-monospace, Menlo, Consolas, monospace", fontSize: theme.fontSize.xs }}>{refName}</span>}
          <button
            type="button"
            aria-label="요약 닫기"
            title="닫기 (기록에서 다시 누르면 열립니다)"
            onClick={onClose}
            style={{ marginLeft: "auto", border: "none", background: "none", color: c.textMuted, cursor: "pointer", fontSize: theme.fontSize.lg, padding: "0 4px" }}
          >
            ✕
          </button>
        </div>
        <span style={{ ...muted, ...num }}>
          {startedAt ? `${shortTime(startedAt)} 시작` : "-"} · {span}
        </span>
        <span style={{ color: c.text }}>{summary}</span>
      </div>

      {error && (
        <span role="alert" style={{ color: c.danger, padding: "0 12px" }}>
          {error}
        </span>
      )}
      {jobs === null && !error && <span style={{ ...muted, padding: "0 12px" }}>불러오는 중...</span>}
      {jobs !== null && jobs.length === 0 && <span style={{ ...muted, padding: "0 12px" }}>다시 빌드된 프로젝트가 없습니다.</span>}

      {jobs !== null && jobs.length > 0 && (
        <ol aria-label={`${title} 릴리스로 다시 빌드된 프로젝트`} style={{ listStyle: "none", margin: 0, padding: 0, overflowY: "auto", scrollbarWidth: "thin", scrollbarColor: `${c.borderStrong} transparent`, minHeight: 0, borderTop: `1px solid ${c.border}` }}>
          {jobs.map((j, i) => {
            const type = typeOf(j.project_id);
            const onMap = type !== undefined;
            const order = states.get(j.project_id)?.order;
            const color = statusColor(pal, j.status);
            const failed = j.status === JobStatus.FAILED;
            return (
              <li key={j.id} style={{ borderBottom: `1px solid ${c.surfaceMuted}` }}>
                <button
                  type="button"
                  disabled={!onMap}
                  onClick={() => onPick(j.project_id)}
                  title={onMap ? `맵에서 ${j.project_name} 보기` : "등록되지 않은 프로젝트라 맵에 점이 없습니다"}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "18px 10px minmax(0, 1fr) auto auto",
                    alignItems: "center",
                    gap: "6px",
                    width: "100%",
                    padding: "5px 12px",
                    border: "none",
                    background: "none",
                    color: c.text,
                    fontFamily: theme.fontFamily,
                    fontSize: theme.fontSize.sm,
                    textAlign: "left",
                    cursor: onMap ? "pointer" : "default",
                  }}
                >
                  <span style={{ ...muted, ...num, fontSize: theme.fontSize.xs, textAlign: "right" }}>{i + 1}</span>
                  {onMap ? <TypeGlyph type={type} size={9} /> : <span aria-hidden />}
                  <span style={{ display: "flex", gap: "6px", alignItems: "baseline", minWidth: 0 }}>
                    <span style={{ ...cell, fontWeight: 600 }}>{j.project_name}</span>
                    {!onMap && <span style={{ ...muted, fontSize: theme.fontSize.xs, whiteSpace: "nowrap" }}>맵에 없음</span>}
                    {j.version && <span style={{ ...muted, ...num, fontSize: theme.fontSize.xs, whiteSpace: "nowrap" }}>{j.version}</span>}
                  </span>
                  <span style={{ ...muted, ...num, whiteSpace: "nowrap" }}>
                    {j.status === JobStatus.BUILDING ? <Elapsed since={j.started_at ?? j.created_at} /> : j.started_at && j.done_at ? durationText(j.started_at, j.done_at) : ""}
                  </span>
                  <span title={JOB_STATUS_TITLE[j.status]} style={{ display: "inline-flex", alignItems: "center", gap: "5px", whiteSpace: "nowrap", minWidth: "58px" }}>
                    <span aria-hidden style={{ width: "7px", height: "7px", borderRadius: "50%", background: color, flexShrink: 0 }} />
                    {JOB_STATUS[j.status]?.label ?? "?"}
                    {order !== undefined && <span style={num}> {order}</span>}
                  </span>
                </button>
                {(j.message || j.has_log) && (
                  <div style={{ display: "flex", gap: "8px", alignItems: "baseline", padding: "0 12px 6px 46px" }}>
                    {j.message && <span style={{ color: failed ? c.danger : c.textMuted, minWidth: 0, overflowWrap: "anywhere" }}>{j.message}</span>}
                    {j.has_log && (
                      <button
                        type="button"
                        onClick={() => onOpenLog(j)}
                        aria-label={`${j.project_name} 로그 보기`}
                        style={{
                          marginLeft: "auto",
                          flexShrink: 0,
                          border: `1px solid ${c.borderStrong}`,
                          background: "none",
                          color: c.text,
                          borderRadius: theme.radius.sm,
                          padding: "1px 8px",
                          fontFamily: theme.fontFamily,
                          fontSize: theme.fontSize.sm,
                          cursor: "pointer",
                        }}
                      >
                        로그 보기
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
