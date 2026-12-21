import { Chip } from "@common/components/StatusBadge";
import { DYNAMIC_TITLE, PROJECT_TYPE } from "../constants";

/** 프로젝트 유형 회색 꼬리표 (STATIC · DYNAMIC · EXECUTABLE) — 상태가 아니라 분류라 색을 쓰지 않는다 */
export function TypeBadge({ type }: { type: number }) {
  return <Chip title={type === 2 ? DYNAMIC_TITLE : undefined}>{PROJECT_TYPE[type]?.label ?? "?"}</Chip>;
}
