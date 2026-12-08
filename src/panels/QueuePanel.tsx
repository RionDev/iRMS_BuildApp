import { useThemeStore } from "@common/stores/themeStore";
import { Card } from "../components/Card";
import { Elapsed } from "../components/Elapsed";
import { StatusBadge } from "../components/StatusBadge";
import { ControlMode, JOB_STATUS, JobStatus } from "../constants";
import type { CurrentRuns } from "../types/build";
import { shortTime } from "../utils/time";

/** 지금 빌드 중인 프로젝트 1건(얼마나 됐는지)과 대기열(순서대로). */
export function QueuePanel({ current, error }: { current: CurrentRuns | null; error: string | null }) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const muted = { color: c.textMuted, fontSize: theme.fontSize.sm };
  const building = current?.building ?? null;
  const waiting = current?.waiting ?? [];
  const idle = current !== null && building === null && waiting.length === 0;

  return (
    <Card title="지금 진행 중" note="AutoFlow 는 한 번에 하나씩, 의존 순서대로 다시 빌드합니다." guide="runs-current">
      {error && (
        <span role="alert" style={{ color: c.danger, fontSize: theme.fontSize.sm }}>
          {error}
        </span>
      )}
      {current === null && !error && <span style={muted}>불러오는 중...</span>}
      {idle && <span style={{ color: c.textMuted }}>진행 중인 연쇄 빌드가 없습니다.</span>}
      {building && (
        <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
          <StatusBadge meta={JOB_STATUS[JobStatus.BUILDING]} />
          <b style={{ fontWeight: 700, fontSize: theme.fontSize.lg }}>{building.project_name}</b>
          {building.version && <span style={{ fontFamily: "monospace" }}>{building.version}</span>}
          <span title="버전 올림부터 master 파이프라인이 끝날 때까지. 오래 멈춰 있으면 GitLab CI 쪽을 확인하세요.">
            <Elapsed since={building.started_at ?? building.created_at} /> 째
          </span>
          <span style={muted}>
            시작 {shortTime(building.started_at)}
            {building.trigger_project_name && ` · 원인 ${building.trigger_project_name} 릴리스`}
          </span>
        </div>
      )}
      {waiting.length > 0 && (
        <div>
          <div style={{ ...muted, marginBottom: "6px" }}>
            대기 {waiting.length}개 (빌드할 순서)
            {current?.control.mode === ControlMode.PAUSED && " — 일시중지 중이라 다시 켤 때까지 기다립니다"}
          </div>
          <ol aria-label="대기열" style={{ display: "flex", flexWrap: "wrap", gap: "6px", margin: 0, padding: 0, listStyle: "none" }}>
            {waiting.map((j, i) => (
              <li
                key={j.id}
                title={`대기열에 들어간 시각 ${j.created_at}${j.trigger_project_name ? ` · 원인 ${j.trigger_project_name} 릴리스` : ""}`}
                style={{
                  display: "inline-flex",
                  gap: "6px",
                  alignItems: "baseline",
                  padding: "2px 10px",
                  border: `1px solid ${c.border}`,
                  borderRadius: theme.radius.sm,
                }}
              >
                <span style={muted}>{i + 1}</span>
                {j.project_name}
              </li>
            ))}
          </ol>
        </div>
      )}
    </Card>
  );
}
