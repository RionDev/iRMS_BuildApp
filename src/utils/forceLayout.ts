/**
 * 관계 맵 배치 — 힘 기반(force-directed). 라이브러리 없이 순수 계산만 한다.
 * - 노드끼리 밀어내고, 간선이 당기고, 가운데로 약하게 모은다(의존이 많을수록 더 세게 → 가운데로)
 * - 노드 + 이름표를 한 상자로 보고 겹치지 않게 떼어 놓는다
 * - 의존 깊이 쪽으로 약하게 끈다: 아무것도 안 쓰는 프로젝트가 왼쪽, 맨 위에서 쓰는 프로젝트가 오른쪽 (줄은 안 세움 — 선 교차만 줄인다)
 * - 아무와도 안 이어진 노드는 이어진 무리 바깥 둘레에 고르게 흩어 놓는다
 * - 난수는 고정된 씨앗에서만 나온다 → 같은 룰이면 항상 같은 모양
 */
export interface MapInput {
  project_id: number;
  project_name: string;
  project_type: number;
  dependencies: { project_id: number }[];
  rebuild_count: number;
}

export interface MapEdge {
  /** 의존 대상 (쓰이는 쪽) */
  from: number;
  /** 쓰는 프로젝트 */
  to: number;
  /** 의존 대상이 DYNAMIC — 이 연결로는 자동으로 다시 빌드되지 않는다 */
  dynamic: boolean;
}

export interface MapNode {
  id: number;
  name: string;
  type: number;
  /** 원 반지름 — 영향(rebuild_count)이 클수록 크다 */
  r: number;
  rebuildCount: number;
  x: number;
  y: number;
  /** 아무와도 이어지지 않음 */
  isolated: boolean;
}

export interface MapLayout {
  nodes: MapNode[];
  /** 그릴 간선 — 전이 축약을 거친 직접 연결만 */
  edges: MapEdge[];
  /** 이름표까지 포함한 전체 범위 */
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

const DYNAMIC = 2;
const SEED = 20261208;
const ITERATIONS = 420;
const REPULSION = 15000;
const SPRING = 0.04;
const SPRING_LENGTH = 130;
const GRAVITY = 0.01;
/** 세로로 더 세게 모아 가로로 넓은 화면(대략 2:1)에 맞춘다 */
const GRAVITY_Y = 2.4;
/** 의존 깊이 한 단계의 가로 거리 — 의존이 없는 쪽이 왼쪽, 맨 위에서 쓰는 쪽이 오른쪽으로 흐르게 하는 약한 끌림 */
const DEPTH_STEP = 118;
const DEPTH_PULL = 0.045;
/** 이름표: 노드 아래 두 줄 (이름 12px + 한마디 10px) */
export const LABEL_H = 28;
const LABEL_CHAR_W = 7.1;
const BOX_PAD = 12;

/** 영향(다시 빌드되는 프로젝트 수) → 반지름 4단계 */
export function nodeRadius(rebuildCount: number): number {
  if (rebuildCount >= 15) return 15;
  if (rebuildCount >= 5) return 12;
  if (rebuildCount >= 1) return 9;
  return 6;
}

/** 룰이 바뀌었는지 가르는 열쇠 — 이 값이 같으면 배치를 다시 계산하지 않는다 */
export function structureKey(items: MapInput[]): string {
  return items
    .map((p) => `${p.project_id}:${p.project_name}:${p.project_type}:${p.rebuild_count}:${p.dependencies.map((d) => d.project_id).join(",")}`)
    .join("|");
}

/** 룰에 행이 있는 프로젝트끼리의 간선 (행 없는 의존 대상 · 자기 자신 · 중복은 뺀다) */
export function buildEdges(items: MapInput[]): MapEdge[] {
  const byId = new Map(items.map((p) => [p.project_id, p]));
  const edges: MapEdge[] = [];
  for (const p of [...items].sort((a, b) => a.project_id - b.project_id)) {
    const deps = [...new Set(p.dependencies.map((d) => d.project_id))].filter((id) => id !== p.project_id && byId.has(id)).sort((a, b) => a - b);
    for (const d of deps) edges.push({ from: d, to: p.project_id, dynamic: byId.get(d)?.project_type === DYNAMIC });
  }
  return edges;
}

/**
 * 전이 축약 — 간접 의존으로 설명되는 선(a→c 인데 a→b→c 가 있음)을 뺀다.
 * 실선(자동 재빌드되는 연결)은 **실선만으로 된** 다른 길이 있을 때만 뺀다:
 * a→b 가 실선이어도 b 가 DYNAMIC 이면 b→c 로는 다시 빌드되지 않으므로, a→c 를 빼면 재빌드 연결이 그림에서 사라진다.
 */
export function reduceEdges(edges: MapEdge[]): MapEdge[] {
  const out = new Map<number, MapEdge[]>();
  for (const e of edges) out.set(e.from, [...(out.get(e.from) ?? []), e]);
  const hasOtherPath = (edge: MapEdge): boolean => {
    const seen = new Set<number>([edge.from]);
    const stack: number[] = [];
    for (const e of out.get(edge.from) ?? []) {
      if (e.to === edge.to) continue; // 자기 자신(직접 연결)은 빼고
      if (!seen.has(e.to)) {
        seen.add(e.to);
        stack.push(e.to);
      }
    }
    while (stack.length > 0) {
      const cur = stack.pop()!;
      for (const e of out.get(cur) ?? []) {
        if (!edge.dynamic && e.dynamic) continue; // 실선은 실선 길만 인정
        if (e.to === edge.to) return true;
        if (!seen.has(e.to)) {
          seen.add(e.to);
          stack.push(e.to);
        }
      }
    }
    return false;
  };
  return edges.filter((e) => !hasOtherPath(e));
}

/** 씨앗 고정 난수 (mulberry32) */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Body {
  id: number;
  x: number;
  y: number;
  /** 노드 + 이름표 상자의 반폭 · 반높이 */
  hw: number;
  hh: number;
  deg: number;
}

/** 노드(원) + 이름표를 감싸는 상자 — 겹침 검사에 쓴다. 가운데는 (x, y + LABEL_H / 2) */
export function nodeBox(n: Pick<MapNode, "x" | "y" | "r" | "name">): { x1: number; y1: number; x2: number; y2: number } {
  const hw = Math.max(n.r, (n.name.length * LABEL_CHAR_W) / 2) + BOX_PAD / 2;
  return { x1: n.x - hw, x2: n.x + hw, y1: n.y - n.r - BOX_PAD / 2, y2: n.y + n.r + LABEL_H + BOX_PAD / 2 };
}

/** 겹친 상자를 덜 겹친 축으로 반씩 밀어낸다. 겹친 쌍 수를 돌려준다 */
function separate(bodies: Body[]): number {
  let hits = 0;
  for (let i = 0; i < bodies.length; i += 1) {
    for (let j = i + 1; j < bodies.length; j += 1) {
      const a = bodies[i];
      const b = bodies[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      // 좌표를 0.1 로 반올림해도 맞닿지 않게 0.25 여유
      const ox = a.hw + b.hw + 0.25 - Math.abs(dx);
      const oy = a.hh + b.hh + 0.25 - Math.abs(dy);
      if (ox <= 0 || oy <= 0) continue;
      hits += 1;
      if (ox < oy) {
        const s = (ox / 2 + 0.3) * (dx < 0 || (dx === 0 && a.id > b.id) ? -1 : 1);
        a.x -= s;
        b.x += s;
      } else {
        const s = (oy / 2 + 0.3) * (dy < 0 || (dy === 0 && a.id > b.id) ? -1 : 1);
        a.y -= s;
        b.y += s;
      }
    }
  }
  return hits;
}

export function layoutMap(items: MapInput[]): MapLayout {
  const sorted = [...items].sort((a, b) => a.project_id - b.project_id);
  const all = buildEdges(sorted);
  const edges = reduceEdges(all);
  const rand = rng(SEED);

  const degAll = new Map<number, number>();
  for (const e of all) {
    degAll.set(e.from, (degAll.get(e.from) ?? 0) + 1);
    degAll.set(e.to, (degAll.get(e.to) ?? 0) + 1);
  }
  const maxDeg = Math.max(1, ...degAll.values());

  const radius = new Map(sorted.map((p) => [p.project_id, nodeRadius(p.rebuild_count)]));
  const body = (p: MapInput, x: number, y: number): Body => {
    const r = radius.get(p.project_id) ?? 8;
    return {
      id: p.project_id,
      x,
      y,
      hw: Math.max(r, (p.project_name.length * LABEL_CHAR_W) / 2) + BOX_PAD / 2,
      hh: r + (LABEL_H + BOX_PAD) / 2,
      deg: degAll.get(p.project_id) ?? 0,
    };
  };

  // 의존 깊이(가장 긴 길) — 아무것도 안 쓰는 프로젝트가 0
  const depth = new Map<number, number>();
  const usedBy = new Map<number, number[]>();
  for (const e of all) usedBy.set(e.to, [...(usedBy.get(e.to) ?? []), e.from]);
  const depthOf = (id: number, seen: Set<number>): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    if (seen.has(id)) return 0; // 순환은 룰에서 막지만, 있어도 멈추지 않게
    seen.add(id);
    const d = Math.max(-1, ...(usedBy.get(id) ?? []).map((f) => depthOf(f, seen))) + 1;
    seen.delete(id);
    depth.set(id, d);
    return d;
  };
  for (const p of sorted) depthOf(p.project_id, new Set());
  const maxDepth = Math.max(0, ...depth.values());

  // ── 이어진 노드: 힘으로 자리를 잡는다 ──
  const linked = sorted.filter((p) => (degAll.get(p.project_id) ?? 0) > 0);
  const bodies = linked.map((p, i) => {
    const angle = i * 2.399963 + rand() * 0.5; // 황금각으로 고르게 + 약간 흩기
    const dist = 34 * Math.sqrt(i + 1);
    const tx = ((depth.get(p.project_id) ?? 0) - maxDepth / 2) * DEPTH_STEP;
    return body(p, tx + Math.cos(angle) * dist * 0.6, Math.sin(angle) * dist);
  });
  const targetX = bodies.map((b) => ((depth.get(b.id) ?? 0) - maxDepth / 2) * DEPTH_STEP);
  const index = new Map(bodies.map((b, i) => [b.id, i]));
  const links = edges.map((e) => [index.get(e.from)!, index.get(e.to)!] as const);

  const fx = new Float64Array(bodies.length);
  const fy = new Float64Array(bodies.length);
  for (let it = 0; it < ITERATIONS; it += 1) {
    const cool = 1 - it / ITERATIONS;
    const maxStep = 34 * cool + 0.5;
    fx.fill(0);
    fy.fill(0);
    for (let i = 0; i < bodies.length; i += 1) {
      for (let j = i + 1; j < bodies.length; j += 1) {
        let dx = bodies[j].x - bodies[i].x;
        let dy = bodies[j].y - bodies[i].y;
        if (dx === 0 && dy === 0) {
          dx = 0.01 * (i + 1);
          dy = 0.01;
        }
        const d2 = Math.max(dx * dx + dy * dy, 100);
        const d = Math.sqrt(d2);
        const f = REPULSION / d2;
        fx[i] -= (dx / d) * f;
        fy[i] -= (dy / d) * f;
        fx[j] += (dx / d) * f;
        fy[j] += (dy / d) * f;
      }
    }
    for (const [a, b] of links) {
      const dx = bodies[b].x - bodies[a].x;
      const dy = bodies[b].y - bodies[a].y;
      const d = Math.max(Math.sqrt(dx * dx + dy * dy), 0.01);
      const f = SPRING * (d - SPRING_LENGTH);
      fx[a] += (dx / d) * f;
      fy[a] += (dy / d) * f;
      fx[b] -= (dx / d) * f;
      fy[b] -= (dy / d) * f;
    }
    bodies.forEach((b, i) => {
      const g = GRAVITY * (1 + (2 * b.deg) / maxDeg);
      fx[i] -= b.x * g * 0.5;
      fx[i] += (targetX[i] - b.x) * DEPTH_PULL;
      fy[i] -= b.y * g * GRAVITY_Y;
      const len = Math.sqrt(fx[i] * fx[i] + fy[i] * fy[i]);
      const step = Math.min(len * 6, maxStep);
      if (len > 0) {
        b.x += (fx[i] / len) * step;
        b.y += (fy[i] / len) * step;
      }
    });
    if (it > ITERATIONS / 2) separate(bodies);
  }
  for (let i = 0; i < 3000 && separate(bodies) > 0; i += 1);

  // ── 안 이어진 노드: 무리 바깥 둘레에 흩는다 ──
  const cx = bodies.length > 0 ? bodies.reduce((s, b) => s + b.x, 0) / bodies.length : 0;
  const cy = bodies.length > 0 ? bodies.reduce((s, b) => s + b.y, 0) / bodies.length : 0;
  const rx = Math.max(120, ...bodies.map((b) => Math.abs(b.x - cx) + b.hw));
  const ry = Math.max(90, ...bodies.map((b) => Math.abs(b.y - cy) + b.hh));
  const alone = sorted.filter((p) => (degAll.get(p.project_id) ?? 0) === 0);
  // 둘레에 고르게: 각도는 같은 간격, 거리만 조금씩 다르게
  const start = rand() * Math.PI * 2;
  const ring = alone.map((p, i) => {
    const angle = start + ((i + (rand() - 0.5) * 0.35) / Math.max(1, alone.length)) * Math.PI * 2;
    const out = rand() * 0.12;
    return body(p, cx + Math.cos(angle) * (rx * (1 + out) + 56), cy + Math.sin(angle) * (ry * (1 + out * 0.5) + 34));
  });
  const everything = [...bodies, ...ring];
  for (let i = 0; i < 3000 && separate(everything) > 0; i += 1);

  const pos = new Map(everything.map((b) => [b.id, b]));
  const nodes: MapNode[] = sorted.map((p) => {
    const b = pos.get(p.project_id)!;
    return {
      id: p.project_id,
      name: p.project_name,
      type: p.project_type,
      r: radius.get(p.project_id) ?? 8,
      rebuildCount: p.rebuild_count,
      x: Math.round((b.x - cx) * 10) / 10,
      y: Math.round((b.y - cy) * 10) / 10,
      isolated: b.deg === 0,
    };
  });
  const boxes = nodes.map(nodeBox);
  const bounds =
    nodes.length === 0
      ? { minX: 0, minY: 0, maxX: 0, maxY: 0 }
      : {
          minX: Math.min(...boxes.map((b) => b.x1)),
          minY: Math.min(...boxes.map((b) => b.y1)),
          maxX: Math.max(...boxes.map((b) => b.x2)),
          maxY: Math.max(...boxes.map((b) => b.y2)),
        };
  return { nodes, edges, bounds };
}

export interface ViewTransform {
  /** 배율 */
  k: number;
  x: number;
  y: number;
}

export const ZOOM_MIN = 0.35;
export const ZOOM_MAX = 3;
/** 맞춤할 때는 이보다 크게 키우지 않는다 (프로젝트가 몇 개뿐일 때 노드가 화면을 덮지 않게) */
const FIT_MAX = 2.4;

/** 전체가 영역 안에 들어오게 맞춘 배율 · 위치. inset 은 위에 겹쳐 놓은 도구 · 범례가 가리는 만큼 */
export function fitView(
  bounds: MapLayout["bounds"],
  width: number,
  height: number,
  inset: { top: number; right: number; bottom: number; left: number } = { top: 0, right: 0, bottom: 0, left: 0 },
): ViewTransform {
  const w = Math.max(1, bounds.maxX - bounds.minX);
  const h = Math.max(1, bounds.maxY - bounds.minY);
  const availW = Math.max(50, width - inset.left - inset.right);
  const availH = Math.max(50, height - inset.top - inset.bottom);
  const k = Math.max(ZOOM_MIN, Math.min(FIT_MAX, availW / w, availH / h));
  return {
    k,
    x: inset.left + availW / 2 - ((bounds.minX + bounds.maxX) / 2) * k,
    y: inset.top + availH / 2 - ((bounds.minY + bounds.maxY) / 2) * k,
  };
}

/** (px, py) 화면 점을 그대로 둔 채 배율을 바꾼다 — 휠 · 핀치 확대 */
export function zoomAt(v: ViewTransform, px: number, py: number, factor: number): ViewTransform {
  const k = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, v.k * factor));
  const ratio = k / v.k;
  return { k, x: px - (px - v.x) * ratio, y: py - (py - v.y) * ratio };
}
