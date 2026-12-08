import { describe, expect, it } from "vitest";
import { durationText, elapsedText, parseKst, shortTime, spanText } from "./time";

describe("parseKst", () => {
  it("KST 문자열을 보는 PC 시간대와 상관없이 같은 순간으로 읽는다", () => {
    expect(parseKst("2026-12-08 09:00:00")).toBe(Date.UTC(2026, 11, 8, 0, 0, 0));
  });
  it("없거나 형식이 다르면 null", () => {
    expect(parseKst(null)).toBeNull();
    expect(parseKst("")).toBeNull();
    expect(parseKst("어제")).toBeNull();
  });
});

describe("spanText", () => {
  it("큰 단위 둘까지만 보인다", () => {
    expect(spanText(0)).toBe("0초");
    expect(spanText(12_000)).toBe("12초");
    expect(spanText(192_000)).toBe("3분 12초");
    expect(spanText(180_000)).toBe("3분");
    expect(spanText(3_900_000)).toBe("1시간 5분");
    expect(spanText(3_600_000)).toBe("1시간");
    expect(spanText(183_600_000)).toBe("2일 3시간");
  });
  it("음수(PC 시계가 느림)는 0초", () => {
    expect(spanText(-5_000)).toBe("0초");
  });
});

describe("elapsedText — 빌드 중이 얼마나 됐는지", () => {
  const now = Date.UTC(2026, 11, 8, 1, 30, 0); // KST 10:30
  it("시작 시각부터 지금까지", () => {
    expect(elapsedText("2026-12-08 10:00:00", now)).toBe("30분");
    expect(elapsedText("2026-12-08 07:12:00", now)).toBe("3시간 18분");
  });
  it("시작 시각이 없으면 -", () => {
    expect(elapsedText(null, now)).toBe("-");
  });
});

describe("durationText — 걸린 시간", () => {
  it("시작 ~ 끝", () => {
    expect(durationText("2026-12-08 10:00:00", "2026-12-08 10:07:30")).toBe("7분 30초");
  });
  it("안 끝났거나 시작을 안 했으면 -", () => {
    expect(durationText("2026-12-08 10:00:00", null)).toBe("-");
    expect(durationText(null, "2026-12-08 10:00:00")).toBe("-");
  });
});

describe("shortTime", () => {
  it("월-일 시:분", () => {
    expect(shortTime("2026-12-08 10:07:30")).toBe("12-08 10:07");
    expect(shortTime(null)).toBe("-");
  });
});
