import apiClient from "@common/services/apiClient";
import type { Page } from "@common/types/pagination";
import { GITLAB_TIMEOUT_MS, type ControlModeValue } from "../constants";
import type {
  ApplyRequestItem,
  ApplyResult,
  Control,
  CurrentRuns,
  Job,
  JobLog,
  ProjectDetail,
  ProjectItem,
  Run,
  RunFilters,
  SyncDiff,
} from "../types/build";

const BASE = "/api/build";

/**
 * background: 타이머가 부르는 자동 새로 고침. 401 이어도 토큰을 갱신하지 않고 실패만 한다
 * (아무도 안 보는 화면이 세션을 계속 늘리지 않게 — common apiClient skipAuthRefresh).
 */
interface Opts {
  background?: boolean;
}

// ──── 의존 관계 (view) ────
export async function listProjects(): Promise<Page<ProjectItem>> {
  return (await apiClient.get<Page<ProjectItem>>(`${BASE}/projects`)).data;
}

export async function getProject(projectId: number): Promise<ProjectDetail> {
  return (await apiClient.get<ProjectDetail>(`${BASE}/projects/${projectId}`)).data;
}

// ──── 연쇄 빌드 현황 (view) ────
export async function getCurrent(opts: Opts = {}): Promise<CurrentRuns> {
  return (await apiClient.get<CurrentRuns>(`${BASE}/runs/current`, { skipAuthRefresh: opts.background })).data;
}

export async function listRuns(
  f: RunFilters,
  cursor?: string,
  snapshotIdx?: number,
  size = 20,
  opts: Opts = {},
): Promise<Page<Run>> {
  const res = await apiClient.get<Page<Run>>(`${BASE}/runs`, {
    params: { ...f, cursor, snapshot_idx: snapshotIdx, size },
    skipAuthRefresh: opts.background,
  });
  return res.data;
}

export async function listRunJobs(runId: number, opts: Opts = {}): Promise<Page<Job>> {
  return (await apiClient.get<Page<Job>>(`${BASE}/runs/${runId}/jobs`, { skipAuthRefresh: opts.background })).data;
}

/** 실패 로그 — 파이프라인 실패면 BE 가 GitLab 에서 읽어 온다 */
export async function getJobLog(jobId: number): Promise<JobLog> {
  return (await apiClient.get<JobLog>(`${BASE}/jobs/${jobId}/log`, { timeout: GITLAB_TIMEOUT_MS })).data;
}

// ──── 제어 (control) ────
/** 지금과 같은 상태면 409 */
export async function changeControl(mode: ControlModeValue, reason: string): Promise<Control> {
  return (await apiClient.post<Control>(`${BASE}/control`, { mode, reason })).data;
}

// ──── 룰 동기화 (rule_sync) ────
/** refresh=true 면 60초 캐시를 버리고 GitLab 을 다시 읽는다 */
export async function getSyncDiff(refresh: boolean): Promise<SyncDiff> {
  const res = await apiClient.get<SyncDiff>(`${BASE}/sync/diff`, {
    params: { refresh: refresh ? 1 : 0 },
    timeout: GITLAB_TIMEOUT_MS,
  });
  return res.data;
}

/** 순환 의존이 생기면 400 으로 전부 거부 */
export async function applySync(items: ApplyRequestItem[]): Promise<ApplyResult> {
  return (await apiClient.post<ApplyResult>(`${BASE}/sync/apply`, { items }, { timeout: GITLAB_TIMEOUT_MS })).data;
}
