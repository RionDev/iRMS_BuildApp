import { DYNAMIC_TITLE, PROJECT_TYPE } from "../constants";
import { StatusBadge } from "./StatusBadge";

/** 프로젝트 유형 알약 (STATIC · DYNAMIC · EXECUTABLE) */
export function TypeBadge({ type }: { type: number }) {
  return <StatusBadge meta={PROJECT_TYPE[type]} title={type === 2 ? DYNAMIC_TITLE : undefined} />;
}
