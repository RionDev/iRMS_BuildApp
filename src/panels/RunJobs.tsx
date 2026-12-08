import { useThemeStore } from "@common/stores/themeStore";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Elapsed } from "../components/Elapsed";
import { StatusBadge } from "../components/StatusBadge";
import { JOB_STATUS, JOB_STATUS_TITLE, JobStatus } from "../constants";
import { listRunJobs } from "../services/buildService";
import type { Job, Run } from "../types/build";
import { loadFailText } from "../utils/error";
import { durationText } from "../utils/time";
import { JobLog } from "./JobLog";

/**
 * 기록 한 줄을 펼친 안쪽 — 그 릴리스 때문에 다시 빌드된 프로젝트와 결과.
 * 실패한 줄(has_log)은 누르면 실패 로그가 그 아래 열린다.
 */
export function RunJobs({ run, tick }: { run: Run; /** 화면 자동 새로 고침 횟수 */ tick: number }) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openLogs, setOpenLogs] = useState<ReadonlySet<number>>(new Set());

  const load = useCallback(
    (background: boolean) =>
      listRunJobs(run.id, { background })
        .then((p) => {
          setJobs(p.items);
          setError(null);
        })
        .catch((e: unknown) => setError(loadFailText(e))),
    [run.id],
  );
  useEffect(() => {
    void load(false);
  }, [load]);

  // 안 끝난 릴리스는 화면이 새로 고쳐질 때마다, 끝난 릴리스는 집계가 바뀐 때(마지막 job 이 끝난 순간)만 다시 읽는다.
  // 받은 뒤에 바꿔 끼우므로 깜빡이지 않는다.
  const live = run.done_at === null;
  const sig = `${JSON.stringify(run.counts)}|${run.done_at}|${live ? tick : 0}`;
  const firstSig = useRef(sig);
  useEffect(() => {
    if (firstSig.current === sig) return;
    firstSig.current = sig;
    void load(true);
  }, [sig, load]);

  const toggleLog = (id: number) =>
    setOpenLogs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const th = { padding: "6px 12px", textAlign: "left" as const, fontWeight: 600, color: c.textMuted, fontSize: theme.fontSize.sm, whiteSpace: "nowrap" as const };
  const td = { padding: "6px 12px", textAlign: "left" as const, whiteSpace: "nowrap" as const, verticalAlign: "top" as const };

  return (
    <div style={{ padding: "8px 12px 12px 44px", background: c.pageBackground, textAlign: "left", overflowX: "auto" }}>
      {error && (
        <span role="alert" style={{ color: c.danger, fontSize: theme.fontSize.sm }}>
          {error}
        </span>
      )}
      {jobs === null && !error && <span style={{ color: c.textMuted, fontSize: theme.fontSize.sm }}>불러오는 중...</span>}
      {jobs !== null && jobs.length === 0 && <span style={{ color: c.textMuted, fontSize: theme.fontSize.sm }}>다시 빌드된 프로젝트가 없습니다.</span>}
      {jobs !== null && jobs.length > 0 && (
        <table aria-label={`${run.project_name} 릴리스로 다시 빌드된 프로젝트`} style={{ width: "100%", borderCollapse: "collapse", fontSize: theme.fontSize.base, color: c.text }}>
          <thead>
            <tr>
              <th style={th}>순서</th>
              <th style={th}>프로젝트</th>
              <th style={th}>상태</th>
              <th style={th}>새 버전</th>
              <th style={th}>걸린 시간</th>
              <th style={{ ...th, width: "100%" }}>실패 사유</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((j, i) => {
              const open = openLogs.has(j.id);
              return (
                <Fragment key={j.id}>
                  <tr
                    onClick={j.has_log ? () => toggleLog(j.id) : undefined}
                    style={{ borderTop: `1px solid ${c.border}`, cursor: j.has_log ? "pointer" : "default" }}
                  >
                    <td style={{ ...td, color: c.textMuted }}>{i + 1}</td>
                    <td style={{ ...td, fontWeight: 600 }}>{j.project_name}</td>
                    <td style={td}>
                      <StatusBadge meta={JOB_STATUS[j.status]} title={JOB_STATUS_TITLE[j.status]} />
                    </td>
                    <td style={{ ...td, fontFamily: "monospace" }}>{j.version ?? "-"}</td>
                    <td style={td}>
                      {j.status === JobStatus.BUILDING ? (
                        <>
                          <Elapsed since={j.started_at ?? j.created_at} /> 째
                        </>
                      ) : (
                        durationText(j.started_at, j.done_at)
                      )}
                    </td>
                    <td style={{ ...td, whiteSpace: "normal" }}>
                      <span style={{ display: "inline-flex", gap: "10px", alignItems: "baseline", flexWrap: "wrap" }}>
                        {j.message ? (
                          <span style={{ color: j.status === JobStatus.FAILED ? c.danger : c.textMuted }}>{j.message}</span>
                        ) : (
                          <span style={{ color: c.textMuted }}>-</span>
                        )}
                        {j.has_log && (
                          <button
                            type="button"
                            aria-expanded={open}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleLog(j.id);
                            }}
                            style={{
                              border: `1px solid ${c.borderStrong}`,
                              background: c.surface,
                              color: c.text,
                              borderRadius: theme.radius.sm,
                              padding: "1px 8px",
                              fontSize: theme.fontSize.sm,
                              fontFamily: theme.fontFamily,
                              cursor: "pointer",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {open ? "로그 닫기" : "로그"}
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                  {open && (
                    <tr>
                      <td colSpan={6} style={{ padding: "0 12px 8px", maxWidth: 0 }}>
                        <JobLog jobId={j.id} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
