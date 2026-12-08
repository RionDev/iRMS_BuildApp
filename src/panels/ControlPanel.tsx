import { Button } from "@common/components/Button";
import { useFeatures } from "@common/hooks/useFeatures";
import { useThemeStore } from "@common/stores/themeStore";
import { useState, type ReactNode } from "react";
import { Card } from "../components/Card";
import { ConfirmModal } from "../components/ConfirmModal";
import { StatusBadge } from "../components/StatusBadge";
import { CONTROL_ACTION, CONTROL_MODE, ControlMode, REASON_MAX, type ControlModeValue } from "../constants";
import { BUILD_APP, BuildFeature } from "../features";
import { changeControl } from "../services/buildService";
import type { Control } from "../types/build";
import { InputError } from "../utils/error";

const MODES: ControlModeValue[] = [ControlMode.RUNNING, ControlMode.PAUSED, ControlMode.STOPPED];

/** 그 상태로 바꾸면 무슨 일이 생기는지 (확인 창) */
function Impact({ from, to, waiting }: { from: ControlModeValue; to: ControlModeValue; waiting: number }) {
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
  return (
    <ul style={{ margin: "0 0 12px", paddingLeft: "18px" }}>
      {lines.map((l) => (
        <li key={l}>{l}</li>
      ))}
    </ul>
  );
}

/** 연쇄 빌드 상태(동작 중 · 일시중지 · 정지)와 바꾸는 버튼. 버튼은 control 권한이 있을 때만. */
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

  return (
    <Card guide="runs-control" style={{ padding: "7px 14px", gap: "6px" }}>
      <div style={{ display: "flex", gap: "6px 12px", alignItems: "center", flexWrap: "wrap" }}>
        <b style={{ fontWeight: 700 }}>연쇄 빌드</b>
        {control ? <StatusBadge meta={CONTROL_MODE[control.mode]} /> : <span style={{ color: c.textMuted }}>-</span>}
        {children}
        <span style={{ flex: 1, minWidth: "120px", textAlign: "right", fontSize: theme.fontSize.sm, color: c.textMuted }}>
          {control?.changed_at ? (
            <>
              마지막으로 바꾼 사람 <b style={{ color: c.text, fontWeight: 600 }}>{control.changed_by ?? "-"}</b> · {control.changed_at}
              {control.reason && (
                <>
                  {" "}
                  · 이유: <span style={{ color: c.text }}>{control.reason}</span>
                </>
              )}
            </>
          ) : (
            "바꾼 기록이 없습니다."
          )}
        </span>
        {control && can(BuildFeature.CONTROL) && (
          <span data-guide="runs-control-buttons" style={{ display: "inline-flex", gap: "6px" }}>
            {MODES.filter((m) => m !== control.mode).map((m) => (
              <Button key={m} type="button" variant={m === ControlMode.RUNNING ? "primary" : "secondary"} onClick={() => open(m)} style={{ padding: "4px 12px" }}>
                {CONTROL_ACTION[m]}
              </Button>
            ))}
          </span>
        )}
      </div>
      {control && control.mode !== ControlMode.RUNNING && (
        <span role="status" style={{ fontSize: theme.fontSize.sm, color: control.mode === ControlMode.STOPPED ? c.danger : c.warning }}>
          {control.mode === ControlMode.PAUSED
            ? "일시중지 중 — 새 릴리스는 대기열에 쌓이고, 다시 켜면 이어서 빌드합니다."
            : "정지 중 — 새 릴리스는 건너뜁니다. 다시 켜도 건너뛴 릴리스는 따라잡지 않습니다."}{" "}
          배포 신호는 계속 나갑니다.
        </span>
      )}
      {control && target !== null && (
        <ConfirmModal
          isOpen
          title={`연쇄 빌드 ${CONTROL_ACTION[target]}`}
          confirmLabel={CONTROL_ACTION[target]}
          confirmDisabled={reason.trim() === ""}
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
          <p style={{ margin: "0 0 8px" }}>
            <StatusBadge meta={CONTROL_MODE[control.mode]} /> → <StatusBadge meta={CONTROL_MODE[target]} />
          </p>
          <Impact from={control.mode} to={target} waiting={waitingCount} />
          <label htmlFor="control-reason" style={{ display: "block", marginBottom: "4px" }}>
            이유 (필수 · 다른 사람에게 그대로 보입니다)
          </label>
          <textarea
            id="control-reason"
            value={reason}
            maxLength={REASON_MAX}
            rows={3}
            autoFocus
            onChange={(e) => setReason(e.target.value)}
            placeholder="예: GitLab 러너 점검 (14시까지)"
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "8px",
              resize: "vertical",
              border: `1px solid ${c.border}`,
              borderRadius: theme.radius.sm,
              background: c.surface,
              color: c.text,
              fontFamily: theme.fontFamily,
              fontSize: theme.fontSize.base,
            }}
          />
          <span style={{ fontSize: theme.fontSize.sm, color: c.textMuted }}>
            {reason.length} / {REASON_MAX}
          </span>
        </ConfirmModal>
      )}
    </Card>
  );
}
