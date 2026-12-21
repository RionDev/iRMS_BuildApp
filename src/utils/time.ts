/** BE 시각 문자열('YYYY-MM-DD HH:MM:SS', KST) 다루기. */

/** KST 문자열 → epoch ms. 형식이 다르면 null */
export function parseKst(s: string | null | undefined): number | null {
  if (!s) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(s);
  if (!m) return null;
  const t = Date.parse(`${m[1]}T${m[2]}+09:00`);
  return Number.isNaN(t) ? null : t;
}

/** 'YYYY-MM-DD HH:MM:SS' → 'YYYY-MM-DD HH:MM' (기록 · 마지막 변경처럼 해가 바뀌어도 읽혀야 하는 곳) */
export function fullTime(s: string | null | undefined): string {
  return s ? s.slice(0, 16) : "-";
}

/** 'YYYY-MM-DD HH:MM:SS' → 'MM-DD HH:MM' (좁은 칸에서 짧게) */
export function shortTime(s: string | null | undefined): string {
  return s ? s.slice(5, 16) : "-";
}

/** 길이(ms) → '12초' · '3분 12초' · '1시간 5분' · '2일 3시간'. 큰 단위 둘까지만 */
export function spanText(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d > 0) return h > 0 ? `${d}일 ${h}시간` : `${d}일`;
  if (h > 0) return m > 0 ? `${h}시간 ${m}분` : `${h}시간`;
  if (m > 0) return s > 0 ? `${m}분 ${s}초` : `${m}분`;
  return `${s}초`;
}

/** 시작한 뒤 지금까지 얼마나 됐는지. 시각을 못 읽으면 '-' (PC 시계가 느려 음수가 나오면 0초) */
export function elapsedText(startedAt: string | null | undefined, nowMs: number): string {
  const t = parseKst(startedAt);
  return t === null ? "-" : spanText(nowMs - t);
}

/** 시작 ~ 끝 걸린 시간. 둘 중 하나라도 없으면 '-' */
export function durationText(startedAt: string | null | undefined, doneAt: string | null | undefined): string {
  const a = parseKst(startedAt);
  const b = parseKst(doneAt);
  return a === null || b === null ? "-" : spanText(b - a);
}
