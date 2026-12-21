import { Button } from "@common/components/Button";
import { ConfirmModal } from "@common/components/ConfirmModal";
import { Icon } from "@common/components/Icon";
import { StatusBadge } from "@common/components/StatusBadge";
import { useFeatures } from "@common/hooks/useFeatures";
import { useThemeStore } from "@common/stores/themeStore";
import { useState, type ReactNode } from "react";
import { CONTROL_ACTION, CONTROL_MODE, ControlMode, REASON_MAX, type ControlModeValue } from "../constants";
import { BUILD_APP, BuildFeature } from "../features";
import { changeControl } from "../services/buildService";
import type { Control } from "../types/build";
import { errorMessage, InputError } from "../utils/error";

const MODES: ControlModeValue[] = [ControlMode.RUNNING, ControlMode.PAUSED, ControlMode.STOPPED];

/** 그 상태로 바꾸면 무슨 일이 생기는지 (확인 창) */
export function impactLines(from: ControlModeValue, to: ControlModeValue, waiting: number): string[] {
  const lines: string[] = [];
  if (to === ControlMode.PAUSED) {
    lines.push("새로 들어오는 릴리스는 대기열에 쌓이기만 하고 빌드하지 않습니다.");
    lines.push("지금 빌드 중인 프로젝트는 끝까지 빌드합니다.");
    lines.push("다시 켜면 쌓인 것부터 이어서 빌드합니다.");
  } else if (to === ControlMode.STOPPED) {
    lines.push(waiting > 0 ? `대기 중인 ${waiting}개가 취소됩니다.` : "대기 중인 프로젝트가 있으면 모두 취소됩니다.");
    lines.push("새로 들어오는 릴리스는 건너뜁니다 (기록에 \"정지 중이라 건너뜀\").");
    lines.push("지금 빌드 중인 프로젝트는 끝까지 빌드합니다.");
    lines.push("다시 켜도 그동안 건너뛴 릴리스를 따라잡지 않습니다.");
  } else if (from === ControlMode.PAUSED) {
    lines.push(waiting > 0 ? `대기열에 쌓인 ${waiting}개부터 이어서 빌드합니다.` : "대기열에 쌓인 것부터 이어서 빌드합니다.");
  } else {
    lines.push("이 뒤에 들어오는 릴리스부터 연쇄 빌드합니다.");
    lines.push("정지 중에 건너뛴 릴리스는 따라잡지 않습니다. 필요하면 그 프로젝트를 다시 릴리스하세요.");
  }
  if (to !== ControlMode.RUNNING) lines.push("배포 신호는 멈추지 않고 계속 나갑니다. 멈추는 것은 연쇄 빌드뿐입니다.");
  return lines;
}

/**
 * 연쇄 빌드 상태 줄 — 한 줄 카드(56px): AutoFlow 상태 · (지금 빌드 중 · 대기) · 마지막 변경 · 단추.
 * 일시중지 · 정지면 그 아래 색 띠로 영향을 알린다. 단추는 control 권한이 있을 때만, 파란 주 단추는 "다시 켜기" 뿐.
 */
export function ControlPanel({
  control,
  waitingCount,
  onChanged,
  children,
}: {
  control: Control | null;
  waitingCount: number;
  /** 바꿨거나(성공) 그 사이 다른 사람이 바꿔서(409) 다시 읽어야 할 때 */
  onChanged: () => void;
  /** 상태 옆에 같은 줄로 붙는 요약 (지금 빌드 중 · 대기 수) */
  children?: ReactNode;
}) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const { can } = useFeatures(BUILD_APP);
  const [target, setTarget] = useState<ControlModeValue | null>(null);
  const [reason, setReason] = useState("");

  const open = (mode: ControlModeValue) => {
    setReason("");
    setTarget(mode);
  };
  const paused = control?.mode === ControlMode.PAUSED;
  const stopped = control?.mode === ControlMode.STOPPED;

  return (
    <section
      aria-label="연쇄 빌드 상태"
      data-guide="runs-control"
      style={{ flexShrink: 0, minWidth: 0, background: c.surface, border: `1px solid ${c.border}`, borderRadius: theme.radius.lg, overflow: "hidden", color: c.text }}
    >
      <div style={{ height: "56px", display: "flex", alignItems: "center", gap: "10px", padding: "0 16px", fontSize: theme.fontSize.base, whiteSpace: "nowrap", minWidth: 0, overflow: "hidden" }}>
        <span style={{ fontSize: theme.fontSize.sm, color: c.textMuted }}>AutoFlow</span>
        {control ? <StatusBadge meta={CONTROL_MODE[control.mode]} /> : <span style={{ color: c.textMuted }}>-</span>}
        <span aria-hidden style={{ width: "1px", height: "20px", background: c.border, flexShrink: 0 }} />
        {children}
        <span
          title={control?.reason ?? undefined}
          style={{ flex: 1, minWidth: "80px", textAlign: "right", fontSize: theme.fontSize.sm, color: c.textMuted, overflow: "hidden", textOverflow: "ellipsis" }}
        >
          {control?.changed_at ? (
            <>
              마지막 변경 <b style={{ color: c.text, fontWeight: 500 }}>{control.changed_by ?? "-"}</b> · {control.changed_at.slice(0, 16)}
              {control.reason && ` · ${control.reason}`}
            </>
          ) : (
            "바꾼 기록이 없습니다."
          )}
        </span>
        {control && can(BuildFeature.CONTROL) && (
          <span data-guide="runs-control-buttons" style={{ display: "inline-flex", gap: "8px", flexShrink: 0 }}>
            {MODES.filter((m) => m !== control.mode).map((m) => (
              <Button key={m} type="button" variant={m === ControlMode.RUNNING ? "primary" : "secondary"} onClick={() => open(m)}>
                {CONTROL_ACTION[m]}
              </Button>
            ))}
          </span>
        )}
      </div>
      {(paused || stopped) && (
        <div
          role="status"
          style={{
            minHeight: "40px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
            padding: "6px 16px",
            boxSizing: "border-box",
            borderTop: `1px solid ${c.border}`,
            background: stopped ? c.dangerSoft : c.warningSoft,
            color: stopped ? c.dangerSoftText : c.warningSoftText,
            fontSize: theme.fontSize.sm,
          }}
        >
          <Icon name="alert" />
          {paused
            ? "일시중지 중 — 새 릴리스는 대기열에 쌓이고, 다시 켜면 이어서 빌드합니다."
            : "정지 중 — 새 릴리스는 건너뜁니다. 다시 켜도 건너뛴 릴리스는 따라잡지 않습니다."}{" "}
          배포 신호는 계속 나갑니다.
        </div>
      )}
      {control && target !== null && (
        <ConfirmModal
          isOpen
          title={`연쇄 빌드 ${CONTROL_ACTION[target]}`}
          confirmLabel={CONTROL_ACTION[target]}
          danger={target === ControlMode.STOPPED}
          confirmDisabled={reason.trim() === ""}
          formatError={errorMessage}
          onClose={() => setTarget(null)}
          onConfirm={async () => {
            const text = reason.trim();
            if (text === "") throw new InputError("이유를 적어 주세요");
            try {
              await changeControl(target, text);
            } finally {
              // 성공이든 409(그 사이 다른 사람이 바꿈)든 지금 상태를 다시 읽는다
              onChanged();
            }
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "12px" }}>
            <StatusBadge meta={CONTROL_MODE[control.mode]} />
            <span style={{ color: c.textMuted }}>→</span>
            <StatusBadge meta={CONTROL_MODE[target]} />
          </div>
          <ul
            style={{
              margin: "0 0 14px",
              padding: "10px 12px 10px 28px",
              background: c.primarySoft,
              color: c.primarySoftText,
              borderRadius: theme.radius.md,
              fontSize: theme.fontSize.sm,
              lineHeight: 1.7,
            }}
          >
            {impactLines(control.mode, target, waitingCount).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <label htmlFor="control-reason" style={{ display: "block", marginBottom: "4px", fontSize: theme.fontSize.sm, fontWeight: 600 }}>
            이유 <span style={{ color: c.textMuted, fontWeight: 400 }}>필수 · 다른 사람에게 그대로 보입니다</span>
          </label>
          <textarea
            id="control-reason"
            value={reason}
            maxLength={REASON_MAX}
            rows={3}
            onChange={(e) => setReason(e.target.value)}
            placeholder="예: GitLab 러너 점검 (14시까지)"
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "8px 10px",
              resize: "vertical",
              border: `1px solid ${c.border}`,
              borderRadius: theme.radius.md,
              background: c.surface,
              color: c.text,
              fontFamily: theme.fontFamily,
              fontSize: theme.fontSize.base,
            }}
          />
          <span style={{ display: "block", textAlign: "right", fontSize: theme.fontSize.sm, color: c.textMuted }}>
            {reason.trim() === "" ? "이유를 적으면 누를 수 있습니다 · " : ""}
            {reason.length} / {REASON_MAX}
          </span>
        </ConfirmModal>
      )}
    </section>
  );
}
