import { describe, expect, it } from "vitest";
import { filterProjects } from "./projects";

const items = [
  { project_name: "base", project_type: 1 },
  { project_name: "7zip", project_type: 2 },
  { project_name: "ixtePE", project_type: 1 },
  { project_name: "npsvc", project_type: 3 },
];

describe("filterProjects", () => {
  it("이름은 부분 일치, 대소문자 · 앞뒤 공백 무시", () => {
    expect(filterProjects(items, " PE ", undefined).map((p) => p.project_name)).toEqual(["ixtePE"]);
    expect(filterProjects(items, "", undefined)).toHaveLength(4);
  });
  it("유형으로 거른다", () => {
    expect(filterProjects(items, "", 2).map((p) => p.project_name)).toEqual(["7zip"]);
  });
  it("이름과 유형을 같이", () => {
    expect(filterProjects(items, "s", 1).map((p) => p.project_name)).toEqual(["base"]);
  });
});
