import { describe, expect, it } from "vitest";
import { DEFAULT_LAYOUT, edgePath, fitGapX, layoutGraph, structureKey, type GraphInput } from "./graphLayout";

const p = (id: number, name: string, deps: number[] = [], type = 1): GraphInput => ({
  project_id: id,
  project_name: name,
  project_type: type,
  dependencies: deps.map((d) => ({ project_id: d })),
});

// base → isalens → execlens → avkit → ixtepe, 7zip(DYNAMIC) → ixtepe, yara 는 혼자
const RULES = [
  p(5, "ixtepe", [4, 3, 2, 1, 6], 2),
  p(4, "avkit", [3, 2, 1]),
  p(3, "execlens", [2, 1]),
  p(2, "isalens", [1]),
  p(1, "base"),
  p(6, "7zip", [], 2),
  p(7, "yara"),
  p(8, "zlib"),
  p(9, "comprix", [1, 8]),
  p(10, "oldlib", [999]), // 룰에 없는 의존 대상
];

describe("layoutGraph — 층", () => {
  const g = layoutGraph(RULES);
  const node = (id: number) => g.nodes.find((n) => n.id === id)!;

  it("모든 프로젝트에 좌표가 있다", () => {
    expect(g.nodes).toHaveLength(RULES.length);
    for (const n of g.nodes) {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
      expect(n.x + DEFAULT_LAYOUT.nodeW).toBeLessThanOrEqual(g.width);
      expect(n.y + DEFAULT_LAYOUT.nodeH).toBeLessThanOrEqual(g.height);
    }
  });

  it("쓰는 프로젝트의 층은 의존 대상보다 항상 크다 (간선은 모두 왼쪽 → 오른쪽)", () => {
    expect(g.edges.length).toBeGreaterThan(0);
    for (const e of g.edges) {
      expect(node(e.to).layer).toBeGreaterThan(node(e.from).layer);
      expect(node(e.to).x).toBeGreaterThan(node(e.from).x);
    }
  });

  it("층은 가장 긴 경로 — 건너뛰는 간선이 있어도 깊이대로", () => {
    expect([1, 2, 3, 4, 5].map((id) => node(id).layer)).toEqual([0, 1, 2, 3, 4]);
    expect(node(9).layer).toBe(1);
    expect(g.layerCount).toBe(5);
  });

  it("의존이 없고 아무도 안 쓰는 프로젝트도 첫 층에, 이어진 것들 아래에 둔다", () => {
    expect(node(7).layer).toBe(0);
    const first = g.nodes.filter((n) => n.layer === 0);
    expect(node(7).order).toBe(first.length - 1);
  });

  it("룰에 없는 의존 대상은 간선으로 그리지 않는다", () => {
    expect(node(10).layer).toBe(0);
    expect(g.edges.some((e) => e.from === 999 || e.to === 999)).toBe(false);
  });

  it("의존 대상이 DYNAMIC 인 간선을 표시한다", () => {
    expect(g.edges.find((e) => e.from === 6 && e.to === 5)?.dynamic).toBe(true);
    expect(g.edges.find((e) => e.from === 1 && e.to === 2)?.dynamic).toBe(false);
    // 쓰는 쪽이 DYNAMIC 인 것은 상관없다
    expect(g.edges.find((e) => e.from === 4 && e.to === 5)?.dynamic).toBe(false);
  });

  it("한 층 안에서 겹치지 않는다", () => {
    const seen = new Set<string>();
    for (const n of g.nodes) {
      const k = `${n.x}:${n.y}`;
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
  });
});

describe("layoutGraph — 결정적", () => {
  it("같은 룰이면 받은 순서가 달라도 같은 배치", () => {
    const a = layoutGraph(RULES);
    const b = layoutGraph([...RULES].reverse());
    const flat = (g: typeof a) => [...g.nodes].sort((x, y) => x.id - y.id).map((n) => [n.id, n.layer, n.order, n.x, n.y]);
    expect(flat(b)).toEqual(flat(a));
    expect(flat(layoutGraph(RULES))).toEqual(flat(a));
  });

  it("순환이 있어도 멈추지 않는다", () => {
    const g = layoutGraph([p(1, "a", [2]), p(2, "b", [1])]);
    expect(g.nodes).toHaveLength(2);
  });

  it("빈 룰", () => {
    expect(layoutGraph([])).toMatchObject({ nodes: [], edges: [], width: 0, height: 0 });
  });
});

describe("structureKey — 배치를 다시 계산할지", () => {
  it("룰이 같으면 같고, 의존 · 유형이 바뀌면 달라진다", () => {
    expect(structureKey(RULES)).toBe(structureKey(RULES.map((r) => ({ ...r }))));
    expect(structureKey([p(1, "a")])).not.toBe(structureKey([p(1, "a", [2])]));
    expect(structureKey([p(1, "a")])).not.toBe(structureKey([p(1, "a", [], 2)]));
  });
});

describe("fitGapX · edgePath", () => {
  it("영역 폭에 맞추되 최소 · 최대 간격을 지킨다", () => {
    const o = { nodeW: 100, pad: 10 };
    expect(fitGapX(780, 7, o)).toBe(14); // 모자라면 최소 (영역 안에서 스크롤)
    expect(fitGapX(1020, 7, o)).toBe(50);
    expect(fitGapX(3000, 7, o)).toBe(96);
    expect(fitGapX(0, 7, o)).toBe(14);
  });
  it("의존 대상 오른쪽에서 쓰는 프로젝트 왼쪽으로", () => {
    expect(edgePath({ x: 0, y: 0 }, { x: 200, y: 40 }, { nodeW: 100, nodeH: 20 })).toBe("M100,10 C150,10 150,50 200,50");
  });
});
