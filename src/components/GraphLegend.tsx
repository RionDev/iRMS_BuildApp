import { useThemeStore } from "@common/stores/themeStore";
import { JOB_LEGEND_ORDER, JOB_MARK, JOB_STATUS, ORIGIN_LABEL, ORIGIN_MARK, PROJECT_TYPE, PROJECT_TYPE_MARK, type Tone } from "../constants";

/** 그래프 범례 — 상태(색 + 표식) · 유형(글자 + 테두리) · 간선. counts 가 있으면 상태 옆에 개수 */
export function GraphLegend({ counts }: { counts: Record<number, number> }) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const toneColor: Record<Tone, string> = { info: c.primary, warning: c.warning, success: c.success, danger: c.danger, muted: c.textMuted };
  const item = { display: "inline-flex", alignItems: "center", gap: "5px", whiteSpace: "nowrap" as const };
  const sep = <span aria-hidden style={{ width: "1px", alignSelf: "stretch", background: c.border }} />;
  const line = (dashed: boolean) => (
    <svg width="22" height="8" aria-hidden>
      <line x1="0" y1="4" x2="22" y2="4" stroke={c.textMuted} strokeWidth="1.5" strokeDasharray={dashed ? "4 3" : undefined} />
    </svg>
  );
  return (
    <div aria-label="범례" style={{ display: "flex", flexWrap: "wrap", gap: "6px 12px", fontSize: theme.fontSize.sm, color: c.text, alignItems: "center" }}>
      {JOB_LEGEND_ORDER.map((s) => {
        const color = toneColor[JOB_STATUS[s].tone];
        return (
          <span key={s} style={item}>
            <svg width="20" height="14" aria-hidden>
              <rect x="1" y="1" width="18" height="12" rx="2" fill={color} fillOpacity={s === 2 ? 0.55 : 0.22} stroke={color} strokeWidth="1.5" />
              <text x="10" y="11" fontSize="9" fontWeight="700" textAnchor="middle" fill={c.text}>
                {s === 1 ? "1" : JOB_MARK[s]}
              </text>
            </svg>
            {JOB_STATUS[s].label}
            {s === 1 && <span style={{ color: c.textMuted }}>(순번)</span>}
            {counts[s] ? <b style={{ fontWeight: 700 }}>{counts[s]}</b> : null}
          </span>
        );
      })}
      <span style={item}>
        <b>{ORIGIN_MARK}</b> {ORIGIN_LABEL}
      </span>
      {sep}
      {[1, 2, 3].map((t) => (
        <span key={t} style={item} title={PROJECT_TYPE_MARK[t].shape}>
          <svg width="20" height="14" aria-hidden>
            <rect x="1" y="1" width="18" height="12" rx={t === 2 ? 6 : 2} fill="none" stroke={c.borderStrong} strokeWidth="1.5" strokeDasharray={t === 2 ? "3 2" : undefined} />
            {t === 3 && <rect x="1" y="1" width="4" height="12" fill={c.borderStrong} />}
            <text x={t === 3 ? 12 : 10} y="10.5" fontSize="8" fontWeight="700" textAnchor="middle" fill={c.textMuted}>
              {PROJECT_TYPE_MARK[t].letter}
            </text>
          </svg>
          {PROJECT_TYPE[t].label}
        </span>
      ))}
      {sep}
      <span style={item}>{line(false)} 의존 (왼쪽을 오른쪽이 씀)</span>
      <span style={item} title="의존 대상이 DYNAMIC — 이 연결로는 자동으로 다시 빌드되지 않습니다">
        {line(true)} DYNAMIC 연결 (자동 재빌드 안 됨)
      </span>
    </div>
  );
}
