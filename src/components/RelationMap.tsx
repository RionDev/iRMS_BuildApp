import { useThemeStore } from "@common/stores/themeStore";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { JOB_LEGEND_ORDER, JOB_STATUS, JobStatus, ORIGIN_LABEL, PROJECT_TYPE, PROJECT_TYPE_SHAPE, type NodeShape, type Tone } from "../constants";
import { nodeCaption, type NodeState } from "../utils/chain";
import { Shape } from "./TypeGlyph";
import { fitView, layoutMap, structureKey, zoomAt, type MapInput, type ViewTransform } from "../utils/forceLayout";

/** 선택한 프로젝트와의 관계 — 없으면(null) 아무것도 고르지 않은 상태 */
export interface MapFocus {
  selectedId: number;
  /** 릴리스되면 다시 빌드되는 프로젝트 */
  rebuild: ReadonlySet<number>;
  /** 직접 쓰는 것 + 자동으로 다시 빌드되지 않는 것 */
  related: ReadonlySet<number>;
}

const STYLE = `
.rm-node { cursor: pointer; outline: none; }
.rm-node:focus-visible .rm-ring { stroke: var(--rm-focus); stroke-width: 2; stroke-opacity: 1; }
.rm-pulse { animation: rm-pulse 2.2s ease-out infinite; transform-box: fill-box; transform-origin: center; }
@keyframes rm-pulse { 0% { transform: scale(0.7); opacity: 0.8; } 100% { transform: scale(1.9); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .rm-pulse { animation: none; opacity: 0; } }
`;

/** 겹쳐 놓은 도구 · 범례가 가리는 만큼 — 맞춤할 때 비켜 준다 */
const INSET = { top: 48, right: 28, bottom: 76, left: 28 };
const DRAG_THRESHOLD = 4;
/** 오른쪽 정보 패널 폭 (여백 포함) */
const PANEL_W = 316;
/** 연쇄와 상관없는 노드의 크기 (가장 작은 단계) */
const QUIET_R = 6;
const mix = (a: string, pct: number, b: string) => `color-mix(in srgb, ${a} ${pct}%, ${b})`;

/**
 * 관계 맵 (SVG). 노드 = 룰의 프로젝트, 선 = 의존(직접 연결만).
 * 모양 = 유형, 크기 = 영향(다시 빌드되는 수), 색 = 연쇄 빌드 상태.
 * 배치는 룰이 바뀔 때만(structureKey) 다시 계산하고, 확대 · 이동 상태는 자동 새로 고침에 그대로 둔다.
 */
export function RelationMap({
  projects,
  states,
  origins,
  focus,
  matches,
  onSelect,
  counts,
  header,
  tools,
  panel,
}: {
  projects: MapInput[];
  states: ReadonlyMap<number, NodeState>;
  /** 연쇄를 시작시킨 프로젝트 */
  origins: ReadonlySet<number>;
  focus: MapFocus | null;
  /** 이름 검색에 맞은 프로젝트 — null 이면 검색 안 함 */
  matches: ReadonlySet<number> | null;
  onSelect: (id: number | null) => void;
  /** 상태별 개수 (오른쪽 위 요약 칩) */
  counts: Record<number, number>;
  /** 왼쪽 위 — 무엇을 보고 있는지 */
  header: ReactNode;
  /** 오른쪽 위 — 찾기 칸 */
  tools: ReactNode;
  /** 오른쪽에 겹쳐 뜨는 정보 패널 (없으면 null) */
  panel: ReactNode;
}) {
  const { theme, isDarkMode } = useThemeStore();
  const c = theme.colors;
  // 테마 토큰만 섞어 쓴다. 어두운 바탕에서는 한 톤 밝게, 대기는 화면을 덮지 않게 차분한 파랑
  const toneColor: Record<Tone, string> = {
    info: mix(c.primaryHover, isDarkMode ? 62 : 55, c.textMuted),
    warning: c.warning,
    success: isDarkMode ? mix(c.success, 78, c.text) : c.success,
    danger: isDarkMode ? mix(c.danger, 80, c.text) : c.danger,
    muted: c.textMuted,
  };
  /** 이 연쇄에 걸린 연결 — 청록 */
  const accent = isDarkMode ? mix(c.success, 55, c.primaryHover) : mix(c.success, 60, c.primary);
  const mapBg = isDarkMode ? mix(c.pageBackground, 50, c.sidebarBackground) : mix(c.pageBackground, 70, c.surface);

  // ── 배치: 룰이 바뀔 때만 ──
  const key = structureKey(projects);
  const base = useMemo(() => layoutMap(projects), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // ── 영역 크기 ──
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
      nodes: base.nodes.map((n) => ({ ...n, x: n.x * stretch })),
      bounds: { ...base.bounds, minX: base.bounds.minX * stretch, maxX: base.bounds.maxX * stretch },
    }),
    [base, stretch],
  );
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

  // ── 영역 크기 · 전체 화면 ──
  const [full, setFull] = useState<"native" | "cover" | null>(null);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── 확대 · 이동. 사용자가 손대기 전까지는 영역에 맞춘다. 상태가 바뀌는 새로 고침에는 건드리지 않는다 ──
  const [view, setView] = useState<ViewTransform>({ k: 1, x: 0, y: 0 });
  const auto = useRef(true);
  // 정보 패널이 떠 있으면 패널을 뺀 나머지에 맞춘다 (좁은 화면에서는 패널이 거의 다 덮으므로 그대로)
  const panelOpen = panel !== null && panel !== undefined && panel !== false;
  const insetRight = panelOpen && W >= PANEL_W * 2 ? PANEL_W + 12 : INSET.right;
  const fit = useCallback(() => {
    auto.current = true;
    setView(fitView(g.bounds, W, H, { ...INSET, right: insetRight }));
  }, [g, W, H, insetRight]);
  useEffect(() => {
    if (auto.current) setView(fitView(g.bounds, W, H, { ...INSET, right: insetRight }));
  }, [g, W, H, insetRight]);

  // 고른 노드가 오른쪽 정보 패널 밑에 깔리면 보이는 곳까지만 옆으로 민다 (고를 때 한 번, 새로 고침에는 안 움직임)
  const selectedId = focus?.selectedId ?? null;
  useEffect(() => {
    const n = selectedId !== null ? nodeById.get(selectedId) : undefined;
    if (!n || W < PANEL_W * 2) return;
    setView((v) => {
      const limit = W - PANEL_W - 70;
      const sx = n.x * v.k + v.x;
      return sx > limit ? { ...v, x: v.x - (sx - limit) } : v;
    });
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
  }, []);

  // 끌어서 이동 · 두 손가락 핀치
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ startX: number; startY: number; moved: boolean; pinch: number } | null>(null);
  const draggedRef = useRef(false);
  const [dragging, setDragging] = useState(false);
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
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 2 && d.pinch > 0) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const rect = e.currentTarget.getBoundingClientRect();
      const mx = (pts[0].x + pts[1].x) / 2 - rect.left;
      const my = (pts[0].y + pts[1].y) / 2 - rect.top;
      auto.current = false;
      draggedRef.current = true;
      setView((v) => zoomAt(v, mx, my, dist / d.pinch));
      d.pinch = dist;
      return;
    }
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_THRESHOLD) return;
    if (!d.moved) {
      d.moved = true;
      draggedRef.current = true;
      setDragging(true);
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    auto.current = false;
    setView((v) => ({ ...v, x: v.x + e.clientX - prev.x, y: v.y + e.clientY - prev.y }));
  };
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) {
      drag.current = null;
      setDragging(false);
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
    const el = boxRef.current;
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

  // "빌드 중 3분" 을 위해 30초마다 글자만 다시 그린다
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const [hover, setHover] = useState<number | null>(null);

  // 지금 보는 연쇄에 든 노드 (원인 + job 이 있는 프로젝트)
  const inChain = (id: number) => origins.has(id) || states.has(id);
  /** 칠할 연쇄가 있는가 — 없으면(쉬는 중) 모든 노드를 같은 차분한 색으로, 크기는 영향 그대로 보인다 */
  const chainShown = states.size > 0 || origins.size > 0;
  // 확대 · 축소해도 노드 · 글씨는 덜 변하게 (맵은 넓어지고 점은 점으로 남는다, 줄여도 이름은 읽힌다)
  const nodeScale = Math.min(1.5, view.k ** -0.55);
  const strong = (id: number) => focus !== null && (id === focus.selectedId || focus.rebuild.has(id));
  const nodeOpacity = (id: number) => {
    if (matches !== null) return matches.has(id) ? 1 : 0.2;
    if (hover !== null) return id === hover || neighbors.get(hover)?.has(id) ? 1 : 0.3;
    if (focus === null) return 1;
    if (strong(id)) return 1;
    if (focus.related.has(id)) return 0.85;
    return inChain(id) ? 0.5 : 0.3;
  };

  const small = "11px";
  const chip: CSSProperties = { display: "inline-flex", alignItems: "center", gap: "4px", fontSize: small, whiteSpace: "nowrap", color: c.textMuted };
  const overlay: CSSProperties = { position: "absolute", zIndex: 2, color: c.text, fontSize: theme.fontSize.base };
  const boxBg: CSSProperties = { background: mix(c.surface, 88, "transparent"), border: `1px solid ${c.border}`, borderRadius: theme.radius.md };
  const mapButton: CSSProperties = { ...boxBg, padding: "4px 10px", color: c.textMuted, fontFamily: theme.fontFamily, fontSize: small, cursor: "pointer" };
  const sample = (shape: NodeShape, fill: string, extra: Omit<React.SVGProps<SVGElement>, "r"> = {}) => (
    <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden>
      <Shape shape={shape} r={shape === "diamond" ? 4.6 : 5.2} fill={fill} {...extra} />
    </svg>
  );
  const line = (stroke: string, opacity: number, dash?: string) => (
    <svg width="22" height="8" aria-hidden>
      <line x1="0" y1="4" x2="22" y2="4" stroke={stroke} strokeOpacity={opacity} strokeWidth="1.25" strokeDasharray={dash} />
    </svg>
  );
  const legendItem: CSSProperties = { display: "inline-flex", alignItems: "center", gap: "5px", whiteSpace: "nowrap" };
  const legendStatuses = JOB_LEGEND_ORDER.filter((st) => counts[st]);

  return (
    <div
      ref={boxRef}
      data-guide="runs-map"
      style={{
        position: full === "cover" ? "fixed" : "relative",
        inset: full === "cover" ? 0 : undefined,
        zIndex: full === "cover" ? 900 : undefined,
        height: full ? "100vh" : "75vh",
        minHeight: "560px",
        flexShrink: 0,
        overflow: "hidden",
        background: mapBg,
        borderRadius: full ? 0 : theme.radius.lg,
        fontFamily: theme.fontFamily,
      }}
    >
      <svg
        ref={svgRef}
        role="group"
        aria-label="의존 관계 맵"
        width="100%"
        height="100%"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={() => {
          if (!draggedRef.current) onSelect(null);
        }}
        onDoubleClick={fit}
        style={{ display: "block", cursor: dragging ? "grabbing" : "grab", touchAction: "none", userSelect: "none", "--rm-focus": c.primary } as CSSProperties}
      >
        <style>{STYLE}</style>
        <defs>
          <filter id="rm-glow" x="-150%" y="-150%" width="400%" height="400%">
            <feGaussianBlur stdDeviation="5" />
          </filter>
        </defs>
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          <g fill="none" strokeLinecap="round">
            {g.edges.map((e) => {
              const a = nodeById.get(e.from);
              const b = nodeById.get(e.to);
              if (!a || !b) return null;
              // 지금 보는 연쇄에 실제로 걸린 연결: 양쪽이 다 연쇄에 있고 자동 재빌드되는(실선) 연결
              const chain = !e.dynamic && inChain(e.from) && inChain(e.to);
              const rebuild = focus !== null && !e.dynamic && strong(e.from) && strong(e.to);
              const uses = focus !== null && e.to === focus.selectedId;
              const touched = hover !== null && (e.from === hover || e.to === hover);
              // 선은 배경처럼 조용하게: 기본은 아주 흐린 점선, 걸린 연결만 가는 청록 실선
              let stroke = e.dynamic ? c.warning : chain ? accent : c.textMuted;
              let width = chain ? 1.15 : 1;
              let opacity = e.dynamic ? 0.3 : chain ? 0.45 : 0.2;
              let dash: string | undefined = e.dynamic ? "4 4" : chain ? undefined : "2 4";
              if (matches !== null) opacity *= 0.4;
              else if (hover !== null) {
                opacity = touched ? 0.85 : opacity * 0.35;
                if (touched) width = 1.25;
              } else if (focus !== null) {
                if (rebuild) {
                  stroke = accent;
                  width = 1.5;
                  opacity = 0.9;
                  dash = undefined;
                } else if (uses) {
                  stroke = e.dynamic ? c.warning : c.text;
                  width = 1.25;
                  opacity = 0.6;
                } else opacity *= 0.35;
              }
              return (
                <line
                  key={`${e.from}-${e.to}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={stroke}
                  strokeWidth={width * nodeScale}
                  strokeOpacity={opacity}
                  strokeDasharray={dash}
                  data-kind={e.dynamic ? "dynamic" : chain ? "chain" : "dep"}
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
            const quiet = chainShown && !st && !origin; // 지금 연쇄와 상관없는 노드
            const active = hover === n.id || selected;
            const r = quiet ? QUIET_R : n.r;
            const color = meta ? toneColor[meta.tone] : c.textMuted;
            // 한마디: 연쇄에 든 노드는 늘, 상관없는 노드는 올리거나 골랐을 때만(영향 수)
            const caption = st || active ? nodeCaption(st, n.rebuildCount, now) : "";
            const label = [
              n.name,
              PROJECT_TYPE[n.type]?.label,
              meta ? `${meta.label}${st?.order !== undefined ? ` ${st.order}번째` : ""}` : null,
              origin ? ORIGIN_LABEL : null,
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
                data-status={st?.job.status ?? 0}
                transform={`translate(${n.x},${n.y}) scale(${nodeScale})`}
                opacity={nodeOpacity(n.id)}
                onPointerEnter={() => setHover(n.id)}
                onPointerLeave={() => setHover((h) => (h === n.id ? null : h))}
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
                {/* 누르기 쉽게: 보이는 점보다 넓은 투명 영역 */}
                <circle r={Math.max(r + 5, 11)} fill="transparent" />
                {building && (
                  <>
                    <circle r={r + 5} fill={color} fillOpacity={0.55} filter="url(#rm-glow)" />
                    <circle className="rm-pulse" r={r + 4} fill="none" stroke={color} strokeWidth={1.25} />
                  </>
                )}
                {failed && <circle r={r + pad} fill="none" stroke={color} strokeWidth={1.2} strokeOpacity={0.85} />}
                {origin && <circle r={r + pad} fill="none" stroke={c.text} strokeWidth={1.25} strokeOpacity={0.9} />}
                <circle
                  className="rm-ring"
                  r={r + pad + (origin || failed ? 3.5 : 0)}
                  fill="none"
                  stroke={c.primaryHover}
                  strokeWidth={1.5}
                  strokeOpacity={selected || matched ? 1 : 0}
                />
                <Shape shape={shape} r={r} fill={mapBg} />
                <Shape
                  shape={shape}
                  r={r}
                  fill={color}
                  fillOpacity={quiet ? 0.16 : meta || origin ? 1 : 0.5}
                  stroke={quiet ? c.textMuted : "none"}
                  strokeOpacity={0.7}
                  strokeWidth={1}
                  strokeDasharray={quiet ? "2 2" : undefined}
                />
                <g style={{ pointerEvents: "none", paintOrder: "stroke" }} stroke={mapBg} strokeWidth={2.5} strokeLinejoin="round" textAnchor="middle">
                  <text
                    y={r + 13 + (shape === "diamond" ? 2 : 0)}
                    fontSize={11}
                    fontWeight={600}
                    fill={quiet && !active ? c.textMuted : c.text}
                    fillOpacity={quiet && !active ? 0.75 : meta || origin || active ? 1 : 0.85}
                  >
                    {n.name}
                  </text>
                  {caption && (
                    <text y={r + 24 + (shape === "diamond" ? 2 : 0)} fontSize={9} fill={st && (building || failed) ? color : c.textMuted}>
                      {caption}
                    </text>
                  )}
                </g>
              </g>
            );
          })}
        </g>
      </svg>

      {/* 왼쪽 위: 무엇을 보고 있는지 */}
      <div style={{ ...overlay, top: "12px", left: "16px", display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", maxWidth: "56%" }}>{header}</div>

      {/* 오른쪽 위: 요약 숫자 · 찾기 */}
      <div style={{ ...overlay, top: "10px", right: "12px", display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end", maxWidth: "42%" }}>
        <span aria-label="상태별 수" style={{ display: "inline-flex", gap: "10px", flexWrap: "wrap", justifyContent: "flex-end" }}>
          {legendStatuses.map((s) => (
            <span key={s} style={chip}>
              <span aria-hidden style={{ width: "7px", height: "7px", borderRadius: "50%", background: toneColor[JOB_STATUS[s].tone] }} />
              {JOB_STATUS[s].label} <b style={{ fontWeight: 700, color: c.text }}>{counts[s]}</b>
            </span>
          ))}
        </span>
        {tools}
      </div>

      {/* 오른쪽: 고른 프로젝트 정보 — 맵을 밀어내지 않고 위에 뜬다 */}
      {panelOpen && (
        <div style={{ ...overlay, top: "44px", right: "12px", bottom: "48px", width: `min(${PANEL_W - 16}px, calc(100% - 24px))`, display: "flex", flexDirection: "column" }}>{panel}</div>
      )}

      {/* 왼쪽 아래: 범례 — 색은 지금 보는 연쇄에 실제로 있는 상태만 */}
      <div
        aria-label="범례"
        style={{ ...overlay, ...boxBg, left: "12px", bottom: "12px", maxWidth: "calc(100% - 170px)", fontSize: small, color: c.textMuted, padding: "6px 10px", display: "flex", flexDirection: "column", gap: "4px" }}
      >
        {chainShown && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "3px 12px" }}>
            {legendStatuses.map((s) => (
              <span key={s} style={legendItem}>
                {sample("circle", toneColor[JOB_STATUS[s].tone])}
                {JOB_STATUS[s].label}
              </span>
            ))}
            {origins.size > 0 && (
              <span style={legendItem}>
                <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden>
                  <circle r="3" fill={c.text} />
                  <circle r="6" fill="none" stroke={c.text} strokeWidth="1.2" />
                </svg>
                원인
              </span>
            )}
            <span style={legendItem}>{sample("circle", c.textMuted, { fillOpacity: 0.16, stroke: c.textMuted, strokeDasharray: "2 2" })}해당 없음</span>
            <span style={legendItem}>{line(accent, 0.8)}이 연쇄에 걸린 연결</span>
          </div>
        )}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "3px 12px" }}>
          {[1, 2, 3].map((t) => (
            <span key={t} style={legendItem}>
              {sample(PROJECT_TYPE_SHAPE[t].shape, c.textMuted)}
              {PROJECT_TYPE[t].label}
            </span>
          ))}
          <span style={legendItem} title="릴리스되면 다시 빌드되는 프로젝트가 많을수록 큽니다">
            <svg width="18" height="12" viewBox="-9 -7 18 14" aria-hidden>
              <circle cx="-5.5" r="2.2" fill={c.textMuted} />
              <circle cx="3" r="5" fill={c.textMuted} />
            </svg>
            크기 = 영향
          </span>
          <span style={legendItem}>{line(c.textMuted, 0.6, "2 4")}의존</span>
          <span style={legendItem} title="의존 대상이 DYNAMIC — 이 연결로는 자동으로 다시 빌드되지 않습니다">
            {line(c.warning, 0.8, "4 4")}DYNAMIC 연결 (자동 재빌드 안 됨)
          </span>
        </div>
      </div>

      {/* 오른쪽 아래: 맞춤 · 전체 화면 */}
      <div style={{ ...overlay, right: "12px", bottom: "12px", display: "flex", gap: "6px" }}>
        <button type="button" onClick={fit} title="전체가 보이게 맞춤 (맵을 두 번 눌러도 됩니다)" style={mapButton}>
          맞춤
        </button>
        <button type="button" onClick={toggleFull} aria-pressed={full !== null} title={full ? "전체 화면 나가기 (Esc)" : "맵을 화면 전체로"} style={mapButton}>
          <span aria-hidden>⛶ </span>
          {full ? "나가기" : "Full"}
        </button>
      </div>
    </div>
  );
}
