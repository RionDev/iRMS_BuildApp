import { JobStatus } from "../constants";
import type { CurrentRuns, Job } from "../types/build";

/** 그래프 노드 하나의 연쇄 빌드 상태 */
export interface NodeState {
  job: Job;
  /** 대기 순번 (1 부터) — 대기 중일 때만 */
  order?: number;
}

/**
 * 지금 진행 중인 연쇄: 빌드 중 1건 + 대기열(순번) + 같은 릴리스에서 이미 끝난 것.
 * 한 프로젝트가 여러 번 나오면 빌드 중 · 대기가 먼저, 그다음 가장 나중 job.
 */
export function nowStates(current: Pick<CurrentRuns, "building" | "waiting"> | null, activeJobs: Job[]): Map<number, NodeState> {
  const m = new Map<number, NodeState>();
  for (const j of [...activeJobs].sort((a, b) => a.id - b.id)) {
    if (j.status === JobStatus.WAITING || j.status === JobStatus.BUILDING) continue; // 아래 current 가 더 새 값이다
    m.set(j.project_id, { job: j });
  }
  if (current) {
    current.waiting.forEach((j, i) => m.set(j.project_id, { job: j, order: i + 1 }));
    if (current.building) m.set(current.building.project_id, { job: current.building });
  }
  return m;
}

/** 기록에서 고른 릴리스 한 건의 결과 */
export function runStates(jobs: Job[]): Map<number, NodeState> {
  const m = new Map<number, NodeState>();
  let order = 0;
  for (const j of [...jobs].sort((a, b) => a.id - b.id)) {
    if (j.status === JobStatus.WAITING) order += 1;
    m.set(j.project_id, j.status === JobStatus.WAITING ? { job: j, order } : { job: j });
  }
  return m;
}

/** 지금 진행 중인 연쇄를 시작시킨 릴리스(trigger) 번호들 */
export function activeTriggerIds(current: Pick<CurrentRuns, "building" | "waiting"> | null): number[] {
  if (!current) return [];
  const ids = new Set<number>();
  if (current.building) ids.add(current.building.trigger_id);
  for (const j of current.waiting) ids.add(j.trigger_id);
  return [...ids].sort((a, b) => a - b);
}

/** 지금 진행 중인 연쇄의 원인 프로젝트 이름들 */
export function activeTriggerNames(current: Pick<CurrentRuns, "building" | "waiting"> | null): string[] {
  if (!current) return [];
  const names = new Set<string>();
  for (const j of [current.building, ...current.waiting]) if (j?.trigger_project_name) names.add(j.trigger_project_name);
  return [...names];
}

/** 상태별 개수 (범례 옆 숫자) */
export function countByStatus(states: Map<number, NodeState>): Record<number, number> {
  const c: Record<number, number> = {};
  for (const s of states.values()) c[s.job.status] = (c[s.job.status] ?? 0) + 1;
  return c;
}
