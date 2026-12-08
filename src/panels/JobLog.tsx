import { useThemeStore } from "@common/stores/themeStore";
import { useEffect, useRef, useState } from "react";
import { getJobLog } from "../services/buildService";
import type { JobLog as JobLogData } from "../types/build";
import { errorMessage } from "../utils/error";

/** 고정폭 · 스크롤 · 줄바꿈 유지. 로그는 끝이 중요하므로 맨 아래로 내려 둔다. */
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
        padding: "10px 12px",
        maxHeight: "360px",
        overflow: "auto",
        whiteSpace: "pre",
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        fontSize: theme.fontSize.sm,
        lineHeight: 1.5,
        background: c.surfaceMuted,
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
 * 실패 로그. AutoFlow 단계(커밋 · push · MR · 머지) 실패면 AutoFlow 가 받은 오류 내용,
 * master 파이프라인 실패면 실패한 job 이름 · stage 와 로그 끝. GitLab 링크는 두지 않는다.
 */
export function JobLog({ jobId }: { jobId: number }) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const [log, setLog] = useState<JobLogData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLog(null);
    setError(null);
    getJobLog(jobId)
      .then((l) => alive && setLog(l))
      .catch((e: unknown) => alive && setError(`로그를 가져오지 못했습니다 — ${errorMessage(e)}`));
    return () => {
      alive = false;
    };
  }, [jobId]);

  const muted = { color: c.textMuted, fontSize: theme.fontSize.sm };
  const box = { display: "flex", flexDirection: "column" as const, gap: "8px", padding: "10px 0 4px", textAlign: "left" as const, whiteSpace: "normal" as const };

  if (error)
    return (
      <div style={box}>
        <span role="alert" style={{ color: c.danger, fontSize: theme.fontSize.sm }}>
          {error}
        </span>
      </div>
    );
  if (!log)
    return (
      <div style={box}>
        <span style={muted}>로그를 가져오는 중... (파이프라인 실패는 GitLab 에서 읽어 와 조금 걸립니다)</span>
      </div>
    );

  if (log.kind === "autoflow")
    return (
      <div style={box}>
        <span>
          <b style={{ fontWeight: 600 }}>AutoFlow 단계에서 실패</b>
          <span style={muted}> — 파이프라인이 돌기 전(커밋 · push · MR · 머지)에 난 오류입니다.</span>
        </span>
        {log.message && <span style={{ color: c.danger }}>{log.message}</span>}
        {log.error_detail ? <LogText text={log.error_detail} label="AutoFlow 오류 내용" /> : <span style={muted}>오류 내용이 남아 있지 않습니다.</span>}
      </div>
    );

  if (log.kind === "none")
    return (
      <div style={box}>
        <span style={muted}>남아 있는 로그가 없습니다.</span>
        {log.message && <span style={{ color: c.danger }}>{log.message}</span>}
      </div>
    );

  return (
    <div style={box}>
      <span>
        <b style={{ fontWeight: 600 }}>master 파이프라인 실패</b>
        {log.pipeline_id !== null && <span style={muted}> — 파이프라인 #{log.pipeline_id}</span>}
      </span>
      {log.message && <span style={{ color: c.danger }}>{log.message}</span>}
      {!log.available ? (
        <span style={{ color: c.warning }}>
          서버에 GitLab 설정이 없어 파이프라인 로그를 가져올 수 없습니다. (build-service 의 GitLab 주소 · 토큰 설정 확인)
        </span>
      ) : log.error ? (
        <span role="alert" style={{ color: c.danger }}>
          {log.error}
        </span>
      ) : log.jobs.length === 0 ? (
        <span style={muted}>실패한 job 을 찾지 못했습니다.</span>
      ) : (
        log.jobs.map((j) => (
          <div key={j.id} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            <span>
              <b style={{ fontWeight: 600, fontFamily: "monospace" }}>{j.name}</b>
              <span style={muted}>
                {" "}
                · stage {j.stage}
                {j.failure_reason && ` · ${j.failure_reason}`}
              </span>
            </span>
            {j.log_missing || !j.log_tail ? (
              <span style={muted}>로그가 지워졌습니다.</span>
            ) : (
              <>
                <LogText text={j.log_tail} label={`${j.name} 로그 끝`} />
                <span style={muted}>로그의 마지막 200줄입니다.</span>
              </>
            )}
          </div>
        ))
      )}
    </div>
  );
}
