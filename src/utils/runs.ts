import { JOB_STATUS, POLL_ACTIVE_MS, POLL_IDLE_MS, RUN_STATE, RunResult, type StatusMeta } from "../constants";
import type { CurrentRuns, Run, RunCounts } from "../types/build";

/** 빌드 중이거나 대기열이 있으면 진행 중 */
export function isActive(current: Pick<CurrentRuns, "building" | "waiting"> | null): boolean {
  return current !== null && (current.building !== null || current.waiting.length > 0);
}

/** 자동 새로 고침 주기 — 진행 중 10초, 아니면 30초 */
export function pollMs(current: Pick<CurrentRuns, "building" | "waiting"> | null): number {
  return isActive(current) ? POLL_ACTIVE_MS : POLL_IDLE_MS;
}

/** 기록 한 줄(릴리스 1건)의 요약 상태 */
export function runState(run: Pick<Run, "result" | "job_count" | "counts">): StatusMeta {
  if (run.result === RunResult.SKIPPED_STOPPED) return RUN_STATE.stopped;
  if (run.job_count === 0) return RUN_STATE.empty;
  const c = run.counts;
  if (c.waiting > 0 || c.building > 0) return RUN_STATE.active;
  if (c.failed > 0) return RUN_STATE.failed;
  if (c.success > 0) return RUN_STATE.success;
  return RUN_STATE.ended;
}

/** 딸린 프로젝트가 있어 펼쳐 볼 수 있는 줄인지 */
export function canExpand(run: Pick<Run, "result" | "job_count">): boolean {
  return run.result !== RunResult.SKIPPED_STOPPED && run.job_count > 0;
}

/** counts 키 → job status 숫자 (라벨은 constants JOB_STATUS 한 곳) */
const COUNT_ORDER: [keyof RunCounts, number][] = [
  ["success", 3],
  ["failed", 4],
  ["building", 2],
  ["waiting", 1],
  ["skipped", 5],
  ["dropped", 6],
  ["cancelled", 7],
];

/** 0 이 아닌 것만 '성공 3 · 실패 1 · 건너뜀 2'. 모두 0 이면 '-' */
export function countsText(counts: RunCounts): string {
  const parts = COUNT_ORDER.filter(([k]) => counts[k] > 0).map(([k, status]) => `${JOB_STATUS[status].label} ${counts[k]}`);
  return parts.length > 0 ? parts.join(" · ") : "-";
}
