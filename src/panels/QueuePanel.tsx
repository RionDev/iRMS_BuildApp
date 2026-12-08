import { useThemeStore } from "@common/stores/themeStore";
import { Elapsed } from "../components/Elapsed";
import { StatusBadge } from "../components/StatusBadge";
import { ControlMode, JOB_STATUS, JobStatus } from "../constants";
import type { CurrentRuns } from "../types/build";
import { shortTime } from "../utils/time";

/** 지금 빌드 중 1건(얼마나 됐는지) + 대기 N개 한 줄. 대기 순번은 그래프 노드가 보여 준다. */
export function QueuePanel({ current, error }: { current: CurrentRuns | null; error: string | null }) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const muted = { color: c.textMuted, fontSize: theme.fontSize.sm };
  const building = current?.building ?? null;
  const waiting = current?.waiting.length ?? 0;
  const idle = current !== null && building === null && waiting === 0;

  return (
    <div
      role="status"
      aria-label="지금 진행 중"
      data-guide="runs-current"
      style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap", fontSize: theme.fontSize.base, color: c.text, minHeight: "24px" }}
    >
      {error && (
        <span role="alert" style={{ color: c.danger, fontSize: theme.fontSize.sm }}>
          {error}
        </span>
      )}
      {current === null && !error && <span style={muted}>불러오는 중...</span>}
      {idle && <span style={{ color: c.textMuted }}>진행 중인 연쇄 빌드가 없습니다.</span>}
      {building && (
        <>
          <StatusBadge meta={JOB_STATUS[JobStatus.BUILDING]} />
          <b style={{ fontWeight: 700 }}>{building.project_name}</b>
          {building.version && <span style={{ fontFamily: "monospace" }}>{building.version}</span>}
          <span title="버전 올림부터 master 파이프라인이 끝날 때까지. 오래 멈춰 있으면 GitLab CI 쪽을 확인하세요.">
            <Elapsed since={building.started_at ?? building.created_at} /> 째
          </span>
          <span style={muted}>
            시작 {shortTime(building.started_at)}
            {building.trigger_project_name && ` · 원인 ${building.trigger_project_name} 릴리스`}
          </span>
        </>
      )}
      {waiting > 0 && (
        <span>
          <StatusBadge meta={JOB_STATUS[JobStatus.WAITING]} /> <b style={{ fontWeight: 700 }}>{waiting}개</b>
          <span style={muted}>
            {" "}
            (순번은 그래프의 숫자){current?.control.mode === ControlMode.PAUSED && " — 일시중지 중이라 다시 켤 때까지 기다립니다"}
          </span>
        </span>
      )}
    </div>
  );
}
