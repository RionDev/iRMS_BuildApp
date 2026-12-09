import { describe, expect, it } from "vitest";
import { CONTROL_MODE, DIFF_KIND, JOB_STATUS, PROJECT_TYPE } from "../constants";
import type { Job, RunCounts } from "../types/build";
import { canExpand, countSegments, countsShort, countsText, isActive, pollMs, runSpan, runState } from "./runs";

const counts = (o: Partial<RunCounts> = {}): RunCounts => ({
  waiting: 0,
  building: 0,
  success: 0,
  failed: 0,
  skipped: 0,
  dropped: 0,
  cancelled: 0,
  ...o,
});
const run = (o: { result?: number; job_count?: number; counts?: Partial<RunCounts> } = {}) => ({
  result: o.result ?? 1,
  job_count: o.job_count ?? 3,
  counts: counts(o.counts),
});
const job = { id: 1 } as Job;

describe("상태 라벨 (DB COMMENT 와 같은 뜻)", () => {
  it("연쇄 빌드 상태 1 · 2 · 3", () => {
    expect([1, 2, 3].map((m) => CONTROL_MODE[m].label)).toEqual(["동작 중", "일시중지", "정지"]);
  });
  it("job 상태 1 ~ 7", () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((s) => JOB_STATUS[s].label)).toEqual([
      "대기",
      "빌드 중",
      "성공",
      "실패",
      "건너뜀",
      "빠짐",
      "취소",
    ]);
  });
  it("프로젝트 유형 1 · 2 · 3", () => {
    expect([1, 2, 3].map((t) => PROJECT_TYPE[t].label)).toEqual(["STATIC", "DYNAMIC", "EXECUTABLE"]);
  });
  it("룰 차이 종류", () => {
    expect((["add", "type", "deps", "delete", "check"] as const).map((k) => DIFF_KIND[k].label)).toEqual([
      "추가",
      "유형 변경",
      "의존 변경",
      "삭제",
      "확인 필요",
    ]);
  });
});

describe("isActive · pollMs — 자동 새로 고침 주기", () => {
  it("빌드 중이거나 대기열이 있으면 10초", () => {
    expect(isActive({ building: job, waiting: [] })).toBe(true);
    expect(isActive({ building: null, waiting: [job] })).toBe(true);
    expect(pollMs({ building: job, waiting: [] })).toBe(10_000);
  });
  it("아무것도 없거나 아직 못 읽었으면 30초", () => {
    expect(isActive({ building: null, waiting: [] })).toBe(false);
    expect(pollMs({ building: null, waiting: [] })).toBe(30_000);
    expect(pollMs(null)).toBe(30_000);
  });
  it("연쇄 빌드가 없어도 GitLab 빌드가 돌고 있으면 10초", () => {
    expect(pollMs({ building: null, waiting: [] }, true)).toBe(10_000);
    expect(pollMs(null, true)).toBe(10_000);
  });
});

describe("runState — 기록 한 줄 요약", () => {
  it("정지 중에 들어온 릴리스", () => {
    expect(runState(run({ result: 2, job_count: 0 })).label).toBe("정지 중이라 건너뜀");
    expect(canExpand(run({ result: 2, job_count: 0 }))).toBe(false);
  });
  it("상위 프로젝트가 없는 릴리스", () => {
    expect(runState(run({ job_count: 0 })).label).toBe("다시 빌드할 것 없음");
    expect(canExpand(run({ job_count: 0 }))).toBe(false);
  });
  it("대기 · 빌드 중이 남아 있으면 진행 중 (실패가 섞여 있어도)", () => {
    expect(runState(run({ counts: { success: 1, failed: 1, waiting: 1 } })).label).toBe("진행 중");
    expect(runState(run({ counts: { building: 1 } })).label).toBe("진행 중");
  });
  it("다 끝났고 실패가 있으면 실패", () => {
    expect(runState(run({ counts: { success: 1, failed: 1, skipped: 1 } }))).toEqual({ label: "실패", tone: "danger" });
  });
  it("다 끝났고 실패가 없으면 성공", () => {
    expect(runState(run({ counts: { success: 2, dropped: 1 } }))).toEqual({ label: "성공", tone: "success" });
  });
  it("전부 취소 · 빠짐이면 끝남", () => {
    expect(runState(run({ counts: { cancelled: 3 } })).label).toBe("끝남");
    expect(canExpand(run({ counts: { cancelled: 3 } }))).toBe(true);
  });
});

describe("countsText", () => {
  it("0 이 아닌 것만 정해진 순서로", () => {
    expect(countsText(counts({ skipped: 2, failed: 1, success: 3 }))).toBe("성공 3 · 실패 1 · 건너뜀 2");
    expect(countsText(counts({ waiting: 4, building: 1 }))).toBe("빌드 중 1 · 대기 4");
  });
  it("모두 0 이면 -", () => {
    expect(countsText(counts())).toBe("-");
  });
});

describe("기록 목록 한 줄 — countSegments · countsShort · runSpan", () => {
  it("결과 막대 조각은 0 이 아닌 상태만", () => {
    expect(countSegments(counts({ success: 17, failed: 1 }))).toEqual([
      { status: 3, count: 17 },
      { status: 4, count: 1 },
    ]);
    expect(countSegments(counts())).toEqual([]);
  });
  it("짧은 요약은 둘까지, 실패는 있으면 꼭", () => {
    expect(countsShort(counts({ success: 17, failed: 1 }))).toBe("17 성공 · 1 실패");
    expect(countsShort(counts({ success: 3, failed: 1, skipped: 9 }))).toBe("3 성공 · 1 실패");
    expect(countsShort(counts({ building: 1, waiting: 29, success: 2 }))).toBe("2 성공 · 1 빌드 중");
    expect(countsShort(counts({ failed: 2 }))).toBe("2 실패");
    expect(countsShort(counts())).toBe("-");
  });
  it("걸린 시간은 들어온 때부터 끝난 때까지, 안 끝났으면 진행 중", () => {
    expect(runSpan({ created_at: "2026-12-07 05:31:00", done_at: "2026-12-07 07:12:00" })).toBe("1시간 41분");
    expect(runSpan({ created_at: "2026-12-07 05:31:00", done_at: null })).toBe("진행 중");
  });
});
