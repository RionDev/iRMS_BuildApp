import { JOB_STATUS, POLL_ACTIVE_MS, POLL_IDLE_MS, RUN_STATE, RunResult, type StatusMeta } from "../constants";
import type { CurrentRuns, Run, RunCounts } from "../types/build";
import { durationText } from "./time";

/** 빌드 중이거나 대기열이 있으면 진행 중 */
export function isActive(current: Pick<CurrentRuns, "building" | "waiting"> | null): boolean {
  return current !== null && (current.building !== null || current.waiting.length > 0);
}

/** 자동 새로 고침 주기 — 진행 중(연쇄 빌드 또는 GitLab 빌드) 10초, 아니면 30초 */
export function pollMs(current: Pick<CurrentRuns, "building" | "waiting"> | null, ownBuilding = false): number {
  return isActive(current) || ownBuilding ? POLL_ACTIVE_MS : POLL_IDLE_MS;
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

/** 결과 막대 조각 — 0 이 아닌 상태만, 위 순서대로 (색은 맵과 같은 상태색) */
export function countSegments(counts: RunCounts): { status: number; count: number }[] {
  return COUNT_ORDER.filter(([k]) => counts[k] > 0).map(([k, status]) => ({ status, count: counts[k] }));
}

/** 기록 목록의 짧은 요약 — '17 성공 · 1 실패'. 많은 것 둘까지만 적고, 실패는 있으면 꼭 적는다 */
export function countsShort(counts: RunCounts): string {
  const segs = countSegments(counts);
  if (segs.length === 0) return "-";
  const failed = segs.find((s) => s.status === 4);
  const rest = segs.filter((s) => s.status !== 4);
  const shown = failed ? [rest[0], failed] : rest.slice(0, 2);
  return shown
    .filter(Boolean)
    .map((s) => `${s.count} ${JOB_STATUS[s.status].label}`)
    .join(" · ");
}

/** 릴리스 1건이 걸린 시간(들어온 때 ~ 마지막 job 이 끝난 때) — 아직 안 끝났으면 '진행 중' */
export function runSpan(run: Pick<Run, "created_at" | "done_at">): string {
  return run.done_at === null ? "진행 중" : durationText(run.created_at, run.done_at);
}
