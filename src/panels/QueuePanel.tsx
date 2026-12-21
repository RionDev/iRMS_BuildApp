import { useThemeStore } from "@common/stores/themeStore";
import { Elapsed } from "../components/Elapsed";
import { StatusBadge } from "@common/components/StatusBadge";
import { ControlMode, JOB_STATUS, JobStatus, OWN_BUILD } from "../constants";
import type { ActivePipeline, CurrentRuns } from "../types/build";
import { shortRef } from "../utils/chain";
import { shortTime } from "../utils/time";

/** 상태 줄에 이름을 적는 GitLab 빌드 수 — 넘으면 "외 N" */
const OWN_SHOWN = 3;

/** 지금 빌드 중 1건(얼마나 됐는지) + 대기 N개 한 줄. 대기 순번은 맵의 노드 이름 아래에, 원인은 기록 레일 "지금" 에 보인다. */
export function QueuePanel({
  current,
  error,
  ownBuilds = [],
}: {
  current: CurrentRuns | null;
  error: string | null;
  /** 대기열에 없는 GitLab 빌드 (연쇄 상태가 있는 프로젝트는 뺀 것) */
  ownBuilds?: (ActivePipeline & { project_name: string })[];
}) {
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
      style={{ display: "flex", flex: "0 1 auto", gap: "10px", alignItems: "center", flexWrap: "nowrap", minWidth: 0, overflow: "hidden", fontSize: theme.fontSize.base, color: c.text, whiteSpace: "nowrap" }}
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
          <b style={{ fontWeight: 600 }}>{building.project_name}</b>
          {building.version && <span style={{ fontFamily: "monospace" }}>{building.version}</span>}
          <span style={muted} title={`시작 ${shortTime(building.started_at)} — 버전 올림부터 master 파이프라인이 끝날 때까지. 오래 멈춰 있으면 GitLab CI 쪽을 확인하세요.`}>
            <Elapsed since={building.started_at ?? building.created_at} /> 째
          </span>
        </>
      )}
      {ownBuilds.length > 0 && (
        <span aria-label={OWN_BUILD.title} title={OWN_BUILD.hint} style={{ display: "inline-flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
          <StatusBadge tone="warning">{OWN_BUILD.title}</StatusBadge>
          {ownBuilds.slice(0, OWN_SHOWN).map((p, i) => (
            <span key={p.project_id}>
              <b style={{ fontWeight: 700 }}>{p.project_name}</b>
              <span style={muted}>
                {" "}
                {[shortRef(p.ref), OWN_BUILD[p.status]].filter(Boolean).join(" ")}
                {p.status === "running" && p.started_at && (
                  <>
                    {" "}
                    <Elapsed since={p.started_at} />
                  </>
                )}
                {i < Math.min(ownBuilds.length, OWN_SHOWN) - 1 && ","}
              </span>
            </span>
          ))}
          {ownBuilds.length > OWN_SHOWN && <span style={muted}>외 {ownBuilds.length - OWN_SHOWN}</span>}
        </span>
      )}
      {waiting > 0 && (
        <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
          {(building || ownBuilds.length > 0) && <span aria-hidden style={{ width: "1px", height: "20px", background: c.border }} />}
          <StatusBadge meta={JOB_STATUS[JobStatus.WAITING]} /> <b style={{ fontWeight: 600 }}>{waiting}개</b>
          <span style={muted}>
            {" "}
{current?.control.mode === ControlMode.PAUSED && " — 일시중지 중이라 다시 켤 때까지 기다립니다"}
          </span>
        </span>
      )}
    </div>
  );
}
