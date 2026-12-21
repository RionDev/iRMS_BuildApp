import type { Theme } from "@common/styles/theme";
import { JOB_STATUS, JobStatus, type Tone } from "../constants";

const mix = (a: string, pct: number, b: string) => `color-mix(in srgb, ${a} ${pct}%, ${b})`;

/** 맵 · 기록 레일 · 연쇄 요약이 같이 쓰는 색. 테마 토큰만 섞어 쓴다(hex 금지). */
export interface Palette {
  tone: Record<Tone, string>;
  /** 이 연쇄에 걸린 연결 — 청록 */
  accent: string;
  /** 맵 바탕 — 페이지 배경보다 한 톤 깊다. 레일도 같은 판 위에 놓는다 */
  mapBg: string;
  /** 대기 순번 단계별 색 — 앞(곧 돌 차례)일수록 선명하다 */
  wait: string[];
  /** 연쇄에 든 노드의 둘째 줄 글씨 */
  caption: string;
  /** 원인(릴리스한 프로젝트) 노드 — 어두운 바탕에서는 흰색이 너무 튀어 한 톤 낮춘다 */
  origin: string;
  text: string;
  textMuted: string;
  warning: string;
  ring: string;
}

/** 어두운 바탕에서는 한 톤 밝게, 대기는 화면을 덮지 않게 차분한 파랑 */
export function mapPalette(c: Theme["colors"], isDarkMode: boolean): Palette {
  return {
    tone: {
      info: mix(c.primaryHover, isDarkMode ? 62 : 55, c.textMuted),
      warning: c.warning,
      success: isDarkMode ? mix(c.success, 78, c.text) : c.success,
      danger: isDarkMode ? mix(c.danger, 80, c.text) : c.danger,
      muted: c.textMuted,
    },
    accent: isDarkMode ? mix(c.success, 55, c.primaryHover) : mix(c.success, 60, c.primary),
    mapBg: isDarkMode ? mix(c.pageBackground, 50, c.sidebarBackground) : mix(c.pageBackground, 70, c.surface),
    wait: isDarkMode
      ? [mix(c.primaryHover, 62, c.text), c.primaryHover, mix(c.primaryHover, 76, c.pageBackground), mix(c.primaryHover, 58, c.pageBackground), mix(c.primaryHover, 44, c.pageBackground)]
      : [c.primaryHover, c.primary, mix(c.primary, 74, c.pageBackground), mix(c.primary, 56, c.pageBackground), mix(c.primary, 42, c.pageBackground)],
    caption: mix(c.text, isDarkMode ? 45 : 55, c.textMuted),
    origin: isDarkMode ? mix(c.text, 72, c.textMuted) : c.text,
    text: c.text,
    textMuted: c.textMuted,
    warning: c.warning,
    ring: c.primaryHover,
  };
}

/** job 상태 → 색 (맵의 노드 색과 같다. 대기는 순번을 모를 때의 가운데 파랑) */
export function statusColor(pal: Palette, status: number): string {
  if (status === JobStatus.WAITING) return pal.wait[1];
  const meta = JOB_STATUS[status];
  return meta ? pal.tone[meta.tone] : pal.textMuted;
}
