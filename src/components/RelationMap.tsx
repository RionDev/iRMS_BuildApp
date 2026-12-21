import { Button } from "@common/components/Button";
import { useThemeStore } from "@common/stores/themeStore";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode, type RefObject } from "react";
import { JOB_LEGEND_ORDER, JOB_STATUS, JobStatus, ORIGIN_LABEL, OWN_BUILD, PROJECT_TYPE, PROJECT_TYPE_SHAPE, type NodeShape } from "../constants";
import type { ActivePipeline } from "../types/build";
import { nodeCaption, ownCaption, shortRef, type NodeState } from "../utils/chain";
import { mapPalette, type Palette } from "./mapColors";
import { Shape } from "./TypeGlyph";
import { COLUMN_LABEL_Y, fitView, layoutMap, structureKey, zoomAt, type MapEdge, type MapInput, type MapLayout, type MapNode, type ViewTransform } from "../utils/mapLayout";

/** 선택한 프로젝트와의 관계 — 없으면(null) 아무것도 고르지 않은 상태 */
export interface MapFocus {
  selectedId: number;
  /** 릴리스되면 다시 빌드되는 프로젝트 */
  rebuild: ReadonlySet<number>;
  /** 직접 쓰는 것 + 자동으로 다시 빌드되지 않는 것 */
  related: ReadonlySet<number>;
}

/**
 * 이동 · 확대 · 올리기(hover)는 React 를 거치지 않는다 — 아래 CSS 가 변수(--ns)와 클래스만 보고 그린다.
 * --ns: 확대 · 축소해도 노드 · 글씨 · 선 굵기가 덜 변하게 하는 보정 배율 (view 그룹에 준다)
 * rm-hi: 올린 노드와 그 이웃 · 닿은 선, rm-hov: 올린 노드 자신
 */
const STYLE = `
.rm-svg { cursor: grab; }
.rm-svg.rm-drag { cursor: grabbing; }
.rm-svg.rm-drag .rm-node { pointer-events: none; }
.rm-node { cursor: pointer; outline: none; }
.rm-node:focus-visible .rm-ring { stroke: var(--rm-focus); stroke-width: 2; stroke-opacity: 1; }
.rm-s { transform: scale(var(--ns, 1)); }
.rm-e { stroke-width: calc(var(--w) * var(--ns, 1) * 1px); }
.rm-capq { display: none; }
.rm-node.rm-hov .rm-capq { display: inline; }
.rm-node.rm-hov .rm-name { fill: var(--rm-text); fill-opacity: 1; }
.rm-view[data-hover] .rm-node { opacity: 0.42; }
.rm-view[data-hover] .rm-node.rm-hi { opacity: 1; }
.rm-view[data-hover] .rm-e { stroke-opacity: calc(var(--o) * 0.35); }
.rm-view[data-hover] .rm-e.rm-hi { stroke-opacity: 0.85; stroke-width: calc(max(var(--w), 1.25) * var(--ns, 1) * 1px); }
.rm-flow { stroke-dasharray: 0.1 9; animation: rm-flow 1.8s linear infinite; }
@keyframes rm-flow { to { stroke-dashoffset: -18; } }
.rm-pulse { animation: rm-pulse 2.2s ease-out infinite; transform-box: fill-box; transform-origin: center; will-change: transform, opacity; }
@keyframes rm-pulse { 0% { transform: scale(0.7); opacity: 0.8; } 100% { transform: scale(1.9); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .rm-pulse { animation: none; opacity: 0; will-change: auto; } .rm-flow { animation: none; } }
`;

/** 맞춤할 때 둘레 여백 (도구 줄 · 범례는 맵 밖 위 · 아래 띠라 가리지 않는다) */
const INSET = { top: 14, right: 18, bottom: 14, left: 18 };
const NO_BUILDS: ReadonlyMap<number, ActivePipeline> = new Map();
/** 대기 순번을 몇 단계 밝기로 나누나 */
const WAIT_STEPS = 5;
const DRAG_THRESHOLD = 4;
/** 오른쪽에 떠 있는 정보 패널 폭 (여백 포함) */
const PANEL_W = 332;
/** 연쇄와 상관없는 노드의 크기 (가장 작은 단계) */
const QUIET_R = 6;
const mix = (a: string, pct: number, b: string) => `color-mix(in srgb, ${a} ${pct}%, ${b})`;

interface Graph {
  nodes: MapNode[];
  edges: MapEdge[];
  columns: MapLayout["columns"];
  isolatedRow: MapLayout["isolatedRow"];
  bounds: MapLayout["bounds"];
}

/** 의존 대상 → 쓰는 프로젝트를 잇는 곡선 (왼쪽 칸 → 오른쪽 칸으로 흐르게 가로로 휜다) */
function curve(a: MapNode, b: MapNode): string {
  const m = (b.x - a.x) / 2;
  return `M${a.x},${a.y} C${a.x + m},${a.y} ${b.x - m},${b.y} ${b.x},${b.y}`;
}

/** 노드 이름 아래 한마디. "빌드 중 N분" 만 시간이 흐르므로, 그 글자만 30초마다 스스로 다시 그린다 */
function Caption({ state, own, rebuildCount, origin }: { state: NodeState | undefined; own: ActivePipeline | undefined; rebuildCount: number; origin: boolean }) {
  const building = state?.job.status === JobStatus.BUILDING || own?.status === "running";
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!building) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, [building]);
  return <>{own ? ownCaption(own, now) : nodeCaption(state, rebuildCount, now, origin)}</>;
}

/**
 * 맵의 그림(선 · 노드 · 이름표). 룰 · 상태 · 선택 · 검색이 바뀔 때만 다시 그린다 —
 * 이동 · 확대 · 올리기 · 겹쳐 놓은 도구의 변화로는 다시 그리지 않는다(memo + 안정된 props).
 */
const Scene = memo(function Scene({
  g,
  states,
  builds,
  origins,
  focus,
  matches,
  pal,
  viewG,
  draggedRef,
  onSelect,
}: {
  g: Graph;
  states: ReadonlyMap<number, NodeState>;
  /** 프로젝트 자체 빌드(GitLab 파이프라인) — 연쇄 상태가 없는 노드에만 칠한다 */
  builds: ReadonlyMap<number, ActivePipeline>;
  origins: ReadonlySet<number>;
  focus: MapFocus | null;
  matches: ReadonlySet<number> | null;
  pal: Palette;
  /** 이동 · 확대를 적용할 그룹 — transform 과 --ns 는 바깥에서 DOM 으로 직접 바꾼다 */
  viewG: RefObject<SVGGElement>;
  draggedRef: MutableRefObject<boolean>;
  onSelect: (id: number | null) => void;
}) {
  const nodeById = useMemo(() => new Map(g.nodes.map((n) => [n.id, n])), [g]);
  const neighbors = useMemo(() => {
    const m = new Map<number, Set<number>>();
    const add = (a: number, b: number) => m.set(a, (m.get(a) ?? new Set()).add(b));
    for (const e of g.edges) {
      add(e.from, e.to);
      add(e.to, e.from);
    }
    return m;
  }, [g]);

  // 올리기: 그 노드와 이웃만 밝게. 클래스만 바꾼다(다시 그리지 않음). 이름 검색 중에는 검색 강조가 우선
  const searching = matches !== null;
  const setHover = useCallback(
    (id: number | null) => {
      const root = viewG.current;
      if (!root) return;
      if (id === null || searching) {
        root.removeAttribute("data-hover");
        root.querySelectorAll(".rm-hi, .rm-hov").forEach((el) => el.classList.remove("rm-hi", "rm-hov"));
        return;
      }
      const near = neighbors.get(id);
      root.setAttribute("data-hover", String(id));
      root.querySelectorAll<SVGGElement>(".rm-node").forEach((el) => {
        const nid = Number(el.dataset.id);
        el.classList.toggle("rm-hi", nid === id || (near?.has(nid) ?? false));
        el.classList.toggle("rm-hov", nid === id);
      });
      root.querySelectorAll<SVGPathElement>(".rm-e").forEach((el) => {
        el.classList.toggle("rm-hi", Number(el.dataset.from) === id || Number(el.dataset.to) === id);
      });
    },
    [viewG, neighbors, searching],
  );
  useEffect(() => {
    if (searching) setHover(null);
  }, [searching, setHover]);

  // 지금 보는 연쇄에 든 노드 (원인 + job 이 있는 프로젝트)
  const inChain = (id: number) => origins.has(id) || states.has(id);
  /** 칠할 연쇄가 있는가 — 없으면(쉬는 중) 모든 노드를 같은 차분한 색으로, 크기는 영향 그대로 보인다 */
  const chainShown = states.size > 0 || origins.size > 0;
  const strong = (id: number) => focus !== null && (id === focus.selectedId || focus.rebuild.has(id));
  // 흐려져도 이름은 읽히게 하한을 둔다
  const nodeOpacity = (id: number) => {
    if (matches !== null) return matches.has(id) ? 1 : 0.3;
    if (focus === null) return 1;
    if (strong(id)) return 1;
    if (focus.related.has(id)) return 0.9;
    return inChain(id) ? 0.55 : 0.42;
  };
  // 대기 순번 → 밝기 단계. 앞 차례일수록 선명하게 (순서대로 번져 가는 모습이 맵에서 읽히게)
  const waitTotal = useMemo(() => Math.max(0, ...[...states.values()].map((s) => s.order ?? 0)), [states]);
  const waitColor = (order: number) => pal.wait[Math.min(WAIT_STEPS - 1, Math.floor(((order - 1) / Math.max(1, waitTotal)) * WAIT_STEPS))];
  const buildingIds = useMemo(() => new Set([...states].filter(([, s]) => s.job.status === JobStatus.BUILDING).map(([id]) => id)), [states]);

  return (
    <>
      <defs>
        {/* 빌드 중 빛 번짐 — 흐림 필터 대신 방사형 그라데이션(매 프레임 필터를 다시 계산하지 않게) */}
        <radialGradient id="rm-glow">
          <stop offset="0%" stopColor={pal.warning} stopOpacity={0.55} />
          <stop offset="45%" stopColor={pal.warning} stopOpacity={0.28} />
          <stop offset="100%" stopColor={pal.warning} stopOpacity={0} />
        </radialGradient>
      </defs>
      <g ref={viewG} className="rm-view">
        {/* 칸 머리 · 의존 없음 줄 — 배치 단계를 읽는 길잡이. 흐린 작은 글씨 */}
        <g aria-hidden style={{ pointerEvents: "none" }} fill={pal.textMuted} fontSize={11}>
          {/* 글자는 노드처럼 확대 · 축소해도 덜 변하게(.rm-s) */}
          {g.columns.map((col) => (
            <g key={col.label} transform={`translate(${col.x},${COLUMN_LABEL_Y})`}>
              <text className="rm-s" textAnchor="middle" fillOpacity={0.9}>
                {col.label}
              </text>
            </g>
          ))}
          {g.isolatedRow && (
            <>
              <line x1={g.bounds.minX} x2={g.bounds.maxX} y1={g.isolatedRow.y} y2={g.isolatedRow.y} stroke={pal.textMuted} strokeOpacity={0.25} vectorEffect="non-scaling-stroke" />
              <g transform={`translate(${g.bounds.minX},${g.isolatedRow.y + 16})`}>
                <text className="rm-s" fillOpacity={0.9}>
                  의존 없음
                </text>
              </g>
            </>
          )}
        </g>
        <g fill="none" strokeLinecap="round">
          {g.edges.map((e) => {
            const a = nodeById.get(e.from);
            const b = nodeById.get(e.to);
            if (!a || !b) return null;
            // 지금 보는 연쇄에 실제로 걸린 연결: 양쪽이 다 연쇄에 있고 자동 재빌드되는(실선) 연결
            const chain = !e.dynamic && inChain(e.from) && inChain(e.to);
            const rebuild = focus !== null && !e.dynamic && strong(e.from) && strong(e.to);
            const uses = focus !== null && e.to === focus.selectedId;
            // 선은 배경처럼 조용하게: 기본은 아주 흐린 곡선, 걸린 연결만 가는 청록
            let stroke = e.dynamic ? pal.warning : chain ? pal.accent : pal.textMuted;
            let width = chain ? 1.15 : 1;
            // DYNAMIC 연결도 연쇄 밖이면 조용하게
            let opacity = e.dynamic ? (inChain(e.from) && inChain(e.to) ? 0.34 : 0.22) : chain ? 0.42 : 0.18;
            let dash: string | undefined = e.dynamic ? "4 4" : undefined;
            // 지금 빌드 중인 노드로 들어오는 연결만 흐른다 (점선 모양은 CSS)
            const flow = chain && buildingIds.has(e.to) && matches === null;
            if (flow) {
              stroke = pal.warning;
              opacity = 0.9;
              width = 2.4; // 둥근 끝 + 아주 짧은 선 = 흐르는 점 (DYNAMIC 점선과 헷갈리지 않게)
              dash = undefined;
            }
            if (matches !== null) opacity *= 0.4;
            else if (focus !== null) {
              if (rebuild) {
                stroke = pal.accent;
                width = 1.5;
                opacity = 0.9;
                dash = undefined;
              } else if (uses) {
                stroke = e.dynamic ? pal.warning : pal.text;
                width = 1.25;
                opacity = 0.6;
              } else opacity *= 0.35;
            }
            return (
              <path
                key={`${e.from}-${e.to}`}
                className={flow ? "rm-e rm-flow" : "rm-e"}
                data-from={e.from}
                data-to={e.to}
                data-kind={e.dynamic ? "dynamic" : chain ? "chain" : "dep"}
                d={curve(a, b)}
                stroke={stroke}
                strokeOpacity={opacity}
                strokeDasharray={dash}
                style={{ "--w": width, "--o": opacity } as CSSProperties}
              />
            );
          })}
        </g>
        {g.nodes.map((n) => {
          const st = states.get(n.id);
          const meta = st ? JOB_STATUS[st.job.status] : undefined;
          const building = st?.job.status === JobStatus.BUILDING;
          const failed = st?.job.status === JobStatus.FAILED;
          const selected = focus?.selectedId === n.id;
          const origin = origins.has(n.id);
          const matched = matches?.has(n.id) ?? false;
          const shape = PROJECT_TYPE_SHAPE[n.type]?.shape ?? "circle";
          // 연쇄 빌드 상태가 먼저 — 대기열에 없는 프로젝트만 GitLab 빌드로 칠한다
          const own = st ? undefined : builds.get(n.id);
          const ownRunning = own?.status === "running";
          const quiet = chainShown && !st && !origin && !own; // 지금 연쇄와 상관없는 노드
          const r = quiet ? QUIET_R : n.r;
          const next = st?.order === 1;
          const color = own ? pal.tone.warning : st?.order !== undefined ? waitColor(st.order) : meta ? pal.tone[meta.tone] : origin ? pal.origin : pal.textMuted;
          // 한마디: 연쇄에 든 노드는 늘, 상관없는 노드는 올리거나(CSS) 골랐을 때만(영향 수)
          const hasCaption = st !== undefined || origin || own !== undefined || n.rebuildCount > 0;
          const hoverOnly = !st && !origin && !own && !selected;
          const dim = quiet && !selected;
          const label = [
            n.name,
            PROJECT_TYPE[n.type]?.label,
            meta ? `${meta.label}${st?.order !== undefined ? ` ${st.order}번째` : ""}` : null,
            origin ? ORIGIN_LABEL : null,
            own ? `${OWN_BUILD.title} ${[shortRef(own.ref), OWN_BUILD[own.status]].filter(Boolean).join(" ")}` : null,
          ]
            .filter(Boolean)
            .join(" · ");
          const pad = shape === "diamond" ? 5.5 : 4;
          return (
            <g
              key={n.id}
              className="rm-node"
              role="button"
              tabIndex={0}
              aria-label={label}
              aria-pressed={selected}
              data-id={n.id}
              data-status={st?.job.status ?? 0}
              data-own={own?.status}
              transform={`translate(${n.x},${n.y})`}
              opacity={nodeOpacity(n.id)}
              onPointerEnter={() => setHover(n.id)}
              onPointerLeave={() => setHover(null)}
              onClick={(e) => {
                e.stopPropagation();
                if (!draggedRef.current) onSelect(selected ? null : n.id);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(n.id);
                }
              }}
            >
              <title>{`${label}${n.rebuildCount > 0 ? ` — 릴리스되면 다시 빌드 ${n.rebuildCount}` : ""}`}</title>
              <g className="rm-s">
                {/* 누르기 쉽게: 보이는 점보다 넓은 투명 영역 */}
                <circle r={Math.max(r + 5, 11)} fill="transparent" />
                {building && (
                  <>
                    <circle r={r + 15} fill="url(#rm-glow)" />
                    <circle className="rm-pulse" r={r + 4} fill="none" stroke={color} strokeWidth={1.25} />
                  </>
                )}
                {/* GitLab 빌드: 빛 번짐 없이 고리만 — 돌고 있으면 퍼지는 고리, 러너를 기다리면 점선 고리 */}
                {own && <circle className={ownRunning ? "rm-pulse" : undefined} r={r + 4} fill="none" stroke={color} strokeWidth={1.25} strokeDasharray={ownRunning ? undefined : "2 3"} />}
                {failed && <circle r={r + pad} fill="none" stroke={color} strokeWidth={1.2} strokeOpacity={0.85} />}
                {origin && <circle r={r + pad} fill="none" stroke={pal.origin} strokeWidth={1.25} strokeOpacity={0.9} />}
                {next && <circle r={r + pad - 0.5} fill="none" stroke={color} strokeWidth={1.1} strokeOpacity={0.95} />}
                <circle className="rm-ring" r={r + pad + (origin || failed || next ? 3.5 : 0)} fill="none" stroke={pal.ring} strokeWidth={1.5} strokeOpacity={selected || matched ? 1 : 0} />
                <Shape shape={shape} r={r} fill={pal.mapBg} />
                <Shape
                  shape={shape}
                  r={r}
                  fill={color}
                  fillOpacity={quiet ? 0.16 : meta || ownRunning || (origin && !own) ? 1 : 0.5}
                  stroke={quiet ? pal.textMuted : "none"}
                  strokeOpacity={0.7}
                  strokeWidth={1}
                  strokeDasharray={quiet ? "2 2" : undefined}
                />
                {n.isolated && g.isolatedRow ? (
                  // 의존 없음 줄: 이름표를 오른쪽에 한 줄로
                  <text className="rm-name" x={r + 6} y={4} fontSize={12} fill={pal.textMuted} style={{ pointerEvents: "none" }}>
                    {n.name}
                  </text>
                ) : (
                <g style={{ pointerEvents: "none", paintOrder: "stroke" }} stroke={pal.mapBg} strokeWidth={2.5} strokeLinejoin="round" textAnchor="middle">
                  <text
                    className="rm-name"
                    y={r + 14 + (shape === "diamond" ? 2 : 0)}
                    fontSize={12}
                    fontWeight={600}
                    fill={dim ? pal.textMuted : pal.text}
                    fillOpacity={dim ? 0.9 : meta || origin || own || selected ? 1 : 0.85}
                  >
                    {n.name}
                  </text>
                  {hasCaption && (
                    <text
                      className={hoverOnly ? "rm-capq" : undefined}
                      y={r + 26 + (shape === "diamond" ? 2 : 0)}
                      fontSize={10}
                      fontWeight={next ? 700 : 400}
                      fill={own || (st && (building || failed || next)) ? color : st || origin ? pal.caption : pal.textMuted}
                    >
                      <Caption state={st} own={own} rebuildCount={n.rebuildCount} origin={origin} />
                    </text>
                  )}
                </g>
                )}
              </g>
            </g>
          );
        })}
      </g>
    </>
  );
});

/** 내용이 같으면 같은 객체를 돌려준다 — 자동 새로 고침이 같은 상태를 다시 받아도 맵을 다시 그리지 않게 */
function useStable<T>(value: T, signature: string): T {
  const ref = useRef({ value, signature });
  if (ref.current.signature !== signature) ref.current = { value, signature };
  return ref.current.value;
}

/**
 * 관계 맵 (SVG). 노드 = 룰의 프로젝트, 선 = 의존(직접 연결만).
 * 모양 = 유형, 크기 = 영향(다시 빌드되는 수), 색 = 연쇄 빌드 상태.
 * 배치는 룰이 바뀔 때만(structureKey) 다시 계산하고, 확대 · 이동 상태는 자동 새로 고침에 그대로 둔다.
 * 이동 · 확대는 React 상태가 아니라 ref 에 두고, 프레임마다 한 번 view 그룹의 transform 만 직접 바꾼다.
 */
export function RelationMap({
  projects,
  states: statesIn,
  builds: buildsIn = NO_BUILDS,
  origins: originsIn,
  focus,
  matches,
  onSelect,
  counts,
  header,
  tools,
  panel,
  embedded = false,
}: {
  projects: MapInput[];
  states: ReadonlyMap<number, NodeState>;
  /** 프로젝트 자체 빌드 — GitLab 에서 지금 도는 파이프라인 (과거 연쇄를 볼 때는 주지 않는다) */
  builds?: ReadonlyMap<number, ActivePipeline>;
  /** 연쇄를 시작시킨 프로젝트 */
  origins: ReadonlySet<number>;
  focus: MapFocus | null;
  /** 이름 검색에 맞은 프로젝트 — null 이면 검색 안 함 */
  matches: ReadonlySet<number> | null;
  onSelect: (id: number | null) => void;
  /** 상태별 개수 (오른쪽 위 요약 칩) */
  counts: Record<number, number>;
  /** 왼쪽 위 — 과거 연쇄를 볼 때 무엇을 보고 있는지 (지금 상태면 null — 위 상태 줄이 이미 말한다) */
  header: ReactNode;
  /** 오른쪽 위 — 찾기 칸 */
  tools: ReactNode;
  /** 오른쪽에 겹쳐 뜨는 정보 패널 (없으면 null) */
  panel: ReactNode;
  /** 다른 판(기록 레일) 옆에 붙여 쓴다 — 높이는 부모를 채우고 모서리를 둥글리지 않는다 */
  embedded?: boolean;
}) {
  const { theme, isDarkMode } = useThemeStore();
  const c = theme.colors;
  const pal = useMemo(() => mapPalette(c, isDarkMode), [c, isDarkMode]);
  const { tone: toneColor, accent, mapBg } = pal;

  // 상태 · 원인은 내용이 바뀔 때만 새 객체로 본다
  const states = useStable(
    statesIn,
    [...statesIn].map(([id, s]) => `${id}:${s.job.id}:${s.job.status}:${s.order ?? ""}:${s.job.started_at ?? ""}`).join("|"),
  );
  const builds = useStable(
    buildsIn,
    [...buildsIn].map(([id, p]) => `${id}:${p.pipeline_id}:${p.status}:${p.ref ?? ""}:${p.started_at ?? ""}`).join("|"),
  );
  // 맵에 실제로 칠해지는 GitLab 빌드 수 (연쇄 상태가 있는 노드는 연쇄 상태가 먼저다)
  const ownCount = useMemo(() => [...builds.keys()].filter((id) => !states.has(id)).length, [builds, states]);
  const origins = useStable(originsIn, [...originsIn].sort((a, b) => a - b).join(","));
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const select = useCallback((id: number | null) => selectRef.current(id), []);

  // ── 배치: 룰이 바뀔 때만 ──
  const key = structureKey(projects);
  const base = useMemo(() => layoutMap(projects), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // ── 영역 크기 ──
  const rootRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const W = size.w || 1000;
  const H = size.h || 600;
  // 영역이 배치보다 가로로 길면 가로로만 벌린다(이름표가 가로라 겹침이 생기지 않는다). 영역 크기가 바뀔 때만 달라진다
  const stretch = useMemo(() => {
    const bw = Math.max(1, base.bounds.maxX - base.bounds.minX);
    const bh = Math.max(1, base.bounds.maxY - base.bounds.minY);
    const area = Math.max(50, W - INSET.left - INSET.right) / Math.max(50, H - INSET.top - INSET.bottom);
    return Math.round(Math.max(1, Math.min(1.9, area / (bw / bh))) * 20) / 20;
  }, [base, W, H]);
  const g = useMemo(
    () => ({
      edges: base.edges,
      // 의존 없음 줄은 이름이 옆에 붙어 있으므로 벌리지 않는다
      nodes: base.nodes.map((n) => (n.isolated && base.isolatedRow ? n : { ...n, x: n.x * stretch })),
      columns: base.columns.map((c) => ({ ...c, x: c.x * stretch })),
      isolatedRow: base.isolatedRow,
      bounds: { ...base.bounds, minX: base.bounds.minX * stretch, maxX: base.bounds.maxX * stretch },
    }),
    [base, stretch],
  );

  const [full, setFull] = useState<"native" | "cover" | null>(null);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const read = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── 확대 · 이동: ref 에 두고 프레임마다 한 번 DOM 에만 쓴다(React 렌더 없음) ──
  const view = useRef<ViewTransform>({ k: 1, x: 0, y: 0 });
  const viewG = useRef<SVGGElement>(null);
  const frame = useRef(0);
  const paint = useCallback(() => {
    frame.current = 0;
    const el = viewG.current;
    if (!el) return;
    const v = view.current;
    el.setAttribute("transform", `translate(${v.x},${v.y}) scale(${v.k})`);
    // 확대 · 축소해도 노드 · 글씨는 덜 변하게 (맵은 넓어지고 점은 점으로 남는다, 줄여도 이름은 읽힌다). 배율이 바뀔 때만 쓴다
    const ns = Math.min(1.5, v.k ** -0.55).toFixed(3);
    if (el.dataset.ns !== ns) {
      el.dataset.ns = ns;
      el.style.setProperty("--ns", ns);
    }
  }, []);
  /** now: 기다리지 않고 바로 그린다 (맞춤 등 한 번짜리) */
  const setView = useCallback(
    (next: ViewTransform | ((v: ViewTransform) => ViewTransform), now = false) => {
      view.current = typeof next === "function" ? next(view.current) : next;
      if (now || typeof requestAnimationFrame !== "function") {
        if (frame.current) cancelAnimationFrame(frame.current);
        paint();
      } else if (!frame.current) frame.current = requestAnimationFrame(paint);
    },
    [paint],
  );
  useEffect(() => () => void (frame.current && cancelAnimationFrame(frame.current)), []);

  // 사용자가 손대기 전까지는 영역에 맞춘다. 상태가 바뀌는 새로 고침에는 건드리지 않는다
  const auto = useRef(true);
  // 정보 패널이 떠 있으면 패널을 뺀 나머지에 맞춘다 (좁은 화면에서는 패널이 거의 다 덮으므로 그대로)
  const panelOpen = panel !== null && panel !== undefined && panel !== false;
  const insetRight = panelOpen && W >= PANEL_W * 2 ? PANEL_W + 12 : INSET.right;
  const fit = useCallback(() => {
    auto.current = true;
    setView(fitView(g.bounds, W, H, { ...INSET, right: insetRight }), true);
  }, [g, W, H, insetRight, setView]);
  useLayoutEffect(() => {
    if (auto.current) setView(fitView(g.bounds, W, H, { ...INSET, right: insetRight }), true);
    else paint(); // 그림이 새로 붙었을 수 있으니 지금 위치를 다시 쓴다
  }, [g, W, H, insetRight, setView, paint]);

  // 고른 노드가 오른쪽 정보 패널 밑에 깔리면 보이는 곳까지만 옆으로 민다 (고를 때 한 번, 새로 고침에는 안 움직임)
  const selectedId = focus?.selectedId ?? null;
  useEffect(() => {
    const n = selectedId !== null ? g.nodes.find((x) => x.id === selectedId) : undefined;
    if (!n || W < PANEL_W * 2) return;
    setView((v) => {
      const limit = W - PANEL_W - 70;
      const sx = n.x * v.k + v.x;
      return sx > limit ? { ...v, x: v.x - (sx - limit) } : v;
    }, true);
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  // 휠 · 트랙패드 핀치(ctrl + 휠) — 페이지가 같이 스크롤되지 않게 passive 가 아닌 리스너로
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016));
      auto.current = false;
      setView((v) => zoomAt(v, e.clientX - rect.left, e.clientY - rect.top, factor));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [setView]);

  // 끌어서 이동 · 두 손가락 핀치. 끄는 동안에는 노드의 올리기 계산을 끈다(.rm-drag)
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ startX: number; startY: number; moved: boolean; pinch: number } | null>(null);
  const draggedRef = useRef(false);
  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    drag.current = { startX: e.clientX, startY: e.clientY, moved: false, pinch: pts.length === 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0 };
    draggedRef.current = false;
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const prev = pointers.current.get(e.pointerId);
    const d = drag.current;
    if (!prev || !d) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 2 && d.pinch > 0) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const rect = e.currentTarget.getBoundingClientRect();
      const mx = (pts[0].x + pts[1].x) / 2 - rect.left;
      const my = (pts[0].y + pts[1].y) / 2 - rect.top;
      const factor = dist / d.pinch;
      auto.current = false;
      draggedRef.current = true;
      setView((v) => zoomAt(v, mx, my, factor));
      d.pinch = dist;
      return;
    }
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_THRESHOLD) return;
    if (!d.moved) {
      d.moved = true;
      draggedRef.current = true;
      e.currentTarget.classList.add("rm-drag");
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    auto.current = false;
    setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  };
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) {
      drag.current = null;
      e.currentTarget.classList.remove("rm-drag");
    }
  };

  // 전체 화면: Fullscreen API, 거절되면 화면을 덮는 고정 레이어로 대신
  const toggleFull = () => {
    if (full === "native") {
      void document.exitFullscreen?.();
      return;
    }
    if (full === "cover") {
      setFull(null);
      return;
    }
    const el = rootRef.current;
    auto.current = true;
    try {
      const p = el?.requestFullscreen?.();
      if (p) p.then(() => setFull("native")).catch(() => setFull("cover"));
      else setFull("cover");
    } catch {
      setFull("cover");
    }
  };
  useEffect(() => {
    const onChange = () => {
      auto.current = true;
      setFull((f) => (document.fullscreenElement ? "native" : f === "native" ? null : f));
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  useEffect(() => {
    if (full !== "cover") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.body.dataset.modalOpen) {
        auto.current = true;
        setFull(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  const chainShown = states.size > 0 || origins.size > 0;

  const chip: CSSProperties = { display: "inline-flex", alignItems: "center", gap: "5px", fontSize: theme.fontSize.sm, whiteSpace: "nowrap", color: c.textSecondary };
  const overlay: CSSProperties = { position: "absolute", zIndex: 2, color: c.text, fontSize: theme.fontSize.base };
  const sample = (shape: NodeShape, fill: string, extra: Omit<React.SVGProps<SVGElement>, "r"> = {}) => (
    <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden>
      <Shape shape={shape} r={shape === "diamond" ? 4.6 : 5.2} fill={fill} {...extra} />
    </svg>
  );
  const line = (stroke: string, opacity: number, dash?: string) => (
    <svg width="22" height="8" aria-hidden>
      <line x1="0" y1="4" x2="22" y2="4" stroke={stroke} strokeOpacity={opacity} strokeWidth="1.5" strokeDasharray={dash} />
    </svg>
  );
  const legendItem: CSSProperties = { display: "inline-flex", alignItems: "center", gap: "5px", whiteSpace: "nowrap" };
  const legendRow: CSSProperties = { display: "flex", alignItems: "center", gap: "4px 14px", flexWrap: "wrap", minWidth: 0 };
  const legendKey: CSSProperties = { flex: "0 0 28px", color: c.textMuted };
  const legendStatuses = JOB_LEGEND_ORDER.filter((st) => counts[st]);
  const band: CSSProperties = { flexShrink: 0, display: "flex", alignItems: "center", background: c.surface, minWidth: 0 };

  return (
    <div
      ref={rootRef}
      data-guide="runs-map"
      style={{
        position: full === "cover" ? "fixed" : "relative",
        inset: full === "cover" ? 0 : undefined,
        zIndex: full === "cover" ? 900 : undefined,
        height: full ? "100vh" : embedded ? "100%" : "75vh",
        minHeight: embedded ? undefined : "560px",
        flex: embedded && !full ? "1 1 0" : undefined,
        minWidth: 0,
        flexShrink: embedded ? undefined : 0,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        background: c.surface,
        fontFamily: theme.fontFamily,
      }}
    >
      {/* 위 도구 줄: 상태별 수 · 찾기 · 맞춤 · 전체 화면 (맵 위에 겹치지 않는다) */}
      <div style={{ ...band, height: "56px", gap: "12px", padding: "0 16px", borderBottom: `1px solid ${c.border}` }}>
        <span aria-label="상태별 수" style={{ display: "inline-flex", gap: "12px", flexWrap: "nowrap", minWidth: 0, overflow: "hidden" }}>
          {legendStatuses.map((s) => (
            <span key={s} style={chip}>
              <span aria-hidden style={{ width: "8px", height: "8px", borderRadius: "50%", background: s === JobStatus.WAITING ? pal.wait[1] : toneColor[JOB_STATUS[s].tone] }} />
              {JOB_STATUS[s].label} <b style={{ fontWeight: 600, color: c.text }}>{counts[s]}</b>
            </span>
          ))}
          {ownCount > 0 && (
            <span style={chip} title={OWN_BUILD.hint}>
              <span aria-hidden style={{ width: "8px", height: "8px", borderRadius: "50%", boxSizing: "border-box", border: `1.5px solid ${toneColor.warning}` }} />
              {OWN_BUILD.title} <b style={{ fontWeight: 600, color: c.text }}>{ownCount}</b>
            </span>
          )}
          {legendStatuses.length === 0 && ownCount === 0 && <span style={{ ...chip, color: c.textMuted }}>칠할 연쇄 없음</span>}
        </span>
        <span style={{ flex: 1 }} />
        {tools}
        <Button type="button" variant="ghost" size="sm" onClick={fit} title="전체가 보이게 맞춤 (맵을 두 번 눌러도 됩니다)">
          맞춤
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={toggleFull} aria-pressed={full !== null} title={full ? "전체 화면 나가기 (Esc)" : "맵을 화면 전체로"}>
          {full ? "전체 화면 나가기" : "전체 화면"}
        </Button>
      </div>

      <div
        ref={boxRef}
        style={{
          position: "relative",
          flex: "1 1 0",
          minHeight: 0,
          overflow: "hidden",
          background: mapBg,
        }}
      >
        <svg
          ref={svgRef}
          className="rm-svg"
          role="group"
          aria-label="의존 관계 맵"
          width="100%"
          height="100%"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onClick={() => {
            if (!draggedRef.current) select(null);
          }}
          onDoubleClick={fit}
          style={{ display: "block", touchAction: "none", userSelect: "none", "--rm-focus": c.primary, "--rm-text": c.text } as CSSProperties}
        >
          <style>{STYLE}</style>
          <Scene g={g} states={states} builds={builds} origins={origins} focus={focus} matches={matches} pal={pal} viewG={viewG} draggedRef={draggedRef} onSelect={select} />
        </svg>

        {/* 왼쪽 위: 불러오는 중 · 오류 · 검색 결과 */}
        {header && <div style={{ ...overlay, top: "10px", left: "14px", display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", maxWidth: "56%" }}>{header}</div>}

        {/* 오른쪽: 연쇄 요약 · 프로젝트 정보 — 맵을 밀어내지 않고 위에 떠 있다 */}
        {panelOpen && (
          <div style={{ ...overlay, top: "12px", right: "12px", bottom: "12px", width: `min(${PANEL_W - 12}px, calc(100% - 24px))`, display: "flex", flexDirection: "column" }}>{panel}</div>
        )}
      </div>

      {/* 아래 범례 띠 — 상태(지금 보는 연쇄에 있는 것만) · 모양 · 선 */}
      <div aria-label="범례" style={{ ...band, flexDirection: "column", alignItems: "stretch", gap: "4px", padding: "9px 16px 10px", borderTop: `1px solid ${c.border}`, fontSize: "11.5px", color: c.textSecondary }}>
        <div style={legendRow}>
          <span style={legendKey}>상태</span>
          {chainShown ? (
            <>
              {legendStatuses.map((s) =>
                s === JobStatus.WAITING ? (
                  <span key={s} style={legendItem} title="대기 순번이 앞일수록(곧 돌 차례일수록) 진합니다">
                    <span aria-hidden style={{ display: "inline-flex", borderRadius: "2px", overflow: "hidden" }}>
                      {pal.wait.map((w) => (
                        <span key={w} style={{ width: "7px", height: "8px", background: w }} />
                      ))}
                    </span>
                    대기 · 진할수록 곧 차례
                  </span>
                ) : (
                  <span key={s} style={legendItem}>
                    {sample("circle", toneColor[JOB_STATUS[s].tone])}
                    {JOB_STATUS[s].label}
                  </span>
                ),
              )}
              {origins.size > 0 && (
                <span style={legendItem}>
                  <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden>
                    <circle r="3" fill={c.text} />
                    <circle r="6" fill="none" stroke={c.text} strokeWidth="1.2" />
                  </svg>
                  원인(릴리스)
                </span>
              )}
              <span style={legendItem}>{sample("circle", c.textMuted, { fillOpacity: 0.16, stroke: c.textMuted, strokeDasharray: "2 2" })}이 연쇄와 상관없음</span>
            </>
          ) : (
            <span style={{ color: c.textMuted }}>칠할 연쇄가 없어 모두 회색입니다</span>
          )}
          {ownCount > 0 && (
            <span style={legendItem} title={OWN_BUILD.hint}>
              <svg width="14" height="12" viewBox="-8 -7 16 14" aria-hidden>
                <circle r="3.2" fill={toneColor.warning} />
                <circle r="6" fill="none" stroke={toneColor.warning} strokeWidth="1.1" strokeOpacity="0.7" />
              </svg>
              {OWN_BUILD.title} 중 (연쇄 빌드 아님)
            </span>
          )}
        </div>
        <div style={legendRow}>
          <span style={legendKey}>모양</span>
          {[1, 2, 3].map((t) => (
            <span key={t} style={legendItem}>
              {sample(PROJECT_TYPE_SHAPE[t].shape, c.textMuted)}
              {PROJECT_TYPE[t].label}
            </span>
          ))}
          <span style={{ ...legendItem, color: c.textMuted }}>· 클수록 다시 빌드되는 수가 많음</span>
        </div>
        <div style={legendRow}>
          <span style={legendKey}>선</span>
          <span style={legendItem}>{line(c.textMuted, 0.5)}의존 (왼쪽 → 오른쪽으로 씀)</span>
          <span style={legendItem}>{line(accent, 0.85)}이 연쇄에 걸린 연결</span>
          <span style={legendItem} title="의존 대상이 DYNAMIC — 이 연결로는 자동으로 다시 빌드되지 않습니다">
            {line(c.warning, 0.85, "4 4")}DYNAMIC 연결 (자동 재빌드 안 됨)
          </span>
        </div>
      </div>
    </div>
  );
}
