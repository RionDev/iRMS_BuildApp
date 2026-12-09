import apiClient from "@common/services/apiClient";
import type { Page } from "@common/types/pagination";
import { GITLAB_TIMEOUT_MS, PIPELINES_TIMEOUT_MS, type ControlModeValue } from "../constants";
import type {
  ActivePipelines,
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

// ──── 의존 그래프 · 프로젝트 정보 (view) ────
export async function listProjects(): Promise<Page<ProjectItem>> {
  return (await apiClient.get<Page<ProjectItem>>(`${BASE}/projects`)).data;
}

export async function getProject(projectId: number): Promise<ProjectDetail> {
  return (await apiClient.get<ProjectDetail>(`${BASE}/projects/${projectId}`)).data;
}

// ──── 연쇄 빌드 상태 · 기록 (view) ────
export async function getCurrent(): Promise<CurrentRuns> {
  return (await apiClient.get<CurrentRuns>(`${BASE}/runs/current`)).data;
}

export async function listRuns(
  f: RunFilters,
  cursor?: string,
  snapshotIdx?: number,
  size = 20,
): Promise<Page<Run>> {
  const res = await apiClient.get<Page<Run>>(`${BASE}/runs`, {
    params: { ...f, cursor, snapshot_idx: snapshotIdx, size },
  });
  return res.data;
}

export async function listRunJobs(runId: number): Promise<Page<Job>> {
  return (await apiClient.get<Page<Job>>(`${BASE}/runs/${runId}/jobs`)).data;
}

/** 프로젝트 자체 빌드 — BE 가 GitLab 에서 지금 도는 파이프라인을 읽어 온다 (10초 캐시) */
export async function getPipelines(): Promise<ActivePipelines> {
  return (await apiClient.get<ActivePipelines>(`${BASE}/pipelines`, { timeout: PIPELINES_TIMEOUT_MS })).data;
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

// ──── 프로젝트 등록 (rule_sync) ────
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
