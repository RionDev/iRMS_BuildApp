# iRMS 빌드 App

AutoFlow 연쇄 빌드를 웹에서 보고, 의존 룰을 GitLab 과 맞추는 앱 (경로 `/build/`).
프로젝트가 릴리스되면(master 파이프라인 성공) AutoFlow 가 그 프로젝트를 쓰는 상위 프로젝트를 순서대로 다시 빌드하는데,
그 진행 · 기록 · 실패 로그를 보고, 연쇄 빌드를 일시중지 · 정지하고, 의존 룰(`ruleset_build_project`)을 각 프로젝트 master 의 CMakeLists 와 맞춘다.
API 는 BE `build_service`(`/api/build/*`).

## 화면

| 메뉴 | 경로 | 내용 | 권한 |
| --- | --- | --- | --- |
| 연쇄 빌드 현황 | `/build/runs` | 맨 위 연쇄 빌드 상태(동작 중 · 일시중지 · 정지)와 마지막으로 바꾼 사람 · 시각 · 이유, 바꾸는 버튼(이유 필수, 확인 창에 영향 설명). 그 아래 지금 빌드 중 1건(얼마나 됐는지)과 대기열(빌드할 순서). 그 아래 기록 — 한 줄이 릴리스 1건, 펼치면 다시 빌드된 프로젝트별 상태 · 새 버전 · 걸린 시간 · 실패 사유, 실패한 줄은 실패 로그(AutoFlow 오류 내용 또는 실패 job 이름 · stage · 로그 끝). 원인 프로젝트 · 실패만으로 거르기. 진행 중이면 10초, 아니면 30초마다 깜빡임 없이 새로 고침 | 메뉴 `view`, 상태 바꾸기 `control` |
| 의존 관계 | `/build/deps` | 왼쪽 프로젝트 목록(이름 검색, 유형 거르기, 줄마다 유형 · "다시 빌드 N"). 오른쪽에 고른 프로젝트의 "이 프로젝트가 릴리스되면"(AutoFlow 가 도는 순서), "자동으로 다시 빌드되지 않음"(DYNAMIC 연결 — 인터페이스가 바뀌면 직접 릴리스), "이 프로젝트가 쓰는 것"(직접 의존). 이름을 누르면 그 프로젝트로 이동 | `view` |
| 룰 동기화 | `/build/sync` | "GitLab 과 비교" → 다른 점 표(추가 · 유형 변경 · 의존 변경 · 삭제 · 확인 필요, 지금 룰과 GitLab 값을 나란히, 의존은 더해지는 것 · 빠지는 것 구분). 골라서 "반영"(확인 창), 결과(반영함 · 반영하지 못한 이유). "확인 필요"는 반영 불가 + 이유. 다른 점이 없으면 "GitLab 과 같습니다" | `rule_sync` |

처음 권한: view Member 이상, rule_sync · control Lead 이상 (관리자 앱 → 앱 상세 → 기능 권한에서 바꾼다).

GitLab 링크와 그래프 그림은 두지 않는다. 건별 취소 · 재시도 버튼도 없다(멈춘 빌드는 GitLab 에서 푼다).

## 구조

```text
src/
├── features.ts          # 기능 키 (BE build_service features.py 와 같은 값)
├── constants.ts         # 상태값 라벨 · 색, 새로 고침 주기
├── navigation.tsx       # 왼쪽 메뉴 (권한별)
├── routes.tsx · App.tsx
├── types/build.ts       # API 응답 타입
├── services/buildService.ts
├── pages/               # RunsPage · DepsPage · SyncPage
├── panels/              # ControlPanel · QueuePanel · RunJobs · JobLog (연쇄 빌드 현황 조각)
├── components/          # PageShell · Card · StatusBadge · TypeBadge · Chips · ConfirmModal · Elapsed
├── hooks/useLoadError.ts
└── utils/               # time(경과 · 걸린 시간) · runs(기록 요약 · 주기) · ruleDiff(의존 차이) · projects(거르기) · error
```

## 개발

```bash
npm install
npm run dev
npm test        # vitest (utils: 경과 시간 · 상태 라벨 · 기록 요약 · 의존 차이 · 오류 문구 / pages: 화면 세 개)
npm run build   # tsc + vite build
```

기본 포트: 3008, 경로: `/build/`
