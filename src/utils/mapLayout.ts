/**
 * 관계 맵 배치 — 단계 배치. 라이브러리 없이 순수 계산만 한다.
 * - 의존 깊이(가장 긴 길)대로 칸을 세운다: 아무것도 안 쓰는 프로젝트("바탕")가 맨 왼쪽, 그것을 쓰는 프로젝트가 1단계, 2단계 … 오른쪽으로
 * - 칸 안 순서는 이웃 칸에 이어진 노드들의 평균 높이로 몇 번 다시 줄 세운다(선 교차 줄이기). 칸마다 위아래 전체 높이에 고르게 흩는다
 * - 아무와도 안 이어진 프로젝트는 맨 아래 "의존 없음" 줄에 이름 순으로
 * - 난수 없이 이름 · id 순으로만 정한다 → 같은 룰이면 항상 같은 모양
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
  /** 칸 머리 ("바탕" · "1단계" …) — 칸 가운데 x */
  columns: { x: number; label: string }[];
  /** "의존 없음" 줄 — 없으면 null. y 는 줄 위 구분선 높이 */
  isolatedRow: { y: number } | null;
  /** 이름표 · 칸 머리까지 포함한 전체 범위 */
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

const DYNAMIC = 2;
/** 칸 사이 가로 거리(가장 짧을 때) — 이름이 길면 넓힌다 */
const COLUMN_GAP = 150;
/** 칸 안 노드 사이 세로 거리(가장 촘촘한 칸 기준) */
const ROW_GAP = 72;
/** 칸 안 순서를 다시 줄 세우는 횟수 */
const SWEEPS = 8;
/** 칸 머리 글자가 놓이는 높이 (맨 위 노드 위) */
const HEADER_GAP = 34;
/** 맨 아래 "의존 없음" 줄: 마지막 칸 아래 여백 · 노드 사이 여백 */
const ISOLATED_GAP = 64;
const ISOLATED_PAD = 28;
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

/** 노드(원) + 아래 이름표를 감싸는 상자 — 겹침 검사 · 범위에 쓴다 */
export function nodeBox(n: Pick<MapNode, "x" | "y" | "r" | "name">): { x1: number; y1: number; x2: number; y2: number } {
  const hw = Math.max(n.r, (n.name.length * LABEL_CHAR_W) / 2) + BOX_PAD / 2;
  return { x1: n.x - hw, x2: n.x + hw, y1: n.y - n.r - BOX_PAD / 2, y2: n.y + n.r + LABEL_H + BOX_PAD / 2 };
}

/** 의존 깊이 — 아무것도 안 쓰는 프로젝트가 0, 그것을 쓰면 1 … (가장 긴 길). 순환이 있어도 멈추지 않는다 */
export function depthOf(items: MapInput[], edges: MapEdge[]): Map<number, number> {
  const usedBy = new Map<number, number[]>();
  for (const e of edges) usedBy.set(e.to, [...(usedBy.get(e.to) ?? []), e.from]);
  const depth = new Map<number, number>();
  const visit = (id: number, seen: Set<number>): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    if (seen.has(id)) return 0; // 순환은 룰에서 막지만, 있어도 멈추지 않게
    seen.add(id);
    const d = Math.max(-1, ...(usedBy.get(id) ?? []).map((f) => visit(f, seen))) + 1;
    seen.delete(id);
    depth.set(id, d);
    return d;
  };
  for (const p of items) visit(p.project_id, new Set());
  return depth;
}

/** 이름표 글자 폭 어림 (12px 굵은 글씨) */
const labelWidth = (name: string) => name.length * LABEL_CHAR_W;

export function layoutMap(items: MapInput[]): MapLayout {
  const sorted = [...items].sort((a, b) => a.project_id - b.project_id);
  const all = buildEdges(sorted);
  const edges = reduceEdges(all);
  const radius = new Map(sorted.map((p) => [p.project_id, nodeRadius(p.rebuild_count)]));
  const linkedIds = new Set(all.flatMap((e) => [e.from, e.to]));
  const linked = sorted.filter((p) => linkedIds.has(p.project_id));
  const alone = sorted.filter((p) => !linkedIds.has(p.project_id)).sort((a, b) => a.project_name.localeCompare(b.project_name) || a.project_id - b.project_id);
  const depth = depthOf(linked, all);

  // ── 칸: 깊이별로. 처음 순서는 이름 순 ──
  const columns: MapInput[][] = [];
  for (const p of [...linked].sort((a, b) => a.project_name.localeCompare(b.project_name) || a.project_id - b.project_id)) {
    const d = depth.get(p.project_id) ?? 0;
    (columns[d] = columns[d] ?? []).push(p);
  }
  for (let i = 0; i < columns.length; i += 1) columns[i] = columns[i] ?? [];

  // 칸 안 순서: 이웃 칸에 이어진 노드들의 평균 자리로 다시 줄 세운다 (앞으로 · 뒤로 번갈아)
  const neighbors = new Map<number, number[]>();
  for (const e of edges) {
    neighbors.set(e.from, [...(neighbors.get(e.from) ?? []), e.to]);
    neighbors.set(e.to, [...(neighbors.get(e.to) ?? []), e.from]);
  }
  const rank = new Map<number, number>();
  const setRanks = () => columns.forEach((col) => col.forEach((p, i) => rank.set(p.project_id, col.length === 1 ? 0.5 : i / (col.length - 1))));
  setRanks();
  for (let sweep = 0; sweep < SWEEPS; sweep += 1) {
    const order = sweep % 2 === 0 ? columns.map((_, i) => i) : columns.map((_, i) => columns.length - 1 - i);
    for (const ci of order) {
      const col = columns[ci];
      const key = new Map(
        col.map((p) => {
          const near = (neighbors.get(p.project_id) ?? []).map((n) => rank.get(n)).filter((v): v is number => v !== undefined);
          return [p.project_id, near.length > 0 ? near.reduce((a, b) => a + b, 0) / near.length : (rank.get(p.project_id) ?? 0.5)];
        }),
      );
      col.sort((a, b) => key.get(a.project_id)! - key.get(b.project_id)! || a.project_name.localeCompare(b.project_name) || a.project_id - b.project_id);
      col.forEach((p, i) => rank.set(p.project_id, col.length === 1 ? 0.5 : i / (col.length - 1)));
    }
  }

  // ── 자리: 칸 사이는 이름 폭만큼 넉넉히, 칸 안은 가장 촘촘한 칸 기준 높이에 고르게 ──
  const widest = Math.max(0, ...linked.map((p) => labelWidth(p.project_name)));
  const dx = Math.max(COLUMN_GAP, widest + 48);
  const height = Math.max(0, ...columns.map((col) => (col.length - 1) * ROW_GAP));
  const pos = new Map<number, { x: number; y: number }>();
  columns.forEach((col, ci) =>
    col.forEach((p, i) => pos.set(p.project_id, { x: ci * dx, y: col.length === 1 ? height / 2 : (i / (col.length - 1)) * height })),
  );

  // ── 의존 없음 줄: 맨 아래, 이름 순으로 왼쪽부터. 폭을 넘으면 다음 줄 ──
  const rowWidth = Math.max(600, (columns.length - 1) * dx);
  const isoTop = linked.length > 0 ? height + ISOLATED_GAP : 0;
  let cx = 0;
  let line = 0;
  for (const p of alone) {
    const w = (radius.get(p.project_id) ?? 6) * 2 + 6 + labelWidth(p.project_name);
    if (cx > 0 && cx + w > rowWidth) {
      cx = 0;
      line += 1;
    }
    pos.set(p.project_id, { x: cx + (radius.get(p.project_id) ?? 6), y: isoTop + 30 + line * 36 });
    cx += w + ISOLATED_PAD;
  }

  const nodes: MapNode[] = sorted.map((p) => {
    const at = pos.get(p.project_id)!;
    return {
      id: p.project_id,
      name: p.project_name,
      type: p.project_type,
      r: radius.get(p.project_id) ?? 8,
      rebuildCount: p.rebuild_count,
      x: Math.round(at.x * 10) / 10,
      y: Math.round(at.y * 10) / 10,
      isolated: !linkedIds.has(p.project_id),
    };
  });
  const heads = linked.length > 0 ? columns.map((_, ci) => ({ x: ci * dx, label: ci === 0 ? "바탕" : `${ci}단계` })) : [];
  const boxes = nodes.map((n) => (n.isolated && linked.length > 0 ? isolatedBox(n) : nodeBox(n)));
  const bounds =
    nodes.length === 0
      ? { minX: 0, minY: 0, maxX: 0, maxY: 0 }
      : {
          minX: Math.min(...boxes.map((b) => b.x1)),
          minY: Math.min(...boxes.map((b) => b.y1), heads.length > 0 ? -HEADER_GAP - 10 : Infinity),
          maxX: Math.max(...boxes.map((b) => b.x2)),
          maxY: Math.max(...boxes.map((b) => b.y2)),
        };
  return { nodes, edges, columns: heads.map((h) => ({ ...h })), isolatedRow: alone.length > 0 && linked.length > 0 ? { y: isoTop } : null, bounds };
}

/** 칸 머리 글자의 y — 맨 위 노드 위 */
export const COLUMN_LABEL_Y = -HEADER_GAP;

/** 의존 없음 줄의 노드는 이름표를 오른쪽에 붙인다 — 그 상자 */
export function isolatedBox(n: Pick<MapNode, "x" | "y" | "r" | "name">): { x1: number; y1: number; x2: number; y2: number } {
  return { x1: n.x - n.r - 2, x2: n.x + n.r + 6 + labelWidth(n.name), y1: n.y - n.r - 2, y2: n.y + n.r + 2 };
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
