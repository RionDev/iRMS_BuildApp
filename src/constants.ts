/**
 * 상태값 → 화면 라벨 · 색. 숫자 뜻은 iRMS_DB irms-db/ddl/22-autoflow.sql ·
 * 12-ruleset_build_project.sql COMMENT 와 같다. 색은 StatusBadge 가 common 테마 토큰으로 바꾼다.
 */
export type Tone = "info" | "warning" | "success" | "danger" | "muted";

export interface StatusMeta {
  label: string;
  tone: Tone;
}

/** autoflow_control.mode */
export const ControlMode = { RUNNING: 1, PAUSED: 2, STOPPED: 3 } as const;
export type ControlModeValue = 1 | 2 | 3;

export const CONTROL_MODE: Record<number, StatusMeta> = {
  1: { label: "동작 중", tone: "success" },
  2: { label: "일시중지", tone: "warning" },
  3: { label: "정지", tone: "danger" },
};

/** 그 상태로 바꾸는 버튼 이름 */
export const CONTROL_ACTION: Record<ControlModeValue, string> = {
  1: "다시 켜기",
  2: "일시중지",
  3: "정지",
};

/** autoflow_job.status */
export const JobStatus = { WAITING: 1, BUILDING: 2, SUCCESS: 3, FAILED: 4, SKIPPED: 5, DROPPED: 6, CANCELLED: 7 } as const;

export const JOB_STATUS: Record<number, StatusMeta> = {
  1: { label: "대기", tone: "info" },
  2: { label: "빌드 중", tone: "warning" },
  3: { label: "성공", tone: "success" },
  4: { label: "실패", tone: "danger" },
  5: { label: "건너뜀", tone: "muted" },
  6: { label: "빠짐", tone: "muted" },
  7: { label: "취소", tone: "muted" },
};

/** 상태가 왜 그렇게 됐는지 — 알약에 마우스를 올리면 보인다 */
export const JOB_STATUS_TITLE: Record<number, string> = {
  1: "대기열에 들어가 차례를 기다리는 중",
  2: "버전 올림 → develop→master 머지 → master 파이프라인 대기",
  3: "master 파이프라인 성공",
  4: "커밋 · MR · 머지 · 파이프라인 중 하나가 실패",
  5: "아래쪽 프로젝트가 실패해서 대기열에서 빠짐",
  6: "대기 중에 사람이 그 프로젝트를 직접 릴리스함",
  7: "정지로 바꿔서 대기열에서 빠짐",
};

/** 프로젝트 자체 빌드(GitLab 파이프라인) — 연쇄 빌드 대기열에 없는 빌드. 사람이 릴리스해서 도는 것 등 */
export const OWN_BUILD = {
  title: "GitLab 빌드",
  running: "빌드 중",
  pending: "빌드 대기",
  hint: "연쇄 빌드가 아니라 그 프로젝트의 GitLab 파이프라인이 도는 중입니다 (사람이 릴리스했거나 develop 에 올린 것)",
} as const;

/** 범례에 보이는 순서 */
export const JOB_LEGEND_ORDER = [2, 1, 3, 4, 5, 6, 7];

/** 연쇄를 시작시킨(릴리스된) 프로젝트 — 맵에서는 바깥 고리 */
export const ORIGIN_LABEL = "원인(릴리스된 프로젝트)";

/** 맵 노드의 유형 — 색은 상태에 쓰므로 유형은 모양으로 가른다 */
export type NodeShape = "circle" | "diamond" | "square";
export const PROJECT_TYPE_SHAPE: Record<number, { shape: NodeShape; label: string }> = {
  1: { shape: "circle", label: "원" },
  2: { shape: "diamond", label: "마름모" },
  3: { shape: "square", label: "둥근 사각" },
};

/** autoflow_trigger.result */
export const RunResult = { REGISTERED: 1, SKIPPED_STOPPED: 2 } as const;

/** 기록 한 줄(릴리스 1건)의 요약 상태 — utils/runs.ts runState 가 고른다 */
export const RUN_STATE = {
  stopped: { label: "정지 중이라 건너뜀", tone: "muted" },
  empty: { label: "다시 빌드할 것 없음", tone: "muted" },
  active: { label: "진행 중", tone: "warning" },
  failed: { label: "실패", tone: "danger" },
  success: { label: "성공", tone: "success" },
  ended: { label: "끝남", tone: "muted" },
} satisfies Record<string, StatusMeta>;

/** ruleset_build_project.project_type (lookup_build_project_type) */
export const PROJECT_TYPE: Record<number, StatusMeta> = {
  1: { label: "STATIC", tone: "muted" },
  2: { label: "DYNAMIC", tone: "warning" },
  3: { label: "EXECUTABLE", tone: "info" },
};

export const DYNAMIC_TITLE = "DYNAMIC — 이 프로젝트가 바뀌어도, 이것을 쓰는 프로젝트는 자동으로 다시 빌드되지 않습니다";

/** 프로젝트 등록 차이 종류 */
export type DiffKind = "add" | "type" | "deps" | "delete" | "check";

export const DIFF_KIND: Record<DiffKind, StatusMeta> = {
  add: { label: "추가", tone: "success" },
  type: { label: "유형 변경", tone: "warning" },
  deps: { label: "의존 변경", tone: "info" },
  delete: { label: "삭제", tone: "danger" },
  check: { label: "확인 필요", tone: "muted" },
};

/** GitLab 그룹 → 화면 이름 */
export const GROUP_LABEL: Record<string, string> = {
  "firstparty-library": "Firstparty",
  daemon: "Daemon",
  artifact: "Artifact",
  "thirdparty-library": "Thirdparty",
};

/** 연쇄 빌드 화면 자동 새로 고침 — 빌드 중(연쇄 · GitLab)이거나 대기열이 있으면 10초, 아니면 30초 */
export const POLL_ACTIVE_MS = 10_000;
export const POLL_IDLE_MS = 30_000;

/** GitLab 을 읽는 API(룰 비교 · 반영 · 실패 로그)는 apiClient 기본 10초로 모자라 따로 준다 */
export const GITLAB_TIMEOUT_MS = 120_000;

/** 지금 도는 파이프라인 조회 — 프로젝트마다 GitLab 을 읽으므로 캐시가 식었을 때는 몇 초 걸린다 */
export const PIPELINES_TIMEOUT_MS = 30_000;

/** 상태를 바꾸는 이유 최대 길이 (BE 와 같게) */
export const REASON_MAX = 255;
