import { describe, expect, it } from "vitest";
import { buildEdges, fitView, layoutMap, nodeBox, nodeRadius, reduceEdges, structureKey, zoomAt, ZOOM_MAX, ZOOM_MIN, type MapInput } from "./forceLayout";

const p = (id: number, name: string, deps: number[] = [], type = 1, rebuild = 0): MapInput => ({
  project_id: id,
  project_name: name,
  project_type: type,
  dependencies: deps.map((d) => ({ project_id: d })),
  rebuild_count: rebuild,
});

// 운영 룰과 비슷한 크기: 의존 목록에 간접 의존까지 다 적혀 있다
function rules(): MapInput[] {
  const items: MapInput[] = [p(1, "base", [], 1, 32), p(2, "zlib", [], 1, 15), p(3, "bzip2", [], 1, 14), p(4, "7zip", [], 2)];
  items.push(p(5, "isalens", [1], 1, 18), p(6, "execlens", [5, 1], 1, 17), p(7, "comprix", [1, 2, 3], 1, 13), p(8, "avkit", [6, 5, 1], 1, 8));
  for (let i = 0; i < 24; i += 1) {
    const deps = [1, 5, 6, ...(i % 2 ? [8] : [7, 2, 3]), ...(i % 5 === 0 ? [4] : [])];
    items.push(p(20 + i, `ixtemod${i}`, deps, i % 3 === 0 ? 3 : 2));
  }
  for (let i = 0; i < 9; i += 1) items.push(p(80 + i, `alone${i}`));
  items.push(p(99, "oldlib", [12345])); // 룰에 없는 의존 대상만 → 아무와도 안 이어짐
  return items;
}

describe("layoutMap — 힘 기반 배치", () => {
  const g = layoutMap(rules());

  it("모든 프로젝트에 유한한 좌표가 있다", () => {
    expect(g.nodes).toHaveLength(rules().length);
    for (const n of g.nodes) {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
    }
    expect(g.bounds.maxX).toBeGreaterThan(g.bounds.minX);
    expect(g.bounds.maxY).toBeGreaterThan(g.bounds.minY);
  });

  it("노드(원 + 이름표)끼리 겹치지 않는다", () => {
    const boxes = g.nodes.map((n) => ({ n, b: nodeBox(n) }));
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i].b;
        const b = boxes[j].b;
        const overlap = a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
        expect(overlap, `${boxes[i].n.name} · ${boxes[j].n.name}`).toBe(false);
      }
    }
  });

  it("결정적 — 같은 룰이면 받은 순서가 달라도 같은 모양", () => {
    const flat = (m: typeof g) => m.nodes.map((n) => [n.id, n.x, n.y]);
    expect(flat(layoutMap(rules()))).toEqual(flat(g));
    expect(flat(layoutMap(rules().reverse()))).toEqual(flat(g));
  });

  it("아무와도 안 이어진 노드는 바깥쪽 둘레에", () => {
    const dist = (n: { x: number; y: number }) => Math.hypot(n.x / 1.6, n.y);
    const linked = g.nodes.filter((n) => !n.isolated);
    const alone = g.nodes.filter((n) => n.isolated);
    expect(alone.map((n) => n.name)).toContain("oldlib");
    expect(alone).toHaveLength(10);
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    expect(Math.min(...alone.map(dist))).toBeGreaterThan(median(linked.map(dist)));
  });

  it("의존 흐름: 아무것도 안 쓰는 프로젝트가 왼쪽, 맨 위에서 쓰는 프로젝트가 오른쪽 (줄은 세우지 않는다)", () => {
    const x = (name: string) => g.nodes.find((n) => n.name === name)!.x;
    const tops = g.nodes.filter((n) => n.name.startsWith("ixtemod"));
    const avgTop = tops.reduce((s, n) => s + n.x, 0) / tops.length;
    expect(x("base")).toBeLessThan(x("isalens"));
    expect(x("isalens")).toBeLessThan(x("execlens"));
    expect(x("execlens")).toBeLessThan(avgTop);
    // 같은 깊이라고 같은 x 에 서지 않는다
    expect(new Set(tops.map((n) => Math.round(n.x / 4))).size).toBeGreaterThan(tops.length * 0.6);
  });

  it("줄 서 있지 않다 — 같은 x · 같은 y 에 몰리지 않는다", () => {
    const linked = g.nodes.filter((n) => !n.isolated);
    const xs = new Set(linked.map((n) => Math.round(n.x / 4)));
    const ys = new Set(linked.map((n) => Math.round(n.y / 4)));
    expect(xs.size).toBeGreaterThan(linked.length * 0.6);
    expect(ys.size).toBeGreaterThan(linked.length * 0.6);
  });

  it("빈 룰 · 하나뿐인 룰", () => {
    expect(layoutMap([])).toMatchObject({ nodes: [], edges: [] });
    expect(layoutMap([p(1, "a")]).nodes).toHaveLength(1);
  });
});

describe("nodeRadius — 크기 = 영향", () => {
  it("다시 빌드되는 수가 클수록 크다 (4단계)", () => {
    const sizes = [0, 1, 4, 5, 14, 15, 32].map(nodeRadius);
    expect(new Set(sizes).size).toBe(4);
    expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
  });
});

describe("buildEdges · reduceEdges — 직접 연결만 그리기", () => {
  const key = (es: { from: number; to: number }[]) => es.map((e) => `${e.from}>${e.to}`).sort();

  it("간접 의존으로 설명되는 선은 그리지 않는다 (a→c 인데 a→b→c 가 있음)", () => {
    const all = buildEdges([p(1, "a"), p(2, "b", [1]), p(3, "c", [2, 1]), p(4, "d", [3, 2, 1])]);
    expect(key(all)).toEqual(["1>2", "1>3", "1>4", "2>3", "2>4", "3>4"]);
    expect(key(reduceEdges(all))).toEqual(["1>2", "2>3", "3>4"]);
  });

  it("다른 길이 없으면 그대로 둔다", () => {
    const all = buildEdges([p(1, "a"), p(2, "b"), p(3, "c", [1, 2])]);
    expect(key(reduceEdges(all))).toEqual(["1>3", "2>3"]);
  });

  it("DYNAMIC 을 거치는 길로는 실선(재빌드 연결)을 지우지 않는다", () => {
    // a → b(DYNAMIC) → c, a → c : b 가 바뀌어도 c 는 자동으로 안 나가므로 a→c 실선이 남아야 한다
    const all = buildEdges([p(1, "a"), p(2, "b", [1], 2), p(3, "c", [2, 1])]);
    const reduced = reduceEdges(all);
    expect(key(reduced)).toEqual(["1>2", "1>3", "2>3"]);
    expect(reduced.find((e) => e.from === 2 && e.to === 3)?.dynamic).toBe(true);
    expect(reduced.find((e) => e.from === 1 && e.to === 3)?.dynamic).toBe(false);
  });

  it("점선(DYNAMIC 대상)은 어떤 길이든 다른 길이 있으면 뺀다", () => {
    // d(DYNAMIC) → b → c, d → c
    const all = buildEdges([p(1, "d", [], 2), p(2, "b", [1]), p(3, "c", [2, 1])]);
    expect(key(reduceEdges(all))).toEqual(["1>2", "2>3"]);
  });

  it("룰에 없는 의존 대상 · 자기 자신 · 중복은 간선이 아니다", () => {
    expect(key(buildEdges([p(1, "a", [1, 999]), p(2, "b", [1, 1])]))).toEqual(["1>2"]);
  });
});

describe("structureKey", () => {
  it("룰이 같으면 같고, 의존 · 유형 · 영향 수가 바뀌면 달라진다", () => {
    expect(structureKey(rules())).toBe(structureKey(rules()));
    expect(structureKey([p(1, "a")])).not.toBe(structureKey([p(1, "a", [2])]));
    expect(structureKey([p(1, "a")])).not.toBe(structureKey([p(1, "a", [], 2)]));
    expect(structureKey([p(1, "a")])).not.toBe(structureKey([p(1, "a", [], 1, 3)]));
  });
});

describe("fitView · zoomAt — 맞춤 · 확대", () => {
  const bounds = { minX: -400, minY: -200, maxX: 400, maxY: 200 };
  it("전체가 영역 안에 들어오고 가운데 온다", () => {
    const v = fitView(bounds, 1000, 600);
    expect(v.k).toBeCloseTo(1.25);
    expect(v.x).toBeCloseTo(500);
    expect(v.y).toBeCloseTo(300);
  });
  it("겹쳐 놓은 도구가 가리는 만큼 비켜서 맞춘다", () => {
    const v = fitView(bounds, 1000, 600, { top: 60, right: 0, bottom: 140, left: 0 });
    expect(v.k).toBeCloseTo(1);
    expect(v.y).toBeCloseTo(260);
  });
  it("확대 한계를 넘지 않고, 가리킨 점은 제자리", () => {
    let v = { k: 1, x: 0, y: 0 };
    v = zoomAt(v, 200, 100, 2);
    expect(v).toEqual({ k: 2, x: -200, y: -100 });
    for (let i = 0; i < 20; i += 1) v = zoomAt(v, 200, 100, 2);
    expect(v.k).toBe(ZOOM_MAX);
    for (let i = 0; i < 40; i += 1) v = zoomAt(v, 200, 100, 0.5);
    expect(v.k).toBe(ZOOM_MIN);
  });
});
