# iRMS 빌드 App

AutoFlow 연쇄 빌드를 의존 관계 맵으로 보고, 의존 룰을 GitLab 과 맞추는 앱 (경로 `/build/`).
프로젝트가 릴리스되면(master 파이프라인 성공) AutoFlow 가 그 프로젝트를 쓰는 상위 프로젝트를 순서대로 다시 빌드하는데,
그 진행 · 기록 · 실패 로그를 보고, 연쇄 빌드를 일시중지 · 정지하고, 의존 룰(`ruleset_build_project`)을 각 프로젝트 master 의 CMakeLists 와 맞춘다.
API 는 BE `build_service`(`/api/build/*`).

## 화면

| 메뉴 | 경로 | 내용 | 권한 |
| --- | --- | --- | --- |
| 연쇄 빌드 | `/build/runs` | 맨 위 연쇄 빌드 상태(동작 중 · 일시중지 · 정지)와 마지막으로 바꾼 사람 · 시각 · 이유, 바꾸는 버튼(이유 필수, 확인 창에 영향 설명), 지금 빌드 중 1건(얼마나 됐는지) · 대기 수. 가운데 화면 폭 전체의 **관계 맵** — 점이 프로젝트, 선이 의존(직접 연결만). 모양이 유형(원 STATIC · 마름모 DYNAMIC · 둥근 사각 EXECUTABLE), 크기가 영향(릴리스되면 다시 빌드되는 수), 색이 연쇄 빌드 상태(빌드 중 · 대기 · 성공 · 실패 · 건너뜀 · 빠짐 · 취소, 원인은 바깥 고리), 이름 아래 상태 한마디("다음" · "대기 6" · "빌드 중 31분"). 대기는 곧 돌 차례일수록 선명한 파랑. 연쇄에 걸린 연결은 가는 청록 실선, 그 밖은 흐린 점선, 자동 재빌드 안 되는 DYNAMIC 연결은 다른 색 점선. 끌어서 이동 · 휠로 확대 · "맞춤" · "Full"(전체 화면), 범례는 왼쪽 아래. 노드를 누르면 맵 오른쪽에 겹쳐 그 프로젝트의 "릴리스되면 다시 빌드"(AutoFlow 가 도는 순서) · "자동으로 다시 빌드되지 않음" · "쓰는 것" · 그 연쇄에서의 결과와 실패 로그. 이름 검색, 키보드(tab · Enter). 아래 기록 — 한 줄이 릴리스 1건, 줄을 누르면 맵이 그 릴리스의 결과로 칠해지고("지금 상태로"로 돌아옴) ▶ 를 누르면 프로젝트별 상태 · 새 버전 · 걸린 시간 · 실패 사유 · 실패 로그. 진행 중이면 10초, 아니면 30초마다 깜빡임 없이 새로 고침 | 메뉴 `view`, 상태 바꾸기 `control` |
| 룰 동기화 | `/build/sync` | "GitLab 과 비교" → 다른 점 표(추가 · 유형 변경 · 의존 변경 · 삭제 · 확인 필요, 지금 룰과 GitLab 값을 나란히, 의존은 더해지는 것 · 빠지는 것 구분). 골라서 "반영"(확인 창), 결과(반영함 · 반영하지 못한 이유). "확인 필요"는 반영 불가 + 이유. 다른 점이 없으면 "GitLab 과 같습니다" | `rule_sync` |

처음 권한: view Member 이상, rule_sync · control Lead 이상 (관리자 앱 → 앱 상세 → 기능 권한에서 바꾼다).

GitLab 링크는 두지 않는다. 건별 취소 · 재시도 버튼도 없다(멈춘 빌드는 GitLab 에서 푼다).

## 구조

```text
src/
├── features.ts          # 기능 키 (BE build_service features.py 와 같은 값)
├── constants.ts         # 상태값 라벨 · 색, 새로 고침 주기
├── navigation.tsx       # 왼쪽 메뉴 (권한별)
├── routes.tsx · App.tsx
├── types/build.ts       # API 응답 타입
├── services/buildService.ts
├── pages/               # RunsPage(연쇄 빌드 — 관계 맵 한 화면) · SyncPage
├── panels/              # ControlPanel · QueuePanel · ProjectPanel · RunJobs · JobLog
├── components/          # RelationMap(SVG 관계 맵 — 이동 · 확대 · 전체 화면 · 범례) · TypeGlyph(유형 모양) · PageShell · Card · StatusBadge · TypeBadge · Chips · ConfirmModal · Elapsed
├── hooks/useLoadError.ts
└── utils/               # forceLayout(힘 기반 배치 · 추이 축소 · 맞춤/확대) · chain(노드 상태 · 이름표) · time · runs · ruleDiff · projects · error
```

## 개발

```bash
npm install
npm run dev
npm test        # vitest (utils: 맵 배치 · 노드 상태 · 경과 시간 · 상태 라벨 · 기록 요약 · 의존 차이 · 오류 문구 / pages: 화면 두 개)
npm run build   # tsc + vite build
```

기본 포트: 3008, 경로: `/build/`
