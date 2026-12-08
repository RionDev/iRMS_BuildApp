import { useThemeStore } from "@common/stores/themeStore";
import type { SVGProps } from "react";
import { PROJECT_TYPE, PROJECT_TYPE_SHAPE, type NodeShape } from "../constants";

/** 유형별 모양 (가운데가 원점). 맵의 노드와 목록의 작은 표식이 같은 모양을 쓴다. */
export function Shape({ shape, r, ...rest }: { shape: NodeShape; r: number } & Omit<SVGProps<SVGElement>, "r">) {
  if (shape === "diamond") {
    const d = r * 1.22;
    return <path d={`M0,${-d} L${d},0 L0,${d} L${-d},0 Z`} strokeLinejoin="round" {...(rest as SVGProps<SVGPathElement>)} />;
  }
  if (shape === "square") {
    const h = r * 0.9;
    return <rect x={-h} y={-h} width={h * 2} height={h * 2} rx={r * 0.3} {...(rest as SVGProps<SVGRectElement>)} />;
  }
  return <circle r={r} {...(rest as SVGProps<SVGCircleElement>)} />;
}

/** 목록에 붙는 작은 유형 표식 — 글자 대신 맵과 같은 모양(원 STATIC · 마름모 DYNAMIC · 둥근 사각 EXECUTABLE). */
export function TypeGlyph({ type, color, size = 10 }: { type: number; color?: string; size?: number }) {
  const { theme } = useThemeStore();
  const meta = PROJECT_TYPE[type];
  const shape = PROJECT_TYPE_SHAPE[type]?.shape ?? "circle";
  return (
    <svg role="img" aria-label={meta?.label ?? "유형 모름"} width={size} height={size} viewBox="-6 -6 12 12" style={{ flexShrink: 0 }}>
      <title>{meta?.label ?? "유형 모름"}</title>
      <Shape shape={shape} r={shape === "diamond" ? 4.4 : 5} fill={color ?? theme.colors.textMuted} />
    </svg>
  );
}
