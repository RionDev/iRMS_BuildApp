import { useThemeStore } from "@common/stores/themeStore";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { JOB_LEGEND_ORDER, JOB_MARK, JOB_STATUS, JobStatus, ORIGIN_LABEL, PROJECT_TYPE, PROJECT_TYPE_SHAPE, type NodeShape, type Tone } from "../constants";
import { nodeCaption, type NodeState } from "../utils/chain";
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
.rm-node:focus-visible .rm-ring { stroke: var(--rm-focus); stroke-width: 3; stroke-opacity: 1; }
.rm-pulse { animation: rm-pulse 1.8s ease-out infinite; transform-box: fill-box; transform-origin: center; }
@keyframes rm-pulse { 0% { transform: scale(0.75); opacity: 0.9; } 100% { transform: scale(1.7); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .rm-pulse { animation: none; opacity: 0; } }
`;

/** 겹쳐 놓은 도구 · 범례가 가리는 만큼 — 맞춤할 때 비켜 준다 */
const INSET = { top: 56, right: 24, bottom: 92, left: 24 };
const DRAG_THRESHOLD = 4;
/** 오른쪽 정보 패널 폭 (여백 포함) */
const PANEL_W = 372;

/** 유형별 모양 (가운데가 원점) */
function Shape({ shape, r, ...rest }: { shape: NodeShape; r: number } & React.SVGProps<SVGElement>) {
  if (shape === "diamond") {
    const d = r * 1.25;
    return <path d={`M0,${-d} L${d},0 L0,${d} L${-d},0 Z`} strokeLinejoin="round" {...(rest as React.SVGProps<SVGPathElement>)} />;
  }
  if (shape === "square") {
    const h = r * 0.92;
    return <rect x={-h} y={-h} width={h * 2} height={h * 2} rx={r * 0.32} {...(rest as React.SVGProps<SVGRectElement>)} />;
  }
  return <circle r={r} {...(rest as React.SVGProps<SVGCircleElement>)} />;
}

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
  const { theme } = useThemeStore();
  const c = theme.colors;
  const toneColor: Record<Tone, string> = { info: c.primary, warning: c.warning, success: c.success, danger: c.danger, muted: c.textMuted };

  // ── 배치: 룰이 바뀔 때만 ──
  const key = structureKey(projects);
  const g = useMemo(() => layoutMap(projects), [key]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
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
  const W = size.w || 1000;
  const H = size.h || 600;

  // ── 확대 · 이동. 사용자가 손대기 전까지는 영역에 맞춘다. 상태가 바뀌는 새로 고침에는 건드리지 않는다 ──
  const [view, setView] = useState<ViewTransform>({ k: 1, x: 0, y: 0 });
  const auto = useRef(true);
  const fit = useCallback(() => {
    auto.current = true;
    setView(fitView(g.bounds, W, H, INSET));
  }, [g, W, H]);
  useEffect(() => {
    if (auto.current) setView(fitView(g.bounds, W, H, INSET));
  }, [g, W, H]);

  // 고른 노드가 오른쪽 정보 패널 밑에 깔리면 보이는 곳까지만 옆으로 민다 (고를 때 한 번, 새로 고침에는 안 움직임)
  const selectedId = focus?.selectedId ?? null;
  useEffect(() => {
    const n = selectedId !== null ? nodeById.get(selectedId) : undefined;
    if (!n || W < PANEL_W * 2) return;
    setView((v) => {
      const limit = W - PANEL_W - 60;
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
  const strong = (id: number) => focus !== null && (id === focus.selectedId || focus.rebuild.has(id));
  const nodeOpacity = (id: number) => {
    if (matches !== null) return matches.has(id) ? 1 : 0.18;
    if (hover !== null) return id === hover || neighbors.get(hover)?.has(id) ? 1 : 0.22;
    if (focus === null) return 1;
    if (strong(id)) return 1;
    if (focus.related.has(id)) return 0.85;
    return inChain(id) ? 0.55 : 0.2;
  };

  const chip = (bg: string): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    padding: "2px 9px",
    borderRadius: "999px",
    border: `1px solid ${c.border}`,
    background: bg,
    fontSize: theme.fontSize.sm,
    whiteSpace: "nowrap",
    color: c.text,
  });
  const overlay: CSSProperties = { position: "absolute", zIndex: 2, color: c.text, fontSize: theme.fontSize.base };
  const boxBg: CSSProperties = { background: c.surface, border: `1px solid ${c.border}`, borderRadius: theme.radius.md, boxShadow: theme.shadow.card };
  const mapButton: CSSProperties = {
    ...boxBg,
    padding: "6px 12px",
    color: c.text,
    fontFamily: theme.fontFamily,
    fontSize: theme.fontSize.base,
    cursor: "pointer",
  };
  const sample = (shape: NodeShape, fill: string, extra: Omit<React.SVGProps<SVGElement>, "r"> = {}) => (
    <svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden>
      <Shape shape={shape} r={shape === "diamond" ? 5 : 6} fill={fill} {...extra} />
    </svg>
  );
  const line = (stroke: string, dash?: string) => (
    <svg width="26" height="8" aria-hidden>
      <line x1="0" y1="4" x2="26" y2="4" stroke={stroke} strokeWidth="1.6" strokeDasharray={dash} />
    </svg>
  );
  const legendItem: CSSProperties = { display: "inline-flex", alignItems: "center", gap: "5px", whiteSpace: "nowrap" };

  return (
    <div
      ref={boxRef}
      data-guide="runs-map"
      style={{
        position: full === "cover" ? "fixed" : "relative",
        inset: full === "cover" ? 0 : undefined,
        zIndex: full === "cover" ? 900 : undefined,
        height: full ? "100vh" : "70vh",
        minHeight: "560px",
        flexShrink: 0,
        overflow: "hidden",
        background: c.pageBackground,
        border: `1px solid ${c.border}`,
        borderRadius: full ? 0 : theme.radius.md,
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
              let stroke = e.dynamic ? c.warning : chain ? c.text : c.textMuted;
              let width = chain ? 1.3 : 1;
              let opacity = e.dynamic ? 0.55 : chain ? 0.6 : 0.32;
              let dash: string | undefined = e.dynamic ? "5 4" : chain ? undefined : "2 4";
              if (matches !== null) opacity *= 0.35;
              else if (hover !== null) opacity = touched ? 0.95 : opacity * 0.25;
              else if (focus !== null) {
                if (rebuild) {
                  stroke = c.primary;
                  width = 2;
                  opacity = 0.95;
                  dash = undefined;
                } else if (uses) {
                  stroke = e.dynamic ? c.warning : c.text;
                  width = 1.4;
                  opacity = 0.85;
                } else opacity *= 0.25;
              }
              return <line key={`${e.from}-${e.to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={stroke} strokeWidth={width} strokeOpacity={opacity} strokeDasharray={dash} />;
            })}
          </g>
          {g.nodes.map((n) => {
            const st = states.get(n.id);
            const meta = st ? JOB_STATUS[st.job.status] : undefined;
            const color = meta ? toneColor[meta.tone] : c.textMuted;
            const building = st?.job.status === JobStatus.BUILDING;
            const selected = focus?.selectedId === n.id;
            const origin = origins.has(n.id);
            const matched = matches?.has(n.id) ?? false;
            const shape = PROJECT_TYPE_SHAPE[n.type]?.shape ?? "circle";
            const mark = st ? (st.order !== undefined ? String(st.order) : JOB_MARK[st.job.status]) : "";
            const caption = nodeCaption(st, n.rebuildCount, now);
            const quiet = !st && !origin; // 지금 연쇄와 상관없는 노드
            const label = [
              n.name,
              PROJECT_TYPE[n.type]?.label,
              meta ? `${meta.label}${st?.order !== undefined ? ` ${st.order}번째` : ""}` : null,
              origin ? ORIGIN_LABEL : null,
            ]
              .filter(Boolean)
              .join(" · ");
            const ringR = n.r + (shape === "diamond" ? 7 : 5);
            return (
              <g
                key={n.id}
                className="rm-node"
                role="button"
                tabIndex={0}
                aria-label={label}
                aria-pressed={selected}
                data-status={st?.job.status ?? 0}
                transform={`translate(${n.x},${n.y})`}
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
                <title>{caption ? `${label} — ${caption}` : label}</title>
                {building && <circle className="rm-pulse" r={ringR + 3} fill="none" stroke={color} strokeWidth={2.5} />}
                <circle
                  className="rm-ring"
                  r={ringR + (origin ? 4 : 0)}
                  fill="none"
                  stroke={c.primary}
                  strokeWidth={selected ? 3 : 2}
                  strokeOpacity={selected || matched ? 1 : 0}
                />
                {origin && <circle r={ringR} fill="none" stroke={c.text} strokeWidth={2} />}
                <Shape shape={shape} r={n.r} fill={c.pageBackground} />
                <Shape
                  shape={shape}
                  r={n.r}
                  fill={color}
                  fillOpacity={quiet ? 0.22 : 1}
                  stroke={quiet ? c.textMuted : origin && !st ? c.text : "none"}
                  strokeWidth={1.2}
                  strokeDasharray={quiet ? "2.5 2.5" : undefined}
                />
                {mark && (
                  <text y={n.r * 0.36} fontSize={Math.max(8, n.r * (mark.length > 1 ? 0.95 : 1.05))} fontWeight={700} textAnchor="middle" fill={c.primaryText} style={{ pointerEvents: "none" }}>
                    {mark}
                  </text>
                )}
                <g style={{ pointerEvents: "none", paintOrder: "stroke" }} stroke={c.pageBackground} strokeWidth={3} strokeLinejoin="round" textAnchor="middle">
                  <text y={n.r + 13 + (shape === "diamond" ? 2 : 0)} fontSize={10.5} fontWeight={700} fill={c.text} fillOpacity={quiet ? 0.6 : 1}>
                    {n.name}
                  </text>
                  {caption && (
                    <text y={n.r + 24 + (shape === "diamond" ? 2 : 0)} fontSize={8.5} fill={c.textMuted} fillOpacity={quiet ? 0.8 : 1}>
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
      <div style={{ ...overlay, top: "12px", left: "14px", display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap", maxWidth: "52%" }}>{header}</div>

      {/* 오른쪽 위: 찾기 · 요약 숫자 */}
      <div style={{ ...overlay, top: "10px", right: "12px", display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end", maxWidth: "46%" }}>
        <span aria-label="상태별 수" style={{ display: "inline-flex", gap: "6px", flexWrap: "wrap", justifyContent: "flex-end" }}>
          {JOB_LEGEND_ORDER.filter((s) => counts[s]).map((s) => (
            <span key={s} style={chip(c.surface)}>
              <span aria-hidden style={{ width: "8px", height: "8px", borderRadius: "50%", background: toneColor[JOB_STATUS[s].tone] }} />
              {JOB_STATUS[s].label} <b style={{ fontWeight: 700 }}>{counts[s]}</b>
            </span>
          ))}
        </span>
        {tools}
      </div>

      {/* 오른쪽: 고른 프로젝트 정보 — 맵을 밀어내지 않고 위에 뜬다 */}
      {panel && (
        <div style={{ ...overlay, top: "52px", right: "12px", bottom: "58px", width: "min(360px, calc(100% - 24px))", display: "flex", flexDirection: "column" }}>{panel}</div>
      )}

      {/* 왼쪽 아래: 범례 */}
      <div
        aria-label="범례"
        style={{ ...overlay, ...boxBg, left: "12px", bottom: "12px", maxWidth: "calc(100% - 200px)", fontSize: theme.fontSize.sm, opacity: 0.96 }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", padding: "7px 12px", borderBottom: `1px solid ${c.border}` }}>
          {JOB_LEGEND_ORDER.map((s) => (
            <span key={s} style={legendItem}>
              <svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden>
                <circle r="7" fill={toneColor[JOB_STATUS[s].tone]} />
                <text y="3" fontSize="8.5" fontWeight="700" textAnchor="middle" fill={c.primaryText}>
                  {s === 1 ? "1" : JOB_MARK[s]}
                </text>
              </svg>
              {JOB_STATUS[s].label}
            </span>
          ))}
          <span style={legendItem}>{sample("circle", c.textMuted, { fillOpacity: 0.22, stroke: c.textMuted, strokeDasharray: "2.5 2.5" })}해당 없음</span>
          <span style={legendItem}>
            <svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden>
              <circle r="3.5" fill={c.textMuted} />
              <circle r="6.5" fill="none" stroke={c.text} strokeWidth="1.5" />
            </svg>
            원인
          </span>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", padding: "7px 12px" }}>
          {[1, 2, 3].map((t) => (
            <span key={t} style={legendItem}>
              {sample(PROJECT_TYPE_SHAPE[t].shape, c.textMuted)}
              {PROJECT_TYPE[t].label}
            </span>
          ))}
          <span style={legendItem} title="다시 빌드되는 프로젝트가 많을수록 큽니다">
            <svg width="22" height="16" viewBox="-11 -8 22 16" aria-hidden>
              <circle cx="-6" r="3" fill={c.textMuted} />
              <circle cx="4" r="6" fill={c.textMuted} />
            </svg>
            크기 = 영향
          </span>
          <span style={legendItem}>{line(c.text)}이 연쇄에 걸린 연결</span>
          <span style={legendItem}>{line(c.textMuted, "2 4")}의존</span>
          <span style={legendItem} title="의존 대상이 DYNAMIC — 이 연결로는 자동으로 다시 빌드되지 않습니다">
            {line(c.warning, "5 4")}DYNAMIC 연결 (자동 재빌드 안 됨)
          </span>
        </div>
      </div>

      {/* 오른쪽 아래: 맞춤 · 전체 화면 */}
      <div style={{ ...overlay, right: "12px", bottom: "12px", display: "flex", gap: "8px" }}>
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
