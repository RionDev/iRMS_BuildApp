import type { GuideConfig } from "@common/components/GuideTour";
import { AppLayout } from "@common/components/AppLayout";
import { useAppAccess } from "@common/hooks/useAuth";
import type { ReactNode } from "react";
import { BUILD_APP } from "../features";
import { useBuildNavItems } from "../navigation";

/** 빌드 앱 공통 틀 — 앱 권한 확인 + 왼쪽 메뉴 + 머리 띠 설명 + 세로로 채우는 본문. */
export function PageShell({ title, description, guide, children }: { title: string; description?: string; guide?: GuideConfig; children: ReactNode }) {
  useAppAccess(BUILD_APP);
  const sidebarItems = useBuildNavItems();
  return (
    <AppLayout title={title} description={description} appName="빌드" sidebarItems={sidebarItems} version={__APP_VERSION__} guide={guide}>
      <div style={{ display: "flex", flexDirection: "column", gap: "16px", flex: 1, minHeight: 0 }}>{children}</div>
    </AppLayout>
  );
}
