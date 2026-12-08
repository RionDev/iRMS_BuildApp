import { useThemeStore } from "@common/stores/themeStore";
import type { CSSProperties, ReactNode } from "react";

/** 제목 줄이 있는 카드 (surface + border). 표가 아닌 영역을 묶는다. */
export function Card({
  title,
  note,
  right,
  guide,
  style,
  children,
}: {
  title?: string;
  /** 제목 옆 흐린 설명 */
  note?: ReactNode;
  /** 제목 줄 오른쪽 (버튼 등) */
  right?: ReactNode;
  /** 사용 안내 대상 이름 */
  guide?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  return (
    <section
      aria-label={title}
      data-guide={guide}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        padding: "14px 16px",
        background: c.surface,
        border: `1px solid ${c.border}`,
        borderRadius: theme.radius.md,
        boxShadow: theme.shadow.card,
        color: c.text,
        fontSize: theme.fontSize.base,
        minWidth: 0,
        flexShrink: 0,
        ...style,
      }}
    >
      {(title || right) && (
        <div style={{ display: "flex", alignItems: "baseline", gap: "10px", flexWrap: "wrap" }}>
          {title && <h3 style={{ margin: 0, fontSize: theme.fontSize.lg, fontWeight: 700 }}>{title}</h3>}
          {note && <span style={{ fontSize: theme.fontSize.sm, color: c.textMuted, flex: 1, minWidth: "200px" }}>{note}</span>}
          {right && <span style={{ marginLeft: "auto" }}>{right}</span>}
        </div>
      )}
      {children}
    </section>
  );
}
