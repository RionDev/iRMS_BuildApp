import type { ControlModeValue, DiffKind } from "../constants";

/** 시각은 모두 'YYYY-MM-DD HH:MM:SS' (KST) */

export interface ProjectRef {
  project_id: number;
  /** 룰에 행이 없는 의존 대상이면 null (그때 project_type 은 1) */
  project_name: string | null;
  project_type: number;
}

export interface ProjectItem {
  project_id: number;
  project_name: string;
  project_type: number;
  dependencies: ProjectRef[];
  /** 이 프로젝트가 릴리스되면 AutoFlow 가 다시 빌드하는 프로젝트 수 */
  rebuild_count: number;
  /** 이 프로젝트를 쓰지만 DYNAMIC 연결 때문에 자동으로 다시 빌드되지 않는 수 */
  not_rebuilt_count: number;
}

export interface ProjectDetail {
  project: ProjectRef;
  dependencies: ProjectRef[];
  /** AutoFlow 가 도는 순서 */
  rebuild_order: ProjectRef[];
  not_rebuilt: ProjectRef[];
}

export interface Control {
  mode: ControlModeValue;
  reason: string | null;
  changed_by: string | null;
  changed_at: string | null;
}

export interface Job {
  id: number;
  trigger_id: number;
  trigger_project_name: string | null;
  project_id: number;
  project_name: string;
  status: number;
  version: string | null;
  pipeline_id: number | null;
  message: string | null;
  has_log: boolean;
  created_at: string;
  started_at: string | null;
  done_at: string | null;
}

export interface CurrentRuns {
  control: Control;
  building: Job | null;
  waiting: Job[];
}

/** 프로젝트 자체 빌드 — GitLab 에서 지금 도는 파이프라인 (대기열에 없는 빌드) */
export interface ActivePipeline {
  project_id: number;
  pipeline_id: number;
  /** 브랜치 · 태그 이름 */
  ref: string | null;
  /** running 돌고 있음 / pending 러너를 기다리는 중 */
  status: "running" | "pending";
  started_at: string | null;
}

export interface ActivePipelines {
  available: boolean;
  error: string | null;
  checked_at: string | null;
  items: ActivePipeline[];
}

export interface RunCounts {
  waiting: number;
  building: number;
  success: number;
  failed: number;
  skipped: number;
  dropped: number;
  cancelled: number;
}

/** 연쇄 빌드를 시작시킨 릴리스 1건 */
export interface Run {
  id: number;
  project_id: number;
  project_name: string;
  ref: string | null;
  /** 1 등록함, 2 정지 중이라 건너뜀 */
  result: number;
  job_count: number;
  counts: RunCounts;
  created_at: string;
  done_at: string | null;
}

export interface RunFilters {
  project_name?: string;
  failed?: 1;
}

export interface PipelineJobLog {
  id: number;
  name: string;
  stage: string;
  failure_reason: string | null;
  log_tail: string | null;
  log_missing: boolean;
}

export interface JobLog {
  kind: "autoflow" | "pipeline" | "none";
  message: string | null;
  error_detail: string | null;
  pipeline_id: number | null;
  /** false 면 서버에 GitLab 설정이 없다 */
  available: boolean;
  /** GitLab 조회 실패 문구 */
  error: string | null;
  jobs: PipelineJobLog[];
}

export interface RuleSide {
  project_type: number;
  dependencies: ProjectRef[];
}

export interface DiffItem {
  project_id: number;
  project_name: string;
  group: string | null;
  kind: DiffKind;
  applicable: boolean;
  reason: string | null;
  db: RuleSide | null;
  gitlab: RuleSide | null;
}

export interface SyncDiff {
  available: boolean;
  error: string | null;
  checked_at: string | null;
  same: boolean;
  items: DiffItem[];
}

export type ApplyKind = Exclude<DiffKind, "check">;

export interface ApplyRequestItem {
  project_id: number;
  kind: ApplyKind;
}

export interface ApplyDone {
  project_id: number;
  project_name: string;
  kind: ApplyKind;
}

export interface ApplyRejected extends ApplyDone {
  reason: string;
}

export interface ApplyResult {
  applied: ApplyDone[];
  rejected: ApplyRejected[];
}
