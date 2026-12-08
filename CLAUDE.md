# iRMS 빌드 App

빌드 앱 — AutoFlow 연쇄 빌드 현황 · 의존 관계 조회 · 의존 룰 동기화. API 는 BE `build_service`(`/api/build/*`).

## 책임

- 연쇄 빌드 현황(상태 · 지금 빌드 중 · 대기열 · 기록 · 실패 로그), 의존 관계(재빌드 순서 · 직접 의존), 룰 동기화(GitLab master 와 비교해 고른 줄 반영), 연쇄 빌드 일시중지 · 정지
- 연쇄 빌드 자체는 하지 않는다 — GitLab(master 파이프라인 성공 → 웹훅) → AutoFlow 가 한다. 웹은 AutoFlow 가 남긴 기록(`autoflow_trigger` · `autoflow_job`)을 읽고, 상태(`autoflow_control`)에 행을 더할 뿐이다
- 배포 연결(배포 대상 · 배포 신호)은 업데이트 앱 몫이다. 일시중지 · 정지해도 배포 신호는 멈추지 않는다

## 고유 규칙

- 독립 실행 시 Vite dev server 포트 3008 사용
- 게이트웨이 경로: `/build/`
- 화면 틀은 `components/PageShell`(앱 권한 + 메뉴), 카드는 `components/Card`, 기록 표는 common `usePagedNav`
- 상태값 라벨 · 색은 `src/constants.ts` 한 곳 (숫자 뜻은 iRMS_DB `22-autoflow.sql` · `12-ruleset_build_project.sql` COMMENT). 색은 `StatusBadge` 가 common 테마 토큰으로 바꾼다 — hex 를 쓰지 않는다
- 시각은 BE 가 주는 `YYYY-MM-DD HH:MM:SS`(KST) 문자열. 경과 · 걸린 시간 계산은 `utils/time.ts` 만 쓴다(+09:00 으로 읽음)
- GitLab 링크는 두지 않는다(프로젝트가 비공개라 GitLab 로그인 없이는 안 열림 — 업데이트 앱과 같은 결정). 실패 로그는 BE 가 읽어 온 글로 보여 준다
- 그래프 그림은 두지 않는다 — 47개가 얽힌 그래프는 읽기 어려워 순서 있는 목록으로 보여 준다
- "이 빌드 포기" 같은 건별 취소 · 재시도 버튼은 두지 않는다. 멈춘 빌드는 GitLab 에서 푼다
- 룰은 웹에서 손으로 고치지 않는다. 기준은 각 프로젝트 master 의 CMakeLists(Thirdparty 는 GitLab 토픽)이고, 다른 점을 보여 준 뒤 사람이 골라 반영한다. 자동 반영 없음

### 연쇄 빌드 현황 (`pages/RunsPage`)

- 위에서부터 상태(`panels/ControlPanel`) → 지금 진행 중(`panels/QueuePanel`) → 기록 표. 기록 한 줄 = 릴리스 1건, 펼치면 `panels/RunJobs`, 실패 job 의 로그는 `panels/JobLog`
- 자동 새로 고침: 빌드 중이거나 대기열이 있으면 10초, 아니면 30초(`constants` `POLL_*`, `utils/runs.ts` `pollMs`). **`usePagedNav.refresh` 로** 보고 있는 페이지를 기존 줄을 둔 채 바꿔 끼운다 — `deps` 에 reloadKey 를 넣어 reset 시키지 않는다(깜빡임)
- 타이머가 부른 요청은 `{ background: true }` → apiClient `skipAuthRefresh`(아무도 안 보는 화면이 세션을 계속 늘리지 않게). 탭이 가려져 있으면 쉬고, 돌아오면 바로 한 번 읽는다
- 기록 첫 페이지는 `snapshot_idx` 를 보내지 않는다 — 새로 고칠 때 그 사이 들어온 릴리스가 맨 위에 보이게. 2페이지부터는 규약대로 echo
- 펼친 줄의 job 목록은 그 릴리스가 안 끝났을 때만 새로 고침마다 다시 읽는다
- 상태를 바꿀 때는 이유 필수(1~255자, 공백만 금지 — BE 와 같게) + 확인 창에 영향을 적는다: 일시중지(새 릴리스는 대기열에 쌓임) / 정지(대기 N개 취소, 새 릴리스 건너뜀, 다시 켜도 따라잡지 않음) / 둘 다 빌드 중인 것은 끝까지, 배포 신호는 계속
- `result=2` 인 줄은 "정지 중이라 건너뜀", `job_count=0` 은 "다시 빌드할 것 없음" — 둘 다 펼칠 수 없다
- 실패 로그: `kind=autoflow` 는 AutoFlow 오류 내용, `pipeline` 은 실패 job 이름 · stage · 로그 끝(고정폭 · 스크롤 · 줄바꿈 유지), `log_missing` 은 "로그가 지워졌습니다", `available=false` 는 GitLab 설정 없음 안내

### 의존 관계 (`pages/DepsPage`)

- 왼쪽 목록은 `GET /projects` 한 번(한 페이지)으로 받아 FE 에서 이름 · 유형으로 거른다(`utils/projects.ts`)
- 고른 프로젝트는 주소 `?project=<id>` 에 둔다. 목록의 이름을 누르면 그 프로젝트로 넘어간다. 룰에 행이 없는 의존 대상(`project_name=null`)은 `#id` 로 보이고 누를 수 없다
- 재빌드 순서는 BE 가 준 순서 그대로 번호만 붙인다 — FE 에서 다시 계산하지 않는다(AutoFlow 와 달라지면 안 됨)

### 룰 동기화 (`pages/SyncPage`)

- 들어오면 캐시된 비교(`refresh=0`), "GitLab 과 비교" 는 `refresh=1`. 반영 뒤에도 다시 읽는다
- 의존 차이(더해진 것 · 빠진 것)는 `utils/ruleDiff.ts` `diffDeps` 가 project_id 묶음으로 계산한다(순서 무시 — BE 비교 규칙과 같게)
- `kind=check` 또는 `applicable=false` 줄은 체크할 수 없고 이유만 보인다
- 확인 창에 무엇이 바뀌는지(`changeText`)와 "AutoFlow 가 다음 릴리스부터 이 룰로 연쇄 빌드합니다" 를 적는다. 순환 의존(400)은 확인 창에, 줄별 거부(`rejected`)는 반영 결과에 이유와 함께 보인다
- GitLab 을 읽는 API(비교 · 반영 · 실패 로그)는 `GITLAB_TIMEOUT_MS`(120초)를 준다 — apiClient 기본 10초로는 모자란다

## 앱·기능 권한 (필수)

- 페이지 진입은 `useAppAccess("/build")`, **API 를 부르는 메뉴·버튼은 모두 `useFeatures("/build").can(<기능 키>)` 로 숨긴다**
- 역할(`user.role === ...`)로 직접 분기하지 않는다 — 직위·팀 제한은 관리자가 admin 앱 → 앱 상세 → 기능 권한에서 정한다
- 기능 키는 `src/features.ts` 에 두고 BE 서비스 `src/features.py` 와 같은 값을 쓴다. 새 기능이면 BE 에 먼저 추가한다
  - `view` 연쇄 빌드 현황 · 의존 관계 메뉴, `rule_sync` 룰 동기화 메뉴, `control` 상태 바꾸는 버튼
- FE 는 숨기기만 한다. 실제 차단은 BE `feature_dependency` 가 JWT·API 키 모두 같은 규칙으로 한다 (403). 상세: `common/docs/auth.md` "useFeatures"

## 사용 안내 (필수)

- 화면마다 `PageShell` 에 `guide={{ id: "build/<화면>", steps }}`(`build/runs` · `build/deps` · `build/sync`)를 준다. 대상은 `data-guide`(`Card` · `TableBlock` 은 `guide` prop)
- 화면에 기능을 더하면 그 화면 안내 단계도 같이 고친다. 상세: `common/docs/components.md` 1.3
