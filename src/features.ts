/**
 * 빌드 앱 기능 키 — BE build_service src/features.py 와 같은 값.
 * 관리자가 admin 앱 → 앱 상세 → 기능 권한에서 기능별 최소 등급·허용 팀을 정한다.
 * 화면은 useFeatures(BUILD_APP).can(키) 로 메뉴·버튼을 숨기고, 실제 차단은 BE 가 한다.
 */
export const BUILD_APP = "/build";

export const BuildFeature = {
  /** 연쇄 빌드 조회 — 연쇄 빌드 화면(의존 그래프 · 기록) (처음 권한 Member~) */
  VIEW: "view",
  /** 의존 룰 동기화 — GitLab 과 비교 · 반영 (Lead~) */
  RULE_SYNC: "rule_sync",
  /** 연쇄 빌드 제어 — 동작 중 · 일시중지 · 정지 바꾸기 (Lead~) */
  CONTROL: "control",
} as const;
