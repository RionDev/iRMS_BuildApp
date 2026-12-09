import { useThemeStore } from "@common/stores/themeStore";
import { Card } from "../components/Card";
import { Elapsed } from "../components/Elapsed";
import { StatusBadge } from "../components/StatusBadge";
import { TypeBadge } from "../components/TypeBadge";
import { TypeGlyph } from "../components/TypeGlyph";
import { JOB_STATUS, JOB_STATUS_TITLE, JobStatus, OWN_BUILD } from "../constants";
import type { ActivePipeline, Job, ProjectDetail, ProjectRef } from "../types/build";
import type { NodeState } from "../utils/chain";
import { refName } from "../utils/ruleDiff";
import { durationText } from "../utils/time";

/** 프로젝트 이름 목록. 룰에 있는 프로젝트는 누르면 그 노드를 고른다. */
function RefList({
  label,
  refs,
  ordered = false,
  known,
  onPick,
  empty,
}: {
  label: string;
  refs: ProjectRef[];
  /** 번호를 붙인다 (AutoFlow 가 도는 순서) */
  ordered?: boolean;
  known: ReadonlySet<number>;
  onPick: (id: number) => void;
  empty: string;
}) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  if (refs.length === 0) return <span style={{ color: c.textMuted, fontSize: theme.fontSize.sm }}>{empty}</span>;
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag aria-label={label} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 8px", margin: 0, padding: 0, listStyle: "none" }}>
      {refs.map((r, i) => {
        const clickable = known.has(r.project_id);
        return (
          <li key={r.project_id} style={{ minWidth: 0 }}>
            <button
              type="button"
              disabled={!clickable}
              onClick={() => onPick(r.project_id)}
              title={clickable ? `${refName(r)} 보기` : "등록되지 않은 프로젝트 (STATIC 으로 봅니다)"}
              style={{
                display: "flex",
                width: "100%",
                gap: "6px",
                alignItems: "center",
                padding: "2px 2px",
                border: "none",
                background: "none",
                color: clickable ? c.text : c.textMuted,
                fontFamily: theme.fontFamily,
                fontSize: theme.fontSize.sm,
                textAlign: "left",
                cursor: clickable ? "pointer" : "default",
              }}
            >
              {ordered && (
                <span style={{ color: c.textMuted, fontSize: theme.fontSize.xs, fontVariantNumeric: "tabular-nums", minWidth: "14px", textAlign: "right" }}>{i + 1}</span>
              )}
              <TypeGlyph type={r.project_type} size={9} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{refName(r)}</span>
            </button>
          </li>
        );
      })}
    </Tag>
  );
}

/** 지금 보고 있는 연쇄에서 이 프로젝트의 job. 로그는 여기 끼워 넣지 않고 넓은 창으로 연다 */
function JobInfo({ job, order, onOpenLog }: { job: Job; order?: number; onOpenLog: (job: Job) => void }) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const muted = { color: c.textMuted, fontSize: theme.fontSize.sm };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
        <StatusBadge meta={JOB_STATUS[job.status]} title={JOB_STATUS_TITLE[job.status]} />
        {order !== undefined && <span>대기 {order}번째</span>}
        {job.version && <span style={{ fontFamily: "monospace" }}>{job.version}</span>}
        {job.status === JobStatus.BUILDING ? (
          <span>
            <Elapsed since={job.started_at ?? job.created_at} /> 째
          </span>
        ) : (
          job.started_at && job.done_at && <span>걸린 시간 {durationText(job.started_at, job.done_at)}</span>
        )}
        {job.trigger_project_name && <span style={muted}>원인 {job.trigger_project_name} 릴리스</span>}
      </div>
      {job.message && <span style={{ color: job.status === JobStatus.FAILED ? c.danger : c.textMuted }}>{job.message}</span>}
      {job.has_log && (
        <button
          type="button"
          onClick={() => onOpenLog(job)}
          style={{
            alignSelf: "flex-start",
            border: `1px solid ${c.borderStrong}`,
            background: c.surface,
            color: c.text,
            borderRadius: theme.radius.sm,
            padding: "2px 10px",
            fontSize: theme.fontSize.sm,
            fontFamily: theme.fontFamily,
            cursor: "pointer",
          }}
        >
          로그 보기
        </button>
      )}
    </div>
  );
}

/** 맵 오른쪽에 겹쳐 뜨는 고른 프로젝트의 정보. */
export function ProjectPanel({
  selectedId,
  detail,
  loading,
  error,
  known,
  onPick,
  state,
  own,
  viewLabel,
  backLabel,
  onBack,
  onOpenLog,
}: {
  selectedId: number | null;
  detail: ProjectDetail | null;
  loading: boolean;
  error: string | null;
  known: ReadonlySet<number>;
  onPick: (id: number | null) => void;
  /** 지금 보고 있는 연쇄에서 이 프로젝트의 상태 */
  state: NodeState | undefined;
  /** 이 프로젝트에서 지금 도는 GitLab 파이프라인 (없으면 undefined) */
  own?: ActivePipeline;
  /** 무엇을 보고 있는지 ("지금 진행 중인 연쇄 빌드" / "12-07 05:31 execlens 릴리스") */
  viewLabel: string;
  /** 연쇄 요약으로 되돌아가기 ("execlens 릴리스") — 볼 연쇄가 없으면 null */
  backLabel: string | null;
  onBack: () => void;
  onOpenLog: (job: Job) => void;
}) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const muted = { color: c.textMuted, fontSize: theme.fontSize.sm };
  const h4 = { margin: "4px 0 0", fontSize: theme.fontSize.sm, fontWeight: 700, color: c.textMuted };
  const thin = { fontWeight: 400 };
  if (selectedId === null) return null;

  return (
    <Card guide="runs-project" style={{ opacity: loading && detail ? 0.75 : 1, maxHeight: "100%", overflowY: "auto", flexShrink: 1, padding: "10px 12px", gap: "6px", fontSize: theme.fontSize.sm }}>
      {backLabel && (
        <button
          type="button"
          onClick={onBack}
          title="연쇄 요약으로 돌아가기"
          style={{ alignSelf: "flex-start", border: "none", background: "none", color: c.textMuted, padding: 0, fontFamily: theme.fontFamily, fontSize: theme.fontSize.sm, cursor: "pointer" }}
        >
          ← {backLabel}
        </button>
      )}
      {error && (
        <span role="alert" style={{ color: c.danger }}>
          {error}
        </span>
      )}
      {!detail && !error && <span style={muted}>불러오는 중...</span>}
      {detail && (
        <>
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <h2 style={{ margin: 0, fontSize: theme.fontSize.xl }}>{refName(detail.project)}</h2>
            <TypeBadge type={detail.project.project_type} />
            <button
              type="button"
              aria-label="선택 해제"
              title="선택 해제"
              onClick={() => onPick(null)}
              style={{ marginLeft: "auto", border: "none", background: "none", color: c.textMuted, cursor: "pointer", fontSize: theme.fontSize.lg, padding: "2px 4px" }}
            >
              ✕
            </button>
          </div>

          <h4 style={h4}>
            릴리스되면 다시 빌드 <span style={thin}>{detail.rebuild_order.length}개 · 번호 순서대로</span>
          </h4>
          <RefList label="릴리스되면 다시 빌드" refs={detail.rebuild_order} ordered known={known} onPick={onPick} empty="다시 빌드되는 프로젝트가 없습니다." />

          <h4 style={h4}>
            자동으로 다시 빌드되지 않음 <span style={thin}>{detail.not_rebuilt.length}개</span>
          </h4>
          {detail.not_rebuilt.length > 0 && (
            <span style={{ color: c.warning, fontSize: theme.fontSize.sm }}>
              DYNAMIC 연결을 거쳐 쓰는 프로젝트입니다. 인터페이스가 바뀌는 릴리스라면 직접 릴리스해야 합니다.
            </span>
          )}
          <RefList label="자동으로 다시 빌드되지 않음" refs={detail.not_rebuilt} known={known} onPick={onPick} empty="해당하는 프로젝트가 없습니다." />

          <h4 style={h4}>
            쓰는 것 <span style={thin}>{detail.dependencies.length}개 · 직접 의존</span>
          </h4>
          <RefList label="쓰는 것" refs={detail.dependencies} known={known} onPick={onPick} empty="의존하는 프로젝트가 없습니다." />

          {own && (
            <>
              <h4 style={h4} title={OWN_BUILD.hint}>
                {OWN_BUILD.title} <span style={thin}>연쇄 빌드와 별개로 지금 도는 파이프라인</span>
              </h4>
              <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                <StatusBadge meta={{ label: OWN_BUILD[own.status], tone: own.status === "running" ? "warning" : "muted" }} />
                {own.ref && <span style={{ fontFamily: "monospace" }}>{own.ref}</span>}
                <span style={muted}>파이프라인 #{own.pipeline_id}</span>
                {own.status === "running" && own.started_at && (
                  <span>
                    <Elapsed since={own.started_at} /> 째
                  </span>
                )}
              </div>
            </>
          )}

          <h4 style={h4}>{viewLabel}에서</h4>
          {state ? <JobInfo job={state.job} order={state.order} onOpenLog={onOpenLog} /> : <span style={muted}>이 연쇄에 들어 있지 않습니다.</span>}
        </>
      )}
    </Card>
  );
}
