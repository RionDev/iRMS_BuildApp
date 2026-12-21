import type { SidebarItem } from "@common/components/AppLayout";
import { useFeatures } from "@common/hooks/useFeatures";
import { useMemo } from "react";
import { BUILD_APP, BuildFeature } from "./features";

const svg = (children: JSX.Element[]) => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
);

const runsIcon = svg([
  <circle key="a" cx="18" cy="5" r="3" />,
  <circle key="b" cx="6" cy="12" r="3" />,
  <circle key="c" cx="18" cy="19" r="3" />,
  <line key="d" x1="8.59" y1="13.51" x2="15.42" y2="17.49" />,
  <line key="e" x1="15.41" y1="6.51" x2="8.59" y2="10.49" />,
]);
const syncIcon = svg([
  <polyline key="a" points="23 4 23 10 17 10" />,
  <polyline key="b" points="1 20 1 14 7 14" />,
  <path key="c" d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />,
]);

/** 왼쪽 메뉴 — 빌드 현황(연쇄 빌드: view 권한) · 빌드 설정(프로젝트 등록: rule_sync 권한). 머리 띠는 "묶음 › 화면" 으로 보인다 */
export function useBuildNavItems(): SidebarItem[] {
  const { can } = useFeatures(BUILD_APP);
  return useMemo(() => {
    const items: SidebarItem[] = [];
    if (can(BuildFeature.VIEW)) items.push({ label: "빌드 현황", children: [{ label: "연쇄 빌드", to: "/runs", icon: runsIcon }] });
    if (can(BuildFeature.RULE_SYNC)) items.push({ label: "빌드 설정", children: [{ label: "프로젝트 등록", to: "/sync", icon: syncIcon }] });
    return items;
  }, [can]);
}
