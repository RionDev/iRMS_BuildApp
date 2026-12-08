import { PROJECT_TYPE } from "../constants";
import type { ApplyKind, ApplyRequestItem, DiffItem, ProjectRef } from "../types/build";

/** 룰에 행이 없는 의존 대상(project_name null)은 번호로 보인다 */
export function refName(r: ProjectRef): string {
  return r.project_name ?? `#${r.project_id}`;
}

export function typeLabel(projectType: number): string {
  return PROJECT_TYPE[projectType]?.label ?? `유형 ${projectType}`;
}

export interface DepsDiff {
  /** 양쪽에 다 있는 것 (GitLab 순서) */
  kept: ProjectRef[];
  /** GitLab 에만 있는 것 — 반영하면 더해진다 (GitLab 순서) */
  added: ProjectRef[];
  /** 지금 룰에만 있는 것 — 반영하면 빠진다 (지금 룰 순서) */
  removed: ProjectRef[];
}

/** 의존 목록 비교. 순서는 보지 않고 project_id 묶음으로만 본다 (BE 비교 규칙과 같게) */
export function diffDeps(db: ProjectRef[] | null | undefined, gitlab: ProjectRef[] | null | undefined): DepsDiff {
  const dbList = db ?? [];
  const glList = gitlab ?? [];
  const dbIds = new Set(dbList.map((r) => r.project_id));
  const glIds = new Set(glList.map((r) => r.project_id));
  return {
    kept: glList.filter((r) => dbIds.has(r.project_id)),
    added: glList.filter((r) => !dbIds.has(r.project_id)),
    removed: dbList.filter((r) => !glIds.has(r.project_id)),
  };
}

/** 반영할 수 있는 줄인지 — 확인 필요(check)와 applicable=false 는 못 고른다 */
export function isSelectable(item: Pick<DiffItem, "kind" | "applicable">): boolean {
  return item.applicable && item.kind !== "check";
}

/** 체크 상태 키 — 한 프로젝트에 줄은 하나지만 종류가 바뀌면 다른 줄로 본다 */
export function itemKey(item: Pick<DiffItem, "project_id" | "kind">): string {
  return `${item.project_id}:${item.kind}`;
}

/** 고른 줄 → POST /sync/apply 본문 */
export function toApplyItems(items: DiffItem[], selected: ReadonlySet<string>): ApplyRequestItem[] {
  return items
    .filter((i) => isSelectable(i) && selected.has(itemKey(i)))
    .map((i) => ({ project_id: i.project_id, kind: i.kind as ApplyKind }));
}

function depsChangeText(d: DepsDiff): string {
  const parts: string[] = [];
  if (d.added.length > 0) parts.push(`더함 ${d.added.map(refName).join(", ")}`);
  if (d.removed.length > 0) parts.push(`뺌 ${d.removed.map(refName).join(", ")}`);
  return parts.join(" / ");
}

/** 반영하면 무엇이 바뀌는지 한 줄 (확인 창) */
export function changeText(item: DiffItem): string {
  switch (item.kind) {
    case "add": {
      const g = item.gitlab;
      if (!g) return "새로 등록";
      const deps = g.dependencies.length > 0 ? `의존 ${g.dependencies.map(refName).join(", ")}` : "의존 없음";
      return `새로 등록 — ${typeLabel(g.project_type)}, ${deps}`;
    }
    case "type": {
      const from = item.db ? typeLabel(item.db.project_type) : "?";
      const to = item.gitlab ? typeLabel(item.gitlab.project_type) : "?";
      const deps = depsChangeText(diffDeps(item.db?.dependencies, item.gitlab?.dependencies));
      return `유형 ${from} → ${to}${deps ? `, 의존 ${deps}` : ""}`;
    }
    case "deps": {
      const deps = depsChangeText(diffDeps(item.db?.dependencies, item.gitlab?.dependencies));
      return deps ? `의존 ${deps}` : "의존 순서만 다름";
    }
    case "delete":
      return "등록 삭제 — GitLab 에 없는 프로젝트";
    case "check":
      return item.reason ?? "확인 필요";
  }
}
