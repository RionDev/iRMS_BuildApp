import { useThemeStore } from "@common/stores/themeStore";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { JOB_MARK, JOB_STATUS, JobStatus, ORIGIN_LABEL, ORIGIN_MARK, PROJECT_TYPE, PROJECT_TYPE_MARK, type Tone } from "../constants";
import type { NodeState } from "../utils/chain";
import { DEFAULT_LAYOUT, edgePath, fitGapX, layoutGraph, structureKey, type GraphInput } from "../utils/graphLayout";

/** 선택한 프로젝트와의 관계 — 없으면(null) 아무것도 고르지 않은 상태 */
export interface GraphFocus {
  selectedId: number;
  /** 릴리스되면 다시 빌드되는 프로젝트 */
  rebuild: ReadonlySet<number>;
  /** 직접 쓰는 것 + 자동으로 다시 빌드되지 않는 것 */
  related: ReadonlySet<number>;
}

const STYLE = `
.bg-node { cursor: pointer; outline: none; }
.bg-node:focus-visible .bg-focus { stroke: var(--bg-focus); stroke-width: 3; }
.bg-pulse { animation: bg-pulse 1.6s ease-in-out infinite; }
@keyframes bg-pulse { 50% { fill-opacity: 0.2; } }
@media (prefers-reduced-motion: reduce) { .bg-pulse { animation: none; } }
`;

/**
 * 의존 그래프 (SVG, 왼쪽 → 오른쪽). 노드 = 룰의 프로젝트, 간선 = 의존 대상 → 쓰는 프로젝트.
 * 노드 색 = 연쇄 빌드 상태(states), 유형은 글자(S · D · E)와 테두리 모양.
 * 배치는 룰이 바뀔 때만(structureKey) 다시 계산한다 — 상태만 바뀌는 자동 새로 고침에는 노드가 움직이지 않는다.
 */
export function DepGraph({
  projects,
  states,
  origins,
  focus,
  matches,
  onSelect,
}: {
  projects: GraphInput[];
  states: ReadonlyMap<number, NodeState>;
  /** 연쇄를 시작시킨 프로젝트 */
  origins: ReadonlySet<number>;
  focus: GraphFocus | null;
  /** 이름 검색에 맞은 프로젝트 — null 이면 검색 안 함 */
  matches: ReadonlySet<number> | null;
  onSelect: (id: number | null) => void;
}) {
  const { theme } = useThemeStore();
  const c = theme.colors;

  // 영역 폭에 맞춰 층 간격만 바꾼다
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(0);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    setBoxW(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const key = structureKey(projects);
  const base = useMemo(() => layoutGraph(projects), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const gapX = fitGapX(boxW, base.layerCount, DEFAULT_LAYOUT);
  const g = useMemo(() => layoutGraph(projects, { gapX }), [key, gapX]); // eslint-disable-line react-hooks/exhaustive-deps
  const nodeById = useMemo(() => new Map(g.nodes.map((n) => [n.id, n])), [g]);

  const toneColor: Record<Tone, string> = { info: c.primary, warning: c.warning, success: c.success, danger: c.danger, muted: c.textMuted };
  const { nodeW: W, nodeH: H } = DEFAULT_LAYOUT;

  const strong = (id: number) => focus !== null && (id === focus.selectedId || focus.rebuild.has(id));
  const nodeOpacity = (id: number) => {
    if (matches !== null) return matches.has(id) ? 1 : 0.25;
    if (focus === null) return 1;
    if (strong(id)) return 1;
    if (focus.related.has(id)) return 0.8;
    // 연쇄에 들어 있는 노드는 고른 프로젝트와 상관없어도 상태가 읽히게 덜 흐린다
    return states.has(id) ? 0.6 : 0.22;
  };

  return (
    <div
      ref={boxRef}
      style={{ overflow: "auto", maxHeight: "min(680px, 72vh)", border: `1px solid ${c.border}`, borderRadius: theme.radius.sm, background: c.pageBackground }}
    >
      {g.nodes.length > 0 && (
        <svg
          role="group"
          aria-label="의존 그래프"
          width={g.width}
          height={g.height}
          viewBox={`0 0 ${g.width} ${g.height}`}
          onClick={() => onSelect(null)}
          style={{ display: "block", margin: "0 auto", fontFamily: theme.fontFamily, "--bg-focus": c.primary } as CSSProperties}
        >
          <style>{STYLE}</style>
          <g fill="none">
            {g.edges.map((e) => {
              const a = nodeById.get(e.from);
              const b = nodeById.get(e.to);
              if (!a || !b) return null;
              // 고른 프로젝트에서 다시 빌드되는 쪽(실선 연결만) / 고른 프로젝트가 쓰는 것 / 나머지
              const rebuild = focus !== null && !e.dynamic && strong(e.from) && strong(e.to);
              const uses = focus !== null && e.to === focus.selectedId;
              const out = focus !== null && e.dynamic && e.from === focus.selectedId;
              const stroke = rebuild ? c.primary : uses || out ? c.text : c.textMuted;
              const width = rebuild ? 2 : uses ? 1.2 : 1;
              const opacity = focus === null ? 0.28 : rebuild ? 0.9 : uses ? 0.7 : out ? 0.6 : 0.05;
              return (
                <path
                  key={`${e.from}-${e.to}`}
                  d={edgePath(a, b, DEFAULT_LAYOUT)}
                  stroke={stroke}
                  strokeWidth={width}
                  strokeOpacity={opacity}
                  strokeDasharray={e.dynamic ? "4 3" : undefined}
                />
              );
            })}
          </g>
          {g.nodes.map((n) => {
            const st = states.get(n.id);
            const meta = st ? JOB_STATUS[st.job.status] : undefined;
            const color = meta ? toneColor[meta.tone] : c.borderStrong;
            const building = st?.job.status === JobStatus.BUILDING;
            const selected = focus?.selectedId === n.id;
            const origin = origins.has(n.id);
            const matched = matches?.has(n.id) ?? false;
            const type = PROJECT_TYPE_MARK[n.type];
            const rx = n.type === 2 ? H / 2 : 3;
            const mark = st ? (st.order !== undefined ? String(st.order) : JOB_MARK[st.job.status]) : "";
            const label = [
              n.name,
              PROJECT_TYPE[n.type]?.label,
              meta ? `${meta.label}${st?.order !== undefined ? ` ${st.order}번째` : ""}` : null,
              origin ? ORIGIN_LABEL : null,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <g
                key={n.id}
                className="bg-node"
                role="button"
                tabIndex={0}
                aria-label={label}
                aria-pressed={selected}
                data-status={st?.job.status ?? 0}
                transform={`translate(${n.x},${n.y})`}
                opacity={nodeOpacity(n.id)}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(selected ? null : n.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect(n.id);
                  }
                }}
              >
                <title>{label}</title>
                <rect className="bg-focus" x={-3} y={-3} width={W + 6} height={H + 6} rx={rx + 3} fill="none" stroke={selected || matched ? c.primary : "none"} strokeWidth={selected ? 3 : 2} />
                <rect width={W} height={H} rx={rx} fill={c.surface} />
                {st && <rect className={building ? "bg-pulse" : undefined} width={W} height={H} rx={rx} fill={color} fillOpacity={building ? 0.55 : 0.22} />}
                <rect
                  width={W}
                  height={H}
                  rx={rx}
                  fill="none"
                  stroke={origin ? c.text : color}
                  strokeWidth={origin || st ? 2 : 1}
                  strokeDasharray={n.type === 2 ? "4 2" : undefined}
                />
                {n.type === 3 && <rect x={0} y={0} width={4} height={H} rx={1} fill={st ? color : c.borderStrong} />}
                <text x={6} y={H / 2 + 3.5} fontSize={9} fontWeight={700} fill={c.textMuted}>
                  {type?.letter ?? "?"}
                </text>
                <text x={14} y={H / 2 + 4} fontSize={10.5} fontWeight={selected || st ? 700 : 500} fill={c.text}>
                  {n.name}
                </text>
                {origin && (
                  <g aria-hidden>
                    <circle cx={0} cy={0} r={8} fill={c.text} />
                    <text x={0} y={3.5} fontSize={10} textAnchor="middle" fill={c.surface}>
                      {ORIGIN_MARK}
                    </text>
                  </g>
                )}
                {mark && (
                  <text x={W - 5} y={H / 2 + 4} fontSize={10.5} fontWeight={700} textAnchor="end" fill={c.text}>
                    {mark}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
