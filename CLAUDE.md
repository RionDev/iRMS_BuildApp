# iRMS 빌드 App

빌드 앱 — AutoFlow 연쇄 빌드를 의존 그래프로 보기 · 의존 룰 동기화. API 는 BE `build_service`(`/api/build/*`).

## 책임

- 연쇄 빌드(상태 · 의존 그래프에 칠한 진행 상황 · 프로젝트별 재빌드 순서 · 기록 · 실패 로그), 룰 동기화(GitLab master 와 비교해 고른 줄 반영), 연쇄 빌드 일시중지 · 정지
- 연쇄 빌드 자체는 하지 않는다 — GitLab(master 파이프라인 성공 → 웹훅) → AutoFlow 가 한다. 웹은 AutoFlow 가 남긴 기록(`autoflow_trigger` · `autoflow_job`)을 읽고, 상태(`autoflow_control`)에 행을 더할 뿐이다
- 배포 연결(배포 대상 · 배포 신호)은 업데이트 앱 몫이다. 일시중지 · 정지해도 배포 신호는 멈추지 않는다

## 고유 규칙

- 독립 실행 시 Vite dev server 포트 3008 사용
- 게이트웨이 경로: `/build/`
- 화면 틀은 `components/PageShell`(앱 권한 + 메뉴), 카드는 `components/Card`, 기록 표는 common `usePagedNav`
- 상태값 라벨 · 색은 `src/constants.ts` 한 곳 (숫자 뜻은 iRMS_DB `22-autoflow.sql` · `12-ruleset_build_project.sql` COMMENT). 색은 `StatusBadge` 가 common 테마 토큰으로 바꾼다 — hex 를 쓰지 않는다
- 시각은 BE 가 주는 `YYYY-MM-DD HH:MM:SS`(KST) 문자열. 경과 · 걸린 시간 계산은 `utils/time.ts` 만 쓴다(+09:00 으로 읽음)
- GitLab 링크는 두지 않는다(프로젝트가 비공개라 GitLab 로그인 없이는 안 열림 — 업데이트 앱과 같은 결정). 실패 로그는 BE 가 읽어 온 글로 보여 준다
- "이 빌드 포기" 같은 건별 취소 · 재시도 버튼은 두지 않는다. 멈춘 빌드는 GitLab 에서 푼다
- 룰은 웹에서 손으로 고치지 않는다. 기준은 각 프로젝트 master 의 CMakeLists(Thirdparty 는 GitLab 토픽)이고, 다른 점을 보여 준 뒤 사람이 골라 반영한다. 자동 반영 없음

### 연쇄 빌드 (`pages/RunsPage`) — 의존 그래프 한 화면

- 위에서부터 상태 줄(`panels/ControlPanel` + 그 안에 빌드 중 1건 · 대기 N개 한 줄 `panels/QueuePanel`) → 의존 그래프(`components/DepGraph` + 범례 `components/GraphLegend`)와 오른쪽 프로젝트 정보(`panels/ProjectPanel`) → 기록 표. 예전 "의존 관계" 화면은 여기로 합쳤다(`/deps` 는 `/runs` 로 넘기고 `?project` 는 유지)
- 그래프는 새 라이브러리 없이 SVG 로 직접 그린다. 배치는 순수 함수 `utils/graphLayout.ts`: 층 = 의존 깊이(가장 긴 경로, 왼쪽 → 오른쪽), 층 안 순서 = barycenter 로 교차 줄이기, 아무와도 이어지지 않은 프로젝트는 첫 층 아래쪽. **배치는 룰이 바뀔 때만(`structureKey`) 다시 계산한다** — 자동 새로 고침은 색만 바꾸고 노드 · 스크롤은 그대로다. 룰(`GET /projects`)은 화면에 들어올 때 한 번만 읽는다
- 노드 = 룰의 프로젝트, 간선 = 의존 대상 → 쓰는 프로젝트. 의존 대상이 DYNAMIC 인 간선은 점선(자동 재빌드 안 되는 연결). 룰에 행이 없는 의존 대상은 그리지 않는다
- **노드 색 = 연쇄 빌드 상태, 유형은 색에 기대지 않는다**(글자 S · D · E + 테두리 모양: 각진 실선 / 둥근 점선 / 왼쪽 굵은 띠). 색만으로 구분하지 않게 표식도 찍는다(대기 순번 숫자, ▶ ✓ ✕ » ↷ ⊘, 원인 ★ — `constants.ts` `JOB_MARK` · `ORIGIN_MARK`). 빌드 중은 은은하게 깜빡이고 `prefers-reduced-motion` 이면 멈춘다
- 무엇을 칠할지는 `utils/chain.ts`: 기본은 지금 진행 중인 연쇄(`/runs/current` 의 빌드 중 · 대기 + 진행 중인 trigger 의 `/runs/{id}/jobs` 에서 이미 끝난 것), 기록 표에서 줄을 누르면 그 릴리스의 결과. "지금 상태로" 로 돌아온다. 그래프 위 한 줄이 무엇을 보고 있는지 말한다
- 룰에서 빠진 프로젝트의 job 은 노드가 없으므로 그래프 아래에 "룰에 없어 그래프에 없는 프로젝트" 로 적는다
- 노드를 누르면 선택(주소 `?project=<id>`): 다시 빌드되는 쪽(`rebuild_order`) 노드 · 실선 간선을 굵게, 직접 쓰는 것은 다른 굵기, 나머지는 흐리게(연쇄에 든 노드는 덜 흐리게). 재빌드 순서는 BE 가 준 그대로 쓴다 — FE 에서 다시 계산하지 않는다(AutoFlow 와 달라지면 안 됨). 빈 곳을 누르면 해제
- 노드는 tab 으로 닿고 Enter 로 고른다(`:focus-visible` 테두리). 이름 검색은 맞는 노드만 밝게 두고 Enter 로 첫 번째를 고른다
- 그래프는 영역 폭에 맞춰 층 간격만 조절하고(`fitGapX`), 모자라면 그 영역 안에서만 스크롤한다(페이지 가로 스크롤 금지). 좁으면 프로젝트 정보가 그래프 아래로 내려간다
- 기록 표: **줄을 누르면 그래프에 칠하고, 펼침은 왼쪽 ▶ 버튼**(펼치면 `panels/RunJobs`, 실패 job 의 로그는 `panels/JobLog`). 둘을 섞지 않는다
- 자동 새로 고침: 빌드 중이거나 대기열이 있으면 10초, 아니면 30초(`constants` `POLL_*`, `utils/runs.ts` `pollMs`). **`usePagedNav.refresh` 로** 보고 있는 페이지를 기존 줄을 둔 채 바꿔 끼운다 — `deps` 에 reloadKey 를 넣어 reset 시키지 않는다(깜빡임)
- 탭이 가려져 있으면 쉬고 돌아오면 바로 한 번 읽는다. 보이는 탭의 자동 새로 고침은 보통 요청으로 보낸다(`skipAuthRefresh` 를 쓰지 않는다 — access token 이 10분이라 쓰면 켜 둔 현황 화면이 10분 뒤 멈춘다)
- 기록 첫 페이지는 `snapshot_idx` 를 보내지 않는다 — 새로 고칠 때 그 사이 들어온 릴리스가 맨 위에 보이게. 2페이지부터는 규약대로 echo
- 상태를 바꿀 때는 이유 필수(1~255자, 공백만 금지 — BE 와 같게) + 확인 창에 영향을 적는다: 일시중지(새 릴리스는 대기열에 쌓임) / 정지(대기 N개 취소, 새 릴리스 건너뜀, 다시 켜도 따라잡지 않음) / 둘 다 빌드 중인 것은 끝까지, 배포 신호는 계속
- `result=2` 인 줄은 "정지 중이라 건너뜀", `job_count=0` 은 "다시 빌드할 것 없음" — 둘 다 펼칠 수 없다(그래프에는 원인 표식만)
- 실패 로그: `kind=autoflow` 는 AutoFlow 오류 내용, `pipeline` 은 실패 job 이름 · stage · 로그 끝(고정폭 · 스크롤 · 줄바꿈 유지), `log_missing` 은 "로그가 지워졌습니다", `available=false` 는 GitLab 설정 없음 안내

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
  - `view` 연쇄 빌드 메뉴, `rule_sync` 룰 동기화 메뉴, `control` 상태 바꾸는 버튼
- FE 는 숨기기만 한다. 실제 차단은 BE `feature_dependency` 가 JWT·API 키 모두 같은 규칙으로 한다 (403). 상세: `common/docs/auth.md` "useFeatures"

## 사용 안내 (필수)

- 화면마다 `PageShell` 에 `guide={{ id: "build/<화면>", steps }}`(`build/runs@2` · `build/sync`)를 준다. 대상은 `data-guide`(`Card` · `TableBlock` 은 `guide` prop)
- 화면에 기능을 더하면 그 화면 안내 단계도 같이 고친다. 상세: `common/docs/components.md` 1.3
