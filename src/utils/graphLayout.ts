/**
 * 의존 그래프 층 배치 (왼쪽 → 오른쪽). 라이브러리 없이 순수 계산만 한다.
 * - 층 = 그 프로젝트의 의존 깊이(모든 간선 기준 가장 긴 경로). 의존이 없으면 0층
 * - 층 안 순서 = 이웃 층 평균 위치(barycenter)로 몇 번 쓸어 간선 교차를 줄인다
 * - 같은 입력이면 항상 같은 결과 (이름 · 번호로만 순서를 가른다)
 */
export interface GraphInput {
  project_id: number;
  project_name: string;
  project_type: number;
  dependencies: { project_id: number }[];
}

export interface LayoutOptions {
  nodeW: number;
  nodeH: number;
  /** 층 사이 가로 간격 */
  gapX: number;
  /** 층 안 세로 간격 */
  gapY: number;
  pad: number;
}

export const DEFAULT_LAYOUT: LayoutOptions = { nodeW: 92, nodeH: 26, gapX: 40, gapY: 8, pad: 8 };

export interface GraphNode {
  id: number;
  name: string;
  type: number;
  layer: number;
  /** 층 안 위에서부터 순서 (0-base) */
  order: number;
  x: number;
  y: number;
}

export interface GraphEdge {
  /** 의존 대상 (쓰이는 쪽) */
  from: number;
  /** 쓰는 프로젝트 */
  to: number;
  /** 의존 대상이 DYNAMIC — 이 연결로는 자동으로 다시 빌드되지 않는다 */
  dynamic: boolean;
}

export interface GraphLayout {
  nodes: GraphNode[];
  edges: GraphEdge[];
  width: number;
  height: number;
  layerCount: number;
}

const DYNAMIC = 2;
const SWEEPS = 4;

/** 룰이 바뀌었는지 가르는 열쇠 — 이 값이 같으면 배치를 다시 계산하지 않는다 */
export function structureKey(items: GraphInput[]): string {
  return items
    .map((p) => `${p.project_id}:${p.project_name}:${p.project_type}:${p.dependencies.map((d) => d.project_id).join(",")}`)
    .join("|");
}

export function layoutGraph(items: GraphInput[], options: Partial<LayoutOptions> = {}): GraphLayout {
  const o = { ...DEFAULT_LAYOUT, ...options };
  const byId = new Map(items.map((p) => [p.project_id, p]));

  // 간선: 룰에 행이 있는 프로젝트끼리만 (행 없는 의존 대상 · 자기 자신 · 중복은 뺀다)
  const deps = new Map<number, number[]>();
  const users = new Map<number, number[]>();
  const edges: GraphEdge[] = [];
  for (const p of items) {
    const list = [...new Set(p.dependencies.map((d) => d.project_id))].filter((id) => id !== p.project_id && byId.has(id));
    deps.set(p.project_id, list);
    for (const d of list) {
      users.set(d, [...(users.get(d) ?? []), p.project_id]);
      edges.push({ from: d, to: p.project_id, dynamic: byId.get(d)?.project_type === DYNAMIC });
    }
  }

  // 층: 가장 긴 경로. 순환은 없어야 하지만 있어도 멈추지 않게 돌아오는 간선은 무시한다
  const layerOf = new Map<number, number>();
  const visiting = new Set<number>();
  const depth = (id: number): number => {
    const known = layerOf.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return -1;
    visiting.add(id);
    let d = 0;
    for (const dep of deps.get(id) ?? []) d = Math.max(d, depth(dep) + 1);
    visiting.delete(id);
    layerOf.set(id, d);
    return d;
  };
  for (const p of items) depth(p.project_id);

  const layerCount = items.length === 0 ? 0 : Math.max(...layerOf.values()) + 1;
  const name = (id: number) => byId.get(id)?.project_name ?? "";
  const byName = (a: number, b: number) => name(a).localeCompare(name(b), "en") || a - b;
  const isolated = (id: number) => (deps.get(id)?.length ?? 0) === 0 && (users.get(id)?.length ?? 0) === 0;

  // 처음 순서: 이름순, 아무와도 이어지지 않은 것은 층 맨 아래
  const layers: number[][] = Array.from({ length: layerCount }, () => []);
  for (const p of items) layers[layerOf.get(p.project_id) ?? 0].push(p.project_id);
  for (const l of layers) l.sort((a, b) => Number(isolated(a)) - Number(isolated(b)) || byName(a, b));

  // 층마다 크기가 달라 0~1 로 맞춘 위치로 평균을 낸다
  const pos = new Map<number, number>();
  const place = (l: number[]) => l.forEach((id, i) => pos.set(id, (i + 0.5) / l.length));
  layers.forEach(place);
  const sweep = (l: number[], neighbors: Map<number, number[]>) => {
    const key = new Map<number, number>();
    for (const id of l) {
      const ns = neighbors.get(id) ?? [];
      if (isolated(id)) key.set(id, 2);
      else if (ns.length === 0) key.set(id, pos.get(id) ?? 0);
      else key.set(id, ns.reduce((s, n) => s + (pos.get(n) ?? 0), 0) / ns.length);
    }
    const before = new Map(l.map((id, i) => [id, i]));
    l.sort((a, b) => (key.get(a) ?? 0) - (key.get(b) ?? 0) || (before.get(a) ?? 0) - (before.get(b) ?? 0));
    place(l);
  };
  for (let i = 0; i < SWEEPS; i += 1) {
    for (let li = 1; li < layerCount; li += 1) sweep(layers[li], deps);
    for (let li = layerCount - 2; li >= 0; li -= 1) sweep(layers[li], users);
  }

  // 좌표: 층은 왼쪽부터, 층 안은 가장 긴 층에 맞춰 세로 가운데
  const tallest = Math.max(0, ...layers.map((l) => l.length));
  const colH = (n: number) => (n === 0 ? 0 : n * o.nodeH + (n - 1) * o.gapY);
  const nodes: GraphNode[] = [];
  layers.forEach((l, li) => {
    const top = o.pad + (colH(tallest) - colH(l.length)) / 2;
    l.forEach((id, i) => {
      const p = byId.get(id)!;
      nodes.push({
        id,
        name: p.project_name,
        type: p.project_type,
        layer: li,
        order: i,
        x: o.pad + li * (o.nodeW + o.gapX),
        y: Math.round(top + i * (o.nodeH + o.gapY)),
      });
    });
  });

  return {
    nodes,
    edges,
    width: layerCount === 0 ? 0 : o.pad * 2 + layerCount * o.nodeW + (layerCount - 1) * o.gapX,
    height: layerCount === 0 ? 0 : o.pad * 2 + colH(tallest),
    layerCount,
  };
}

/** 간선 곡선 (의존 대상 오른쪽 → 쓰는 프로젝트 왼쪽) */
export function edgePath(from: Pick<GraphNode, "x" | "y">, to: Pick<GraphNode, "x" | "y">, o: Pick<LayoutOptions, "nodeW" | "nodeH">): string {
  const x1 = from.x + o.nodeW;
  const y1 = from.y + o.nodeH / 2;
  const x2 = to.x;
  const y2 = to.y + o.nodeH / 2;
  const bend = Math.max(10, (x2 - x1) / 2);
  return `M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`;
}

/** 영역 폭에 맞춘 층 간격 — 좁으면 최소 간격으로 두고 영역 안에서 스크롤 */
export function fitGapX(containerW: number, layerCount: number, o: Pick<LayoutOptions, "nodeW" | "pad">, min = 14, max = 96): number {
  if (layerCount <= 1 || containerW <= 0) return min;
  const free = containerW - o.pad * 2 - layerCount * o.nodeW;
  return Math.max(min, Math.min(max, Math.floor(free / (layerCount - 1))));
}
