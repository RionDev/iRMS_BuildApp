import { describe, expect, it } from "vitest";
import type { DiffItem, ProjectRef } from "../types/build";
import { changeText, diffDeps, isSelectable, itemKey, refName, toApplyItems } from "./ruleDiff";

const ref = (id: number, name: string | null, type = 1): ProjectRef => ({ project_id: id, project_name: name, project_type: type });
const base = ref(1, "base");
const zlib = ref(2, "zlib");
const sevenZip = ref(3, "7zip", 2);
const isalens = ref(4, "isalens");

const item = (o: Partial<DiffItem>): DiffItem => ({
  project_id: 10,
  project_name: "ixtepe",
  group: "firstparty-library",
  kind: "deps",
  applicable: true,
  reason: null,
  db: null,
  gitlab: null,
  ...o,
});

describe("diffDeps — 의존 목록 비교", () => {
  it("더해진 것 · 빠진 것 · 그대로인 것을 나눈다", () => {
    const d = diffDeps([base, zlib, sevenZip], [isalens, base, zlib]);
    expect(d.added).toEqual([isalens]);
    expect(d.removed).toEqual([sevenZip]);
    expect(d.kept).toEqual([base, zlib]);
  });
  it("순서만 다르면 같은 것으로 본다", () => {
    const d = diffDeps([base, zlib], [zlib, base]);
    expect(d.added).toEqual([]);
    expect(d.removed).toEqual([]);
    expect(d.kept).toEqual([zlib, base]); // GitLab 순서
  });
  it("이름이 아니라 project_id 로 맞춘다 (룰에 행 없는 대상은 이름이 null)", () => {
    const d = diffDeps([ref(9, null)], [ref(9, "newlib")]);
    expect(d.added).toEqual([]);
    expect(d.removed).toEqual([]);
  });
  it("한쪽이 없으면(추가 · 삭제 줄) 빈 목록으로 본다", () => {
    expect(diffDeps(null, [base]).added).toEqual([base]);
    expect(diffDeps([base], undefined).removed).toEqual([base]);
    expect(diffDeps(null, null)).toEqual({ kept: [], added: [], removed: [] });
  });
});

describe("refName", () => {
  it("룰에 없는 대상은 번호로", () => {
    expect(refName(ref(77, null))).toBe("#77");
    expect(refName(base)).toBe("base");
  });
});

describe("isSelectable · toApplyItems — 반영할 줄 고르기", () => {
  const add = item({ project_id: 1, kind: "add" });
  const check = item({ project_id: 2, kind: "check", applicable: false, reason: "master 에 CMakeLists.txt 가 없습니다" });
  const blocked = item({ project_id: 3, kind: "deps", applicable: false });
  const del = item({ project_id: 4, kind: "delete" });

  it("확인 필요 줄과 applicable=false 는 못 고른다", () => {
    expect(isSelectable(add)).toBe(true);
    expect(isSelectable(check)).toBe(false);
    expect(isSelectable(blocked)).toBe(false);
    expect(isSelectable(item({ kind: "check", applicable: true }))).toBe(false);
  });
  it("고른 줄만 project_id · kind 로 보낸다", () => {
    const all = [add, check, blocked, del];
    const selected = new Set(all.map(itemKey));
    expect(toApplyItems(all, selected)).toEqual([
      { project_id: 1, kind: "add" },
      { project_id: 4, kind: "delete" },
    ]);
    expect(toApplyItems(all, new Set([itemKey(del)]))).toEqual([{ project_id: 4, kind: "delete" }]);
  });
});

describe("changeText — 확인 창에 적는 바뀌는 내용", () => {
  it("추가", () => {
    expect(changeText(item({ kind: "add", gitlab: { project_type: 1, dependencies: [base, zlib] } }))).toBe(
      "새로 등록 — STATIC, 의존 base, zlib",
    );
    expect(changeText(item({ kind: "add", gitlab: { project_type: 2, dependencies: [] } }))).toBe("새로 등록 — DYNAMIC, 의존 없음");
  });
  it("유형 변경 — 의존도 다르면 같이 적는다", () => {
    expect(
      changeText(item({ kind: "type", db: { project_type: 1, dependencies: [base] }, gitlab: { project_type: 2, dependencies: [base] } })),
    ).toBe("유형 STATIC → DYNAMIC");
    expect(
      changeText(
        item({ kind: "type", db: { project_type: 1, dependencies: [base] }, gitlab: { project_type: 3, dependencies: [base, zlib] } }),
      ),
    ).toBe("유형 STATIC → EXECUTABLE, 의존 더함 zlib");
  });
  it("의존 변경", () => {
    expect(
      changeText(
        item({ kind: "deps", db: { project_type: 1, dependencies: [base, sevenZip] }, gitlab: { project_type: 1, dependencies: [base, isalens] } }),
      ),
    ).toBe("의존 더함 isalens / 뺌 7zip");
  });
  it("삭제 · 확인 필요", () => {
    expect(changeText(item({ kind: "delete", db: { project_type: 1, dependencies: [] } }))).toBe("등록 삭제 — GitLab 에 없는 프로젝트");
    expect(changeText(item({ kind: "check", applicable: false, reason: "토픽(Static Library / Dynamic Library)이 없습니다" }))).toBe(
      "토픽(Static Library / Dynamic Library)이 없습니다",
    );
  });
});
