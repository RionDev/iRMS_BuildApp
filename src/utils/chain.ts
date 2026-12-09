import { JOB_STATUS, JobStatus, OWN_BUILD } from "../constants";
import { parseKst } from "./time";
import type { ActivePipeline, CurrentRuns, Job } from "../types/build";

/** 맵 노드 하나의 연쇄 빌드 상태 */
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

const minutesText = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}시간 ${min % 60}분` : `${min}분`);

/** 브랜치 이름이 길면 줄인다 (맵 이름표 · 상태 줄) */
export function shortRef(ref: string | null): string {
  if (!ref) return "";
  return ref.length > 18 ? `${ref.slice(0, 17)}…` : ref;
}

/** GitLab 빌드 한마디 — "master 빌드 중 3분" / "develop 빌드 대기" */
export function ownCaption(p: Pick<ActivePipeline, "ref" | "status" | "started_at">, nowMs: number): string {
  const head = [shortRef(p.ref), OWN_BUILD[p.status]].filter(Boolean).join(" ");
  if (p.status !== "running") return head;
  const t = parseKst(p.started_at);
  return t === null ? head : `${head} ${minutesText(Math.max(0, Math.floor((nowMs - t) / 60_000)))}`;
}

/**
 * 맵 노드 이름 아래 한마디 — "대기 6번째" / "빌드 중 3분" / "성공" …
 * 지금 보는 연쇄와 상관없는 노드는 영향 수("다시 빌드 17"), 그것도 없으면 빈 글.
 */
export function nodeCaption(state: NodeState | undefined, rebuildCount: number, nowMs: number, origin = false): string {
  if (!state) return origin ? "릴리스" : rebuildCount > 0 ? `다시 빌드 ${rebuildCount}` : "";
  const { job, order } = state;
  if (job.status === JobStatus.WAITING) return order === 1 ? "다음" : order !== undefined ? `대기 ${order}` : "대기";
  if (job.status === JobStatus.BUILDING) {
    const t = parseKst(job.started_at ?? job.created_at);
    if (t === null) return "빌드 중";
    const min = Math.max(0, Math.floor((nowMs - t) / 60_000));
    return `빌드 중 ${minutesText(min)}`;
  }
  return JOB_STATUS[job.status]?.label ?? "";
}
