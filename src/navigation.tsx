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

const runsIcon = svg([<polyline key="a" points="22 12 18 12 15 21 9 3 6 12 2 12" />]);
const depsIcon = svg([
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

/** 왼쪽 메뉴. 조회(view) 권한으로 두 화면이 보이고, 룰 동기화는 rule_sync 가 있을 때만. */
export function useBuildNavItems(): SidebarItem[] {
  const { can } = useFeatures(BUILD_APP);
  return useMemo(() => {
    const items: SidebarItem[] = [];
    if (can(BuildFeature.VIEW)) {
      items.push({ label: "연쇄 빌드 현황", to: "/runs", icon: runsIcon });
      items.push({ label: "의존 관계", to: "/deps", icon: depsIcon });
    }
    if (can(BuildFeature.RULE_SYNC)) items.push({ label: "룰 동기화", to: "/sync", icon: syncIcon });
    return items;
  }, [can]);
}
