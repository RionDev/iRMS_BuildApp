# iRMS 빌드 App

빌드 앱 — AutoFlow 연쇄 빌드를 의존 관계 맵으로 보기 · 의존 룰 동기화. API 는 BE `build_service`(`/api/build/*`).

## 책임

- 연쇄 빌드(상태 · 의존 관계 맵에 칠한 진행 상황 · 프로젝트별 재빌드 순서 · 기록 · 실패 로그), 룰 동기화(GitLab master 와 비교해 고른 줄 반영), 연쇄 빌드 일시중지 · 정지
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

### 연쇄 빌드 (`pages/RunsPage`) — 관계 맵 한 화면

- 위에서부터 얇은 상태 줄 한 줄(`panels/ControlPanel` — 상태 · 빌드 중 1건 · 대기 N개(`panels/QueuePanel`) · 마지막으로 바꾼 사람 · 버튼이 같은 줄) → 관계 맵(`components/RelationMap`, 화면 폭 전체 · 높이 75vh · 최소 560px) → 기록 표. 예전 "의존 관계" 화면은 여기로 합쳤다(`/deps` 는 `/runs` 로 넘기고 `?project` 는 유지)
- 맵은 새 라이브러리 없이 SVG 로 직접 그린다. 층 배치 · 상자 노드는 쓰지 않는다(답답하다는 지적으로 폐기). 배치는 순수 함수 `utils/forceLayout.ts` `layoutMap`: 힘 기반(서로 밀기 · 선은 당기기 · 약한 중심 끌림) + **의존 깊이 쪽 약한 가로 끌림**(아무것도 안 쓰는 프로젝트가 왼쪽, 맨 위에서 쓰는 프로젝트가 오른쪽 — 줄은 세우지 않고 선 교차만 줄인다) + 고정 씨앗(같은 룰이면 항상 같은 모양) + 노드와 이름표 상자가 겹치지 않게 밀어내기. 아무와도 이어지지 않은 프로젝트는 무리 바깥 둘레에 고르게 흩는다. **배치는 룰이 바뀔 때만(`structureKey`) 다시 계산한다** — 자동 새로 고침은 색 · 글자만 바꾸고 배치 · 확대 · 이동은 그대로다. 영역이 배치보다 가로로 길면 가로로만 벌린다(영역 크기가 바뀔 때만). 룰(`GET /projects`)은 화면에 들어올 때 한 번만 읽는다
- **맵은 조용해야 한다**(짙은 바탕에 작은 점): 노드 반지름 6 · 9 · 12 · 15, 노드 안에 글자 · 아이콘을 넣지 않는다. 선은 1px 안팎 — 기본 의존선은 아주 흐린 점선(불투명도 0.2), 연쇄에 걸린 연결만 가는 청록 실선, 선택 강조도 1.5px 를 넘기지 않는다. 화살표 머리 없음. 확대 · 축소해도 노드 · 글씨는 덜 변하게 한다(`nodeScale`)
- 노드 = 룰의 프로젝트. **모양 = 유형**(STATIC 원 · DYNAMIC 마름모 · EXECUTABLE 둥근 사각 — `constants.ts` `PROJECT_TYPE_SHAPE`, 그리는 것은 `components/TypeGlyph` `Shape`), **크기 = 영향**(`rebuild_count` 4단계 — `nodeRadius`), **색 = 연쇄 빌드 상태**(빌드 중 호박색 + 빛 번짐 · 맥박 고리, 대기 차분한 파랑, 성공 초록, 실패 빨강 + 얇은 고리, 건너뜀/빠짐/취소 회색). 연쇄와 상관없는 노드는 가장 작게 + 회색 점선 테두리 + 반투명(칠할 연쇄가 아예 없을 때는 모두 같은 회색으로 크기만 영향대로). 원인 프로젝트는 바깥 고리. 색은 테마 토큰만 `color-mix` 로 섞어 쓴다. 맥박 고리는 `prefers-reduced-motion` 이면 끈다
- 이름표는 노드 아래 11px 굵은 이름, 그 아래 9px 흐린 한마디(`utils/chain.ts` `nodeCaption`: "대기 6" · "빌드 중 31분" · "성공" · "실패"). 연쇄와 상관없는 노드는 한마디를 두지 않고 이름도 흐리게 — 영향 수("다시 빌드 17")는 올리거나 골랐을 때만
- 선 = 의존 대상 → 쓰는 프로젝트. **추이 축소**(`reduceEdges`: a→b→c 가 있으면 a→c 는 안 그림. 실선은 실선만으로 이어진 다른 길이 있을 때만 뺀다)를 거친 직접 연결만 그린다 — 정보 패널의 목록은 BE 가 준 전체 의존 그대로다. 기본은 아주 흐린 점선, 지금 보는 연쇄에 걸린 연결(양쪽이 다 연쇄에 든 실선 연결)은 가는 청록 실선, 의존 대상이 DYNAMIC 인 연결(자동 재빌드 안 됨)은 같은 굵기의 호박색 점선. 룰에 행이 없는 의존 대상은 그리지 않는다
- 조작: 바탕을 끌어 이동, 휠 · 핀치로 확대(`ZOOM_MIN`~`ZOOM_MAX`), 두 번 누르기 · "맞춤" 으로 전체 보기. 사용자가 손대기 전까지만 영역 크기에 맞춰 다시 맞춘다. 노드에 올리면 그 노드와 이웃만 밝게
- 맵 위에 겹쳐 놓는 것: 왼쪽 위 무엇을 보고 있는지(+ "지금 상태로"), 오른쪽 위 상태별 수 · 이름 찾기, 왼쪽 아래 작은 범례(1줄 상태 색 — 지금 보는 연쇄에 실제로 있는 상태만, 2줄 유형 모양 · 선 종류), 오른쪽 아래 "맞춤" · "Full". Full 은 누른 자리에서 Fullscreen API 를 부르고, 거절되면 화면을 덮는 고정 레이어로 대신한다(Esc 로 나감)
- 무엇을 칠할지는 `utils/chain.ts`: 기본은 지금 진행 중인 연쇄(`/runs/current` 의 빌드 중 · 대기 + 진행 중인 trigger 의 `/runs/{id}/jobs` 에서 이미 끝난 것), 기록 표에서 줄을 누르면 그 릴리스의 결과. "지금 상태로" 로 돌아온다
- 룰에서 빠진 프로젝트의 job 은 노드가 없으므로 맵 아래에 "룰에 없어 맵에 없는 프로젝트" 로 적는다
- 노드를 누르면 선택(주소 `?project=<id>`): 다시 빌드되는 쪽(`rebuild_order`) 노드 · 실선 연결을 굵게, 나머지는 흐리게(연쇄에 든 노드는 덜 흐리게) + 프로젝트 정보(`panels/ProjectPanel`, 폭 300px — 목록은 "순번 · 유형 모양 · 이름" 2열, 유형 알약 글자는 쓰지 않는다)가 **맵을 밀어내지 않고 오른쪽에 겹쳐** 뜬다. 패널이 뜨면 맞춤 영역을 패널을 뺀 나머지로 잡고, 사용자가 이미 옮겨 둔 상태면 고른 노드만 보이는 데까지 옆으로 민다. 재빌드 순서는 BE 가 준 그대로 쓴다 — FE 에서 다시 계산하지 않는다(AutoFlow 와 달라지면 안 됨). 빈 곳을 누르면 해제
- 노드는 tab 으로 닿고 Enter 로 고른다(`:focus-visible` 고리). 이름 검색은 맞는 노드만 밝게 두고 Enter 로 첫 번째를 고른다
- 기록 표: **줄을 누르면 맵에 칠하고, 펼침은 왼쪽 ▶ 버튼**(펼치면 `panels/RunJobs`, 실패 job 의 로그는 `panels/JobLog`). 둘을 섞지 않는다
- 자동 새로 고침: 빌드 중이거나 대기열이 있으면 10초, 아니면 30초(`constants` `POLL_*`, `utils/runs.ts` `pollMs`). **`usePagedNav.refresh` 로** 보고 있는 페이지를 기존 줄을 둔 채 바꿔 끼운다 — `deps` 에 reloadKey 를 넣어 reset 시키지 않는다(깜빡임)
- 탭이 가려져 있으면 쉬고 돌아오면 바로 한 번 읽는다. 보이는 탭의 자동 새로 고침은 보통 요청으로 보낸다(`skipAuthRefresh` 를 쓰지 않는다 — access token 이 10분이라 쓰면 켜 둔 현황 화면이 10분 뒤 멈춘다)
- 기록 첫 페이지는 `snapshot_idx` 를 보내지 않는다 — 새로 고칠 때 그 사이 들어온 릴리스가 맨 위에 보이게. 2페이지부터는 규약대로 echo
- 상태를 바꿀 때는 이유 필수(1~255자, 공백만 금지 — BE 와 같게) + 확인 창에 영향을 적는다: 일시중지(새 릴리스는 대기열에 쌓임) / 정지(대기 N개 취소, 새 릴리스 건너뜀, 다시 켜도 따라잡지 않음) / 둘 다 빌드 중인 것은 끝까지, 배포 신호는 계속
- `result=2` 인 줄은 "정지 중이라 건너뜀", `job_count=0` 은 "다시 빌드할 것 없음" — 둘 다 펼칠 수 없다(맵에는 원인 고리만)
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

- 화면마다 `PageShell` 에 `guide={{ id: "build/<화면>", steps }}`(`build/runs@4` · `build/sync`)를 준다. 대상은 `data-guide`(`Card` · `TableBlock` 은 `guide` prop)
- 화면에 기능을 더하면 그 화면 안내 단계도 같이 고친다. 상세: `common/docs/components.md` 1.3
