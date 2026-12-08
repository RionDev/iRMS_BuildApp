import { useThemeStore } from "@common/stores/themeStore";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { getJobLog } from "../services/buildService";
import type { Job, JobLog as JobLogData } from "../types/build";
import { errorMessage } from "../utils/error";

const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

/** 고정폭 · 가로세로 스크롤 · 줄바꿈 유지. 로그는 끝이 중요하므로(마지막 줄이 원인인 경우가 많다) 맨 아래부터 보인다. */
function LogText({ text, label }: { text: string; label: string }) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [text]);
  return (
    <pre
      ref={ref}
      aria-label={label}
      tabIndex={0}
      style={{
        margin: 0,
        padding: "12px 14px",
        flex: 1,
        minHeight: 0,
        overflow: "auto",
        scrollbarWidth: "thin",
        scrollbarColor: `${c.borderStrong} transparent`,
        whiteSpace: "pre",
        fontFamily: MONO,
        fontSize: theme.fontSize.sm,
        lineHeight: 1.55,
        background: c.pageBackground,
        color: c.text,
        border: `1px solid ${c.border}`,
        borderRadius: theme.radius.sm,
      }}
    >
      {text}
    </pre>
  );
}

/**
 * 실패 로그 창 — 화면 가운데 넓게(폭 min(960px, 90vw) · 높이 80vh). 패널 안에 로그를 끼워 넣지 않는다.
 * AutoFlow 단계(커밋 · push · MR · 머지) 실패면 AutoFlow 가 받은 오류 내용,
 * master 파이프라인 실패면 실패한 job 이름 · stage 와 로그 끝. GitLab 링크는 두지 않는다.
 * 그 연쇄에 실패가 여럿이면 위 탭으로 골라 본다. Esc 로 닫고, 초점은 창 안에 가두었다가 닫으면 돌려준다.
 */
export function LogModal({
  jobs,
  jobId,
  onSelect,
  onClose,
}: {
  /** 이 연쇄에서 로그가 있는 job 들 (탭) */
  jobs: Job[];
  jobId: number;
  onSelect: (jobId: number) => void;
  onClose: () => void;
}) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const job = jobs.find((j) => j.id === jobId);
  const [log, setLog] = useState<JobLogData | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 파이프라인의 실패 job 이 여럿일 때 보고 있는 것 */
  const [part, setPart] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    setLog(null);
    setError(null);
    setPart(0);
    setCopied(false);
    getJobLog(jobId)
      .then((l) => alive && setLog(l))
      .catch((e: unknown) => alive && setError(`로그를 가져오지 못했습니다 — ${errorMessage(e)}`));
    return () => {
      alive = false;
    };
  }, [jobId]);

  // 초점 가두기 · 돌려주기, Esc 로 닫기. 창이 떠 있는 동안 뒤의 Esc 처리(맵 전체 화면 나가기 등)는 쉬게 한다
  const boxRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    boxRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const count = Number(document.body.dataset.modalOpen ?? "0");
    document.body.dataset.modalOpen = String(count + 1);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab" || !boxRef.current) return;
      const items = [...boxRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]')];
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement as HTMLElement | null;
      if (!at || !boxRef.current.contains(at)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && at === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      const n = Number(document.body.dataset.modalOpen ?? "1") - 1;
      if (n <= 0) delete document.body.dataset.modalOpen;
      else document.body.dataset.modalOpen = String(n);
      before?.focus?.();
    };
  }, []);

  const muted: CSSProperties = { color: c.textMuted, fontSize: theme.fontSize.sm };
  const tab = (on: boolean): CSSProperties => ({
    border: "none",
    borderBottom: `2px solid ${on ? c.primaryHover : "transparent"}`,
    background: "none",
    color: on ? c.text : c.textMuted,
    fontWeight: on ? 700 : 400,
    padding: "6px 10px",
    fontFamily: theme.fontFamily,
    fontSize: theme.fontSize.base,
    cursor: "pointer",
    whiteSpace: "nowrap",
  });
  const button: CSSProperties = {
    border: `1px solid ${c.borderStrong}`,
    background: c.surface,
    color: c.text,
    borderRadius: theme.radius.sm,
    padding: "3px 12px",
    fontFamily: theme.fontFamily,
    fontSize: theme.fontSize.sm,
    cursor: "pointer",
  };

  // 지금 보여 줄 글 (복사 대상)
  const pipelineJob = log?.kind === "pipeline" ? log.jobs[Math.min(part, Math.max(0, log.jobs.length - 1))] : undefined;
  const text = log?.kind === "autoflow" ? log.error_detail : pipelineJob && !pipelineJob.log_missing ? pipelineJob.log_tail : null;
  const copy = () => {
    if (!text) return;
    // 누른 자리에서 바로 부른다. 막혀 있으면(권한 · http) 조용히 넘어간다
    try {
      navigator.clipboard
        ?.writeText(text)
        .then(() => setCopied(true))
        .catch(() => {});
    } catch {
      /* 조용히 */
    }
  };
  const pipelineId = log?.pipeline_id ?? job?.pipeline_id ?? null;
  const reason = log?.message ?? job?.message ?? null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: c.overlay, display: "flex", alignItems: "center", justifyContent: "center" }}
    >
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="log-modal-title"
        style={{
          width: "min(960px, 90vw)",
          height: "80vh",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
          padding: "16px 18px",
          boxSizing: "border-box",
          background: c.surface,
          color: c.text,
          border: `1px solid ${c.border}`,
          borderRadius: theme.radius.md,
          fontFamily: theme.fontFamily,
          fontSize: theme.fontSize.base,
        }}
      >
        <div style={{ display: "flex", gap: "10px", alignItems: "baseline", flexShrink: 0 }}>
          <h2 id="log-modal-title" style={{ margin: 0, fontSize: theme.fontSize.xxl }}>
            {job?.project_name ?? "실패"} 실패 로그
          </h2>
          {pipelineId !== null && <span style={{ ...muted, fontVariantNumeric: "tabular-nums" }}>파이프라인 #{pipelineId}</span>}
          <span style={{ marginLeft: "auto", display: "inline-flex", gap: "8px", alignItems: "center" }}>
            {copied && (
              <span role="status" style={muted}>
                복사했습니다
              </span>
            )}
            <button type="button" onClick={copy} disabled={!text} style={{ ...button, opacity: text ? 1 : 0.5, cursor: text ? "pointer" : "default" }}>
              복사
            </button>
            <button type="button" data-autofocus onClick={onClose} style={button}>
              닫기
            </button>
          </span>
        </div>
        {reason && <span style={{ color: c.danger, flexShrink: 0 }}>{reason}</span>}

        {jobs.length > 1 && (
          <div role="tablist" aria-label="실패한 프로젝트" style={{ display: "flex", gap: "2px", overflowX: "auto", borderBottom: `1px solid ${c.border}`, flexShrink: 0 }}>
            {jobs.map((j) => (
              <button key={j.id} type="button" role="tab" aria-selected={j.id === jobId} onClick={() => onSelect(j.id)} style={tab(j.id === jobId)}>
                {j.project_name}
              </button>
            ))}
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: "8px", flex: 1, minHeight: 0 }}>
          {error && (
            <span role="alert" style={{ color: c.danger }}>
              {error}
            </span>
          )}
          {!log && !error && <span style={muted}>로그를 가져오는 중... (파이프라인 실패는 GitLab 에서 읽어 와 조금 걸립니다)</span>}

          {log?.kind === "autoflow" && (
            <>
              <span>
                <b style={{ fontWeight: 600 }}>AutoFlow 단계에서 실패</b>
                <span style={muted}> — 파이프라인이 돌기 전(커밋 · push · MR · 머지)에 난 오류입니다.</span>
              </span>
              {log.error_detail ? <LogText text={log.error_detail} label="AutoFlow 오류 내용" /> : <span style={muted}>오류 내용이 남아 있지 않습니다.</span>}
            </>
          )}

          {log?.kind === "none" && <span style={muted}>남아 있는 로그가 없습니다.</span>}

          {log?.kind === "pipeline" && (
            <>
              <b style={{ fontWeight: 600 }}>master 파이프라인 실패</b>
              {!log.available ? (
                <span style={{ color: c.warning }}>서버에 GitLab 설정이 없어 파이프라인 로그를 가져올 수 없습니다. (build-service 의 GitLab 주소 · 토큰 설정 확인)</span>
              ) : log.error ? (
                <span role="alert" style={{ color: c.danger }}>
                  {log.error}
                </span>
              ) : log.jobs.length === 0 || !pipelineJob ? (
                <span style={muted}>실패한 job 을 찾지 못했습니다.</span>
              ) : (
                <>
                  {log.jobs.length > 1 && (
                    <div role="tablist" aria-label="실패한 job" style={{ display: "flex", gap: "2px", overflowX: "auto", flexShrink: 0 }}>
                      {log.jobs.map((j, i) => (
                        <button key={j.id} type="button" role="tab" aria-selected={i === part} onClick={() => setPart(i)} style={{ ...tab(i === part), fontFamily: MONO, fontSize: theme.fontSize.sm }}>
                          {j.name}
                        </button>
                      ))}
                    </div>
                  )}
                  <span>
                    <b style={{ fontWeight: 600, fontFamily: MONO }}>{pipelineJob.name}</b>
                    <span style={muted}>
                      {" "}
                      stage {pipelineJob.stage}
                      {pipelineJob.failure_reason && ` · ${pipelineJob.failure_reason}`}
                    </span>
                  </span>
                  {pipelineJob.log_missing || !pipelineJob.log_tail ? (
                    <span style={muted}>로그가 지워졌습니다.</span>
                  ) : (
                    <>
                      <LogText text={pipelineJob.log_tail} label={`${pipelineJob.name} 로그 끝`} />
                      <span style={{ ...muted, flexShrink: 0 }}>로그의 마지막 200줄입니다.</span>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
