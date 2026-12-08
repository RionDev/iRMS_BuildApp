/** 의존 관계 왼쪽 목록 거르기 — 이름 부분 일치(대소문자 무시) + 유형 */
export function filterProjects<T extends { project_name: string; project_type: number }>(
  items: T[],
  name: string,
  type: number | undefined,
): T[] {
  const q = name.trim().toLowerCase();
  return items.filter((p) => (type === undefined || p.project_type === type) && (q === "" || p.project_name.toLowerCase().includes(q)));
}
