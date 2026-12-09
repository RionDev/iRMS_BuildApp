import { describe, expect, it } from "vitest";
import type { Job } from "../types/build";
import { activeTriggerIds, activeTriggerNames, countByStatus, nodeCaption, nowStates, runStates, ownCaption, shortRef } from "./chain";

const job = (id: number, projectId: number, status: number, triggerId = 6, trigger = "base"): Job => ({
  id,
  trigger_id: triggerId,
  trigger_project_name: trigger,
  project_id: projectId,
  project_name: `p${projectId}`,
  status,
  version: null,
  pipeline_id: null,
  message: null,
  has_log: false,
  created_at: "2026-12-08 10:00:00",
  started_at: null,
  done_at: null,
});

describe("nowStates — 지금 진행 중인 연쇄", () => {
  const current = { building: job(3, 30, 2), waiting: [job(4, 40, 1), job(5, 50, 1)] };
  const active = [job(1, 10, 3), job(2, 20, 4), job(3, 30, 2), job(4, 40, 1), job(5, 50, 1)];

  it("빌드 중 · 대기(순번) · 같은 릴리스에서 이미 끝난 것", () => {
    const m = nowStates(current, active);
    expect(m.get(10)?.job.status).toBe(3);
    expect(m.get(20)?.job.status).toBe(4);
    expect(m.get(30)?.job.status).toBe(2);
    expect(m.get(40)).toMatchObject({ order: 1 });
    expect(m.get(50)).toMatchObject({ order: 2 });
    expect(m.has(99)).toBe(false);
  });

  it("끝난 job 목록이 한 박자 늦어도 빌드 중 · 대기는 current 를 따른다", () => {
    // 목록에는 아직 대기(1)로 남아 있지만 current 는 이미 빌드 중
    const m = nowStates({ building: job(4, 40, 2), waiting: [job(5, 50, 1)] }, active);
    expect(m.get(40)?.job.status).toBe(2);
    expect(m.get(40)?.order).toBeUndefined();
    expect(m.get(50)?.order).toBe(1);
  });

  it("진행 중인 것이 없으면 비어 있다", () => {
    expect(nowStates({ building: null, waiting: [] }, []).size).toBe(0);
    expect(nowStates(null, []).size).toBe(0);
  });
});

describe("runStates — 기록에서 고른 릴리스", () => {
  it("프로젝트별 결과", () => {
    const m = runStates([job(1, 10, 3), job(2, 20, 4), job(3, 30, 5), job(4, 40, 7)]);
    expect([10, 20, 30, 40].map((id) => m.get(id)?.job.status)).toEqual([3, 4, 5, 7]);
    expect(countByStatus(m)).toEqual({ 3: 1, 4: 1, 5: 1, 7: 1 });
  });
  it("아직 도는 릴리스면 대기에 순번을 붙인다", () => {
    const m = runStates([job(3, 30, 2), job(5, 50, 1), job(4, 40, 1)]);
    expect(m.get(40)?.order).toBe(1);
    expect(m.get(50)?.order).toBe(2);
    expect(m.get(30)?.order).toBeUndefined();
  });
});

describe("activeTriggerIds · activeTriggerNames", () => {
  it("빌드 중 · 대기 job 의 릴리스를 겹치지 않게", () => {
    const current = { building: job(1, 10, 2, 6, "base"), waiting: [job(2, 20, 1, 6, "base"), job(3, 30, 1, 7, "zlib")] };
    expect(activeTriggerIds(current)).toEqual([6, 7]);
    expect(activeTriggerNames(current)).toEqual(["base", "zlib"]);
    expect(activeTriggerIds(null)).toEqual([]);
  });
});

describe("nodeCaption — 노드 이름 아래 한마디", () => {
  const now = Date.UTC(2026, 11, 8, 1, 3, 30); // KST 10:03:30
  it("대기는 순번, 빌드 중은 얼마나 됐는지, 끝난 것은 결과", () => {
    expect(nodeCaption({ job: job(1, 10, 1), order: 6 }, 3, now)).toBe("대기 6");
    expect(nodeCaption({ job: job(1, 10, 1), order: 1 }, 3, now)).toBe("다음");
    expect(nodeCaption({ job: { ...job(1, 10, 2), started_at: "2026-12-08 10:00:00" } }, 3, now)).toBe("빌드 중 3분");
    expect(nodeCaption({ job: { ...job(1, 10, 2), started_at: "2026-12-08 08:01:00" } }, 3, now)).toBe("빌드 중 2시간 2분");
    expect(nodeCaption({ job: job(1, 10, 3) }, 3, now)).toBe("성공");
    expect(nodeCaption({ job: job(1, 10, 4) }, 3, now)).toBe("실패");
    expect(nodeCaption({ job: job(1, 10, 7) }, 3, now)).toBe("취소");
  });
  it("연쇄와 상관없는 노드는 영향 수, 없으면 빈 글", () => {
    expect(nodeCaption(undefined, 17, now)).toBe("다시 빌드 17");
    expect(nodeCaption(undefined, 0, now)).toBe("");
    // 연쇄를 시작시킨 프로젝트
    expect(nodeCaption(undefined, 17, now, true)).toBe("릴리스");
  });
});

describe("ownCaption — GitLab 빌드 한마디", () => {
  const now = Date.UTC(2026, 11, 8, 1, 3, 30); // KST 10:03:30
  it("브랜치 이름 + 빌드 중(얼마나 됐는지) · 빌드 대기", () => {
    expect(ownCaption({ ref: "master", status: "running", started_at: "2026-12-08 10:00:00" }, now)).toBe("master 빌드 중 3분");
    expect(ownCaption({ ref: "develop", status: "running", started_at: "2026-12-08 08:01:00" }, now)).toBe("develop 빌드 중 2시간 2분");
    expect(ownCaption({ ref: "master", status: "pending", started_at: "2026-12-08 10:00:00" }, now)).toBe("master 빌드 대기");
    expect(ownCaption({ ref: null, status: "running", started_at: null }, now)).toBe("빌드 중");
  });
  it("긴 브랜치 이름은 줄인다", () => {
    expect(shortRef("feature/very-long-branch-name")).toBe("feature/very-long…");
    expect(shortRef("master")).toBe("master");
    expect(shortRef(null)).toBe("");
  });
});
