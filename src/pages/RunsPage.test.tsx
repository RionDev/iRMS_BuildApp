// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as svc from "../services/buildService";
import type { ActivePipeline, CurrentRuns, Job, ProjectItem, Run } from "../types/build";
import { RunsPage } from "./RunsPage";

const features = vi.hoisted(() => ({ keys: ["view", "control"] }));
vi.mock("@common/hooks/useFeatures", () => ({
  useFeatures: () => ({ can: (k: string) => features.keys.includes(k), loaded: true, features: features.keys }),
}));
vi.mock("../components/PageShell", () => ({ PageShell: ({ children }: { children: unknown }) => <div>{children as never}</div> }));
vi.mock("../services/buildService");

const job = (o: Partial<Job>): Job => ({
  id: 1,
  trigger_id: 10,
  trigger_project_name: "base",
  project_id: 100,
  project_name: "isalens",
  status: 3,
  version: "1.0.0.5",
  pipeline_id: 900,
  message: null,
  has_log: false,
  created_at: "2026-12-08 10:00:00",
  started_at: "2026-12-08 10:00:05",
  done_at: "2026-12-08 10:05:05",
  ...o,
});
const zero = { waiting: 0, building: 0, success: 0, failed: 0, skipped: 0, dropped: 0, cancelled: 0 };
const run = (o: Partial<Run>): Run => ({
  id: 10,
  project_id: 1,
  project_name: "base",
  ref: "master",
  result: 1,
  job_count: 2,
  counts: { ...zero, success: 1, failed: 1 },
  created_at: "2026-12-08 10:00:00",
  done_at: "2026-12-08 10:09:00",
  ...o,
});
const page = <T,>(items: T[]) => ({ items, next_cursor: null, has_more: false, total: items.length, snapshot_idx: 0 });
const current = (o: Partial<CurrentRuns> = {}): CurrentRuns => ({
  control: { mode: 1, reason: "처음 값", changed_by: "system", changed_at: "2026-12-01 09:00:00" },
  building: null,
  waiting: [],
  ...o,
});

const pipes = (items: ActivePipeline[]) => ({ available: true, error: null, checked_at: "2026-12-08 10:00:00", items });
const pipe = (o: Partial<ActivePipeline>): ActivePipeline => ({ project_id: 1, pipeline_id: 870, ref: "master", status: "running", started_at: "2026-12-08 10:00:00", ...o });

const proj = (id: number, name: string, type: number, deps: number[]): ProjectItem => ({
  project_id: id,
  project_name: name,
  project_type: type,
  dependencies: deps.map((d) => ({ project_id: d, project_name: null, project_type: 1 })),
  rebuild_count: 0,
  not_rebuilt_count: 0,
});
const ref = (id: number, name: string, type = 1) => ({ project_id: id, project_name: name, project_type: type });
const node = (name: string) => screen.findByRole("button", { name: new RegExp(`^${name} · `) });
/** 기록 레일의 항목들 — [0] 은 늘 "지금" */
const railItems = async () => within(await screen.findByRole("list", { name: "연쇄 빌드 기록" })).findAllByRole("button");
const railItem = async (name: string) => (await railItems()).find((b) => b.textContent?.startsWith(name))!;

beforeEach(() => {
  features.keys = ["view", "control"];
  vi.mocked(svc.listProjects).mockResolvedValue(
    page([proj(1, "base", 1, []), proj(100, "isalens", 1, [1]), proj(101, "execlens", 1, [100, 1]), proj(102, "npsvc", 3, [101]), proj(103, "7zip", 2, [])]),
  );
  vi.mocked(svc.getProject).mockResolvedValue({
    project: ref(100, "isalens"),
    dependencies: [ref(1, "base")],
    rebuild_order: [ref(101, "execlens"), ref(102, "npsvc", 3)],
    not_rebuilt: [ref(103, "7zip", 2)],
  });
  vi.mocked(svc.getCurrent).mockResolvedValue(current());
  vi.mocked(svc.getPipelines).mockResolvedValue(pipes([]));
  vi.mocked(svc.listRuns).mockResolvedValue(
    page([run({}), run({ id: 9, project_name: "zlib", result: 2, job_count: 0, counts: zero, done_at: "2026-12-08 09:00:00" })]),
  );
  vi.mocked(svc.listRunJobs).mockResolvedValue(
    page([job({}), job({ id: 2, project_id: 101, project_name: "execlens", status: 4, version: null, message: "master 파이프라인 실패", has_log: true })]),
  );
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const lastRunsCall = () => vi.mocked(svc.listRuns).mock.calls.slice(-1)[0];
const renderPage = (path = "/runs") => render(<MemoryRouter initialEntries={[path]}><RunsPage /></MemoryRouter>);

describe("연쇄 빌드 — 상태", () => {
  it("상태와 마지막으로 바꾼 사람 · 시각 · 이유를 보인다", async () => {
    vi.mocked(svc.getCurrent).mockResolvedValue(
      current({ control: { mode: 2, reason: "러너 점검", changed_by: "전상연", changed_at: "2026-12-08 09:30:00" } }),
    );
    renderPage();
    expect(await screen.findByText(/러너 점검/)).toBeInTheDocument();
    expect(screen.getByText("전상연")).toBeInTheDocument();
    expect(screen.getByText(/2026-12-08 09:30/)).toBeInTheDocument();
    // 일시중지면 상태 줄 아래 색 띠로 영향을 알린다
    expect(screen.getByText(/일시중지 중 — 새 릴리스는 대기열에 쌓이고/)).toBeInTheDocument();
    // 일시중지 상태 → 바꿀 수 있는 것은 다시 켜기 · 정지
    expect(screen.getByRole("button", { name: "다시 켜기" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "정지" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "일시중지" })).not.toBeInTheDocument();
  });

  it("control 권한이 없으면 바꾸는 버튼이 없다", async () => {
    features.keys = ["view"];
    renderPage();
    await screen.findByText(/처음 값/);
    expect(screen.queryByRole("button", { name: "일시중지" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "정지" })).not.toBeInTheDocument();
  });

  it("정지 창은 대기 중인 수와 영향을 적고, 이유를 적어야 누를 수 있다", async () => {
    vi.mocked(svc.getCurrent).mockResolvedValue(
      current({ building: job({ status: 2, done_at: null }), waiting: [job({ id: 5, status: 1 }), job({ id: 6, status: 1, project_name: "npsvc" })] }),
    );
    vi.mocked(svc.changeControl).mockResolvedValue({ mode: 3, reason: "x", changed_by: "나", changed_at: "2026-12-08 11:00:00" });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "정지" }));
    expect(screen.getByText("대기 중인 2개가 취소됩니다.")).toBeInTheDocument();
    expect(screen.getByText(/따라잡지 않습니다/)).toBeInTheDocument();
    expect(screen.getByText(/배포 신호는 멈추지 않고/)).toBeInTheDocument();
    const confirm = screen.getAllByRole("button", { name: "정지" }).slice(-1)[0];
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/이유/), { target: { value: "   " } });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/이유/), { target: { value: " GitLab 점검 " } });
    fireEvent.click(confirm);
    await waitFor(() => expect(svc.changeControl).toHaveBeenCalledWith(3, "GitLab 점검"));
  });

  it("빌드 중 1건과 대기 수를 한 줄로 보인다 (순번은 맵에)", async () => {
    vi.mocked(svc.getCurrent).mockResolvedValue(
      current({ building: job({ status: 2, done_at: null }), waiting: [job({ id: 5, status: 1, project_id: 102, project_name: "npsvc" })] }),
    );
    renderPage();
    const line = await screen.findByRole("status", { name: "지금 진행 중" });
    await within(line).findByText("isalens");
    expect(within(line).getByText("1개")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "대기열" })).not.toBeInTheDocument();
    expect(screen.queryByText("진행 중인 연쇄 빌드가 없습니다.")).not.toBeInTheDocument();
  });

  it("아무것도 없으면 없다고 말한다", async () => {
    renderPage();
    expect(await screen.findByText("진행 중인 연쇄 빌드가 없습니다.")).toBeInTheDocument();
  });
});

describe("연쇄 빌드 — 기록 레일", () => {
  it("맨 위는 '지금', 그 아래 지난 릴리스 — 결과 막대 · 짧은 요약 · 걸린 시간. 딸린 것이 없는 릴리스는 한 줄", async () => {
    renderPage();
    const items = await railItems();
    await waitFor(async () => expect(await railItems()).toHaveLength(3));
    expect(items[0]).toHaveTextContent("지금");
    expect(items[0]).toHaveTextContent("진행 중인 연쇄 빌드 없음");
    expect(items[0]).toHaveAttribute("aria-current", "true");
    const base = await railItem("base");
    expect(base).toHaveTextContent("master");
    expect(base).toHaveTextContent("12-08 10:00");
    expect(base).toHaveTextContent("1 성공 · 1 실패");
    expect(base).toHaveTextContent("9분");
    expect(within(base).getByRole("img", { name: "결과: 성공 1, 실패 1" })).toBeInTheDocument();
    const zlib = await railItem("zlib");
    expect(zlib).toHaveTextContent("정지 중이라 건너뜀");
    expect(within(zlib).queryByRole("img")).not.toBeInTheDocument();
  });

  it("진행 중이면 '지금' 에 원인 · 빌드 중 · 대기 수", async () => {
    vi.mocked(svc.getCurrent).mockResolvedValue(
      current({ building: job({ status: 2, done_at: null }), waiting: [job({ id: 5, status: 1, project_id: 102, project_name: "npsvc" })] }),
    );
    renderPage();
    await waitFor(async () => expect((await railItems())[0]).toHaveTextContent("base 릴리스 진행 중"));
    expect((await railItems())[0]).toHaveTextContent("빌드 중 1 · 대기 1");
  });

  it("항목을 누르면 주소에 run 이 붙고 연쇄 요약이 뜬다. 실패 줄의 '로그 보기' 는 넓은 창으로 열린다", async () => {
    vi.mocked(svc.getJobLog).mockResolvedValue({
      kind: "pipeline",
      message: "master 파이프라인 실패",
      error_detail: null,
      pipeline_id: 901,
      available: true,
      error: null,
      jobs: [
        { id: 1, name: "build-windows-x64", stage: "build", failure_reason: "script_failure", log_tail: "line1\nerror C2065", log_missing: false },
        { id: 2, name: "qc-linux", stage: "qc", failure_reason: null, log_tail: null, log_missing: true },
      ],
    });
    renderPage();
    fireEvent.click(await railItem("base"));
    const jobs = within(await screen.findByRole("list", { name: "base 릴리스로 다시 빌드된 프로젝트" }));
    expect(svc.listRunJobs).toHaveBeenCalledWith(10);
    expect(jobs.getAllByRole("listitem").map((li) => li.textContent)).toEqual([expect.stringContaining("isalens"), expect.stringContaining("execlens")]);
    expect(jobs.getByText("master 파이프라인 실패")).toBeInTheDocument();
    expect(await railItem("base")).toHaveAttribute("aria-current", "true");

    fireEvent.click(jobs.getByRole("button", { name: "execlens 로그 보기" }));
    const dialog = within(await screen.findByRole("dialog", { name: "execlens 실패 로그" }));
    expect(svc.getJobLog).toHaveBeenCalledWith(2);
    expect(await dialog.findByLabelText("build-windows-x64 로그 끝")).toHaveTextContent("error C2065");
    expect(dialog.getByText(/파이프라인 #901/)).toBeInTheDocument();
    // 파이프라인의 실패 job 이 여럿이면 탭으로 골라 본다
    fireEvent.click(dialog.getByRole("tab", { name: "qc-linux" }));
    expect(dialog.getByText("로그가 지워졌습니다.")).toBeInTheDocument();
    // GitLab 링크는 두지 않는다
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    // Esc 로 닫힌다
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("로그 창: AutoFlow 단계 실패는 받은 오류 내용을, GitLab 설정이 없으면 안내를 보인다. 복사는 클립보드로", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    vi.mocked(svc.getJobLog).mockResolvedValue({
      kind: "autoflow",
      message: "머지 실패",
      error_detail: "409 Conflict\nmerge request cannot be merged",
      pipeline_id: null,
      available: true,
      error: null,
      jobs: [],
    });
    renderPage();
    fireEvent.click(await railItem("base"));
    fireEvent.click(await screen.findByRole("button", { name: "execlens 로그 보기" }));
    expect(await screen.findByLabelText("AutoFlow 오류 내용")).toHaveTextContent("merge request cannot be merged");
    fireEvent.click(screen.getByRole("button", { name: "복사" }));
    expect(writeText).toHaveBeenCalledWith("409 Conflict\nmerge request cannot be merged");
    expect(await screen.findByText("복사했습니다")).toBeInTheDocument();

    vi.mocked(svc.getJobLog).mockResolvedValue({
      kind: "pipeline",
      message: null,
      error_detail: null,
      pipeline_id: 901,
      available: false,
      error: null,
      jobs: [],
    });
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    fireEvent.click(screen.getByRole("button", { name: "execlens 로그 보기" }));
    expect(await screen.findByText(/GitLab 설정이 없어/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "복사" })).toBeDisabled();
  });

  it("요약의 줄을 누르면 맵에서 그 프로젝트를 고르고, '← … 릴리스' 로 요약에 돌아온다. 요약은 닫을 수 있고 항목을 다시 누르면 열린다", async () => {
    vi.mocked(svc.getProject).mockResolvedValue({ project: ref(101, "execlens"), dependencies: [], rebuild_order: [], not_rebuilt: [] });
    renderPage();
    fireEvent.click(await railItem("base"));
    const jobs = within(await screen.findByRole("list", { name: "base 릴리스로 다시 빌드된 프로젝트" }));
    fireEvent.click(jobs.getByRole("button", { name: /^2.*execlens/ }));
    expect(await screen.findByRole("heading", { name: "execlens" })).toBeInTheDocument();
    expect(await node("execlens")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "← base 릴리스" }));
    expect(await screen.findByRole("heading", { name: "base 릴리스" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "요약 닫기" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "base 릴리스" })).not.toBeInTheDocument());
    fireEvent.click(await railItem("base"));
    expect(await screen.findByRole("heading", { name: "base 릴리스" })).toBeInTheDocument();
  });

  it("위/아래 화살표로 항목 사이를 옮긴다", async () => {
    renderPage();
    await waitFor(async () => expect(await railItems()).toHaveLength(3));
    const items = await railItems();
    items[0].focus();
    fireEvent.keyDown(items[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(items[1], { key: "ArrowUp" });
    expect(document.activeElement).toBe(items[0]);
  });

  it("거르기: 실패만 · 원인 프로젝트", async () => {
    renderPage();
    await screen.findByText("정지 중이라 건너뜀");
    fireEvent.click(screen.getByLabelText("실패만"));
    await waitFor(() => expect(lastRunsCall()[0]).toEqual({ failed: 1 }));
    const name = screen.getByLabelText("원인 프로젝트");
    fireEvent.change(name, { target: { value: "base" } });
    fireEvent.keyDown(name, { key: "Enter" });
    await waitFor(() => expect(lastRunsCall()[0]).toEqual({ failed: 1, project_name: "base" }));
  });
});

describe("연쇄 빌드 — 관계 맵", () => {
  it("노드는 프로젝트, 색 · 표식은 지금 진행 중인 연쇄의 상태 (빌드 중 · 대기 순번 · 끝난 것 · 원인)", async () => {
    vi.mocked(svc.getCurrent).mockResolvedValue(
      current({
        building: job({ id: 2, project_id: 101, project_name: "execlens", status: 2, done_at: null }),
        waiting: [job({ id: 3, project_id: 102, project_name: "npsvc", status: 1, started_at: null, done_at: null })],
      }),
    );
    vi.mocked(svc.listRunJobs).mockResolvedValue(page([job({ id: 1 }), job({ id: 2, project_id: 101, project_name: "execlens", status: 2 })]));
    renderPage();
    await waitFor(async () => expect(await node("isalens")).toHaveAccessibleName("isalens · STATIC · 성공"));
    expect(await node("execlens")).toHaveAccessibleName("execlens · STATIC · 빌드 중");
    expect(await node("npsvc")).toHaveAccessibleName("npsvc · EXECUTABLE · 대기 1번째");
    expect(await node("base")).toHaveAccessibleName("base · STATIC · 원인(릴리스된 프로젝트)");
    expect(await node("7zip")).toHaveAccessibleName("7zip · DYNAMIC");
    // 진행 중인 릴리스(trigger 10)의 끝난 job 을 읽는다
    expect(svc.listRunJobs).toHaveBeenCalledWith(10);
  });

  it("맵 위에 상태별 수 · 범례가 있고, 이름 아래에 상태 한마디가 붙는다. 아무것도 안 고르면 정보 패널은 없다", async () => {
    vi.mocked(svc.getCurrent).mockResolvedValue(
      current({
        building: job({ id: 2, project_id: 101, project_name: "execlens", status: 2, done_at: null }),
        waiting: [job({ id: 3, project_id: 102, project_name: "npsvc", status: 1, started_at: null, done_at: null })],
      }),
    );
    vi.mocked(svc.listRunJobs).mockResolvedValue(page([job({ id: 1 }), job({ id: 2, project_id: 101, project_name: "execlens", status: 2 })]));
    renderPage();
    await waitFor(async () => expect(await node("isalens")).toHaveAccessibleName("isalens · STATIC · 성공"));
    const counts = within(screen.getByLabelText("상태별 수"));
    expect(counts.getByText("빌드 중")).toBeInTheDocument();
    expect(counts.getByText("대기")).toBeInTheDocument();
    expect(counts.getByText("성공")).toBeInTheDocument();
    expect(within(screen.getByLabelText("범례")).getByText(/DYNAMIC 연결/)).toBeInTheDocument();
    expect(within(await node("npsvc")).getByText("다음")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "선택 해제" })).not.toBeInTheDocument();
  });

  it("이동 · 확대 · 올리기는 다시 그리지 않고 DOM 만 바꾼다 (view 그룹의 transform · 클래스)", async () => {
    renderPage();
    const base = await node("base");
    const svg = screen.getByRole("group", { name: "의존 관계 맵" });
    const view = svg.querySelector(".rm-view")!;
    await waitFor(() => expect(view.getAttribute("transform")).toMatch(/^translate\(.+\) scale\(.+\)$/));
    const before = view.getAttribute("transform");
    // 휠로 확대 → 같은 노드 요소 그대로, transform 만 바뀐다
    fireEvent.wheel(svg, { deltaY: -300, clientX: 100, clientY: 100 });
    await waitFor(() => expect(view.getAttribute("transform")).not.toBe(before));
    expect(await node("base")).toBe(base);
    // 올리면 그 노드와 이웃에만 표시 클래스
    fireEvent.pointerEnter(base);
    expect(view.getAttribute("data-hover")).not.toBeNull();
    expect(base).toHaveClass("rm-hi", "rm-hov");
    expect(view.querySelectorAll(".rm-node.rm-hi").length).toBeGreaterThan(1);
    expect(view.querySelectorAll(".rm-node:not(.rm-hi)").length).toBeGreaterThan(0);
    fireEvent.pointerLeave(base);
    expect(view.getAttribute("data-hover")).toBeNull();
    expect(view.querySelectorAll(".rm-hi").length).toBe(0);
  });

  it("단계 배치: 칸 머리(바탕 · 1단계 …)를 그리고, 범례는 맵 아래 띠에 있다", async () => {
    renderPage();
    await node("base");
    const map = screen.getByRole("group", { name: "의존 관계 맵" });
    expect(map.querySelector("text")?.textContent).toBe("바탕");
    expect(screen.getByText("1단계")).toBeInTheDocument();
    expect(map.querySelector("path.rm-e")).not.toBeNull();
    const legend = screen.getByLabelText("범례");
    expect(legend).toHaveTextContent("모양");
    expect(legend).toHaveTextContent("DYNAMIC 연결 (자동 재빌드 안 됨)");
  });

  it("전체 화면은 Fullscreen 을 못 쓰면 화면을 덮는 레이어로 대신하고 Esc 로 나간다", async () => {
    renderPage();
    await node("base");
    const map = screen.getByRole("group", { name: "의존 관계 맵" }).closest<HTMLElement>("[data-guide='runs-map']")!;
    expect(map.style.position).toBe("relative");
    fireEvent.click(screen.getByRole("button", { name: "전체 화면" }));
    await waitFor(() => expect(map.style.position).toBe("fixed"));
    expect(screen.getByRole("button", { name: /나가기/ })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(map.style.position).toBe("relative"));
  });

  it("기록 항목을 누르면 맵을 그 릴리스의 결과로 칠하고, '지금' 을 누르면 돌아온다", async () => {
    renderPage();
    fireEvent.click(await railItem("base"));
    await waitFor(async () => expect(await node("execlens")).toHaveAccessibleName("execlens · STATIC · 실패"));
    expect(await node("isalens")).toHaveAccessibleName("isalens · STATIC · 성공");
    expect(await node("base")).toHaveAccessibleName("base · STATIC · 원인(릴리스된 프로젝트)");
    fireEvent.click((await railItems())[0]);
    await waitFor(async () => expect(await node("execlens")).toHaveAccessibleName("execlens · STATIC"));
    expect((await railItems())[0]).toHaveAttribute("aria-current", "true");
  });

  it("주소의 run 으로 바로 그 연쇄를 본다 (목록의 다른 쪽에 있어도 job 만으로 칠한다)", async () => {
    vi.mocked(svc.listRuns).mockResolvedValue(page([]));
    renderPage("/runs?run=10");
    await waitFor(async () => expect(await node("execlens")).toHaveAccessibleName("execlens · STATIC · 실패"));
    expect(svc.listRunJobs).toHaveBeenCalledWith(10);
    expect(await node("base")).toHaveAccessibleName("base · STATIC · 원인(릴리스된 프로젝트)");
  });

  it("룰에 없는 프로젝트의 job 은 요약 목록에 '맵에 없음' 으로 나오고 누를 수 없다", async () => {
    vi.mocked(svc.listRunJobs).mockResolvedValue(page([job({}), job({ id: 3, project_id: 555, project_name: "ptnbuild", status: 4 })]));
    renderPage();
    fireEvent.click(await railItem("base"));
    const jobs = within(await screen.findByRole("list", { name: "base 릴리스로 다시 빌드된 프로젝트" }));
    const row = jobs.getByRole("button", { name: /ptnbuild/ });
    expect(row).toHaveTextContent("맵에 없음");
    expect(row).toHaveTextContent("실패");
    expect(row).toBeDisabled();
  });

  it("노드를 누르면 프로젝트 정보가 나오고, 패널의 이름을 누르면 그 노드를 고른다", async () => {
    renderPage();
    fireEvent.click(await node("isalens"));
    await waitFor(() => expect(svc.getProject).toHaveBeenCalledWith(100));
    expect(await screen.findByRole("heading", { name: "isalens" })).toBeInTheDocument();
    const order = within(screen.getByRole("list", { name: "릴리스되면 다시 빌드" }));
    expect(order.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["1STATICexeclens", "2EXECUTABLEnpsvc"]);
    expect(within(screen.getByRole("list", { name: "자동으로 다시 빌드되지 않음" })).getByText("7zip")).toBeInTheDocument();
    expect(screen.getByText(/직접 릴리스해야 합니다/)).toBeInTheDocument();
    expect(await node("isalens")).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(order.getByRole("button", { name: /execlens/ }));
    await waitFor(() => expect(svc.getProject).toHaveBeenLastCalledWith(101));
    fireEvent.click(screen.getByRole("button", { name: "선택 해제" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "isalens" })).not.toBeInTheDocument());
  });

  it("주소의 run · project 로 바로 고르고, 그 연쇄에서 그 프로젝트의 job 을 보이며 로그는 창으로 연다", async () => {
    vi.mocked(svc.getProject).mockResolvedValue({ project: ref(101, "execlens"), dependencies: [], rebuild_order: [], not_rebuilt: [] });
    vi.mocked(svc.getJobLog).mockResolvedValue({ kind: "none", message: null, error_detail: null, pipeline_id: null, available: true, error: null, jobs: [] });
    renderPage("/runs?run=10&project=101");
    expect(await screen.findByRole("heading", { name: "execlens" })).toBeInTheDocument();
    expect(await screen.findByText("master 파이프라인 실패")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "로그 보기" }));
    await waitFor(() => expect(svc.getJobLog).toHaveBeenCalledWith(2));
    expect(await screen.findByText("남아 있는 로그가 없습니다.")).toBeInTheDocument();
  });

  it("연쇄에 들지 않은 프로젝트를 고르면 그렇다고 말한다", async () => {
    vi.mocked(svc.getProject).mockResolvedValue({ project: ref(101, "execlens"), dependencies: [], rebuild_order: [], not_rebuilt: [] });
    renderPage("/runs?project=101");
    expect(await screen.findByRole("heading", { name: "execlens" })).toBeInTheDocument();
    expect(screen.getByText("이 연쇄에 들어 있지 않습니다.")).toBeInTheDocument();
  });

  it("이름을 입력하면 맞는 노드를 알려 주고 Enter 로 고른다. 노드는 키보드(Enter)로도 고른다", async () => {
    renderPage();
    await node("isalens");
    const search = screen.getByLabelText("프로젝트 이름 찾기");
    fireEvent.change(search, { target: { value: "exec" } });
    expect(screen.getByText(/1개 맞음/)).toBeInTheDocument();
    fireEvent.keyDown(search, { key: "Enter" });
    await waitFor(() => expect(svc.getProject).toHaveBeenLastCalledWith(101));
    const n = await node("npsvc");
    expect(n).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(n, { key: "Enter" });
    await waitFor(() => expect(svc.getProject).toHaveBeenLastCalledWith(102));
  });
});

describe("연쇄 빌드 — 자동 새로 고침", () => {
  it("진행 중이면 10초마다, 기존 줄을 둔 채(첫 페이지 · snapshot 없이) 다시 읽는다", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.mocked(svc.getCurrent).mockResolvedValue(current({ building: job({ status: 2, done_at: null }) }));
      renderPage();
      await screen.findByText("정지 중이라 건너뜀");
      const before = vi.mocked(svc.listRuns).mock.calls.length;
      await vi.advanceTimersByTimeAsync(10_000);
      await waitFor(() => expect(vi.mocked(svc.listRuns).mock.calls.length).toBe(before + 1));
      const last = lastRunsCall();
      expect(last[1]).toBeUndefined(); // cursor
      expect(last[2]).toBeUndefined(); // snapshot_idx
      // 룰(맵 배치)은 다시 읽지 않는다
      expect(svc.listProjects).toHaveBeenCalledTimes(1);
      // 다시 읽는 동안에도 줄이 그대로 있다
      expect(screen.getByText("정지 중이라 건너뜀")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("진행 중이 아니면 30초", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPage();
      await screen.findByText("정지 중이라 건너뜀");
      const before = vi.mocked(svc.listRuns).mock.calls.length;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(vi.mocked(svc.listRuns).mock.calls.length).toBe(before);
      await vi.advanceTimersByTimeAsync(20_000);
      await waitFor(() => expect(vi.mocked(svc.listRuns).mock.calls.length).toBe(before + 1));
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("연쇄 빌드 — GitLab 빌드(대기열에 없는 파이프라인)", () => {
  it("연쇄 빌드가 없어도 GitLab 에서 도는 프로젝트를 맵 · 상태 줄에 보인다", async () => {
    vi.mocked(svc.getPipelines).mockResolvedValue(pipes([pipe({}), pipe({ project_id: 102, pipeline_id: 871, ref: "develop", status: "pending", started_at: null })]));
    renderPage();
    const base = await node("base");
    await waitFor(() => expect(base).toHaveAttribute("data-own", "running"));
    expect(base).toHaveAccessibleName(/GitLab 빌드 master 빌드 중/);
    expect(base.textContent).toMatch(/master 빌드 중 \d/);
    expect(await node("npsvc")).toHaveAttribute("data-own", "pending");
    expect((await node("npsvc")).textContent).toContain("develop 빌드 대기");
    expect(await node("isalens")).not.toHaveAttribute("data-own");
    const bar = within(screen.getByRole("status", { name: "지금 진행 중" }));
    expect(bar.getByText("진행 중인 연쇄 빌드가 없습니다.")).toBeInTheDocument();
    expect(within(bar.getByLabelText("GitLab 빌드")).getByText("base")).toBeInTheDocument();
    expect(within(screen.getByLabelText("범례")).getByText(/GitLab 빌드 중/)).toBeInTheDocument();
  });

  it("연쇄 빌드 상태가 있는 프로젝트는 연쇄 상태가 먼저다", async () => {
    vi.mocked(svc.getCurrent).mockResolvedValue(current({ building: job({ status: 2, done_at: null }) }));
    vi.mocked(svc.getPipelines).mockResolvedValue(pipes([pipe({ project_id: 100 })]));
    renderPage();
    const n = await node("isalens");
    await waitFor(() => expect(n).toHaveAttribute("data-status", "2"));
    expect(n).not.toHaveAttribute("data-own");
    expect(screen.queryByLabelText("GitLab 빌드")).not.toBeInTheDocument();
  });

  it("과거 릴리스를 고르면 GitLab 빌드를 칠하지 않고, 프로젝트를 고르면 파이프라인 정보를 보인다", async () => {
    vi.mocked(svc.getPipelines).mockResolvedValue(pipes([pipe({ project_id: 100 })]));
    renderPage("/runs?project=100");
    expect(await screen.findByText("파이프라인 #870")).toBeInTheDocument();
    cleanup();
    renderPage("/runs?run=10");
    const n = await node("isalens");
    await waitFor(() => expect(svc.getPipelines).toHaveBeenCalled());
    expect(n).not.toHaveAttribute("data-own");
  });

  it("GitLab 을 못 읽어도 화면은 그대로 뜬다", async () => {
    vi.mocked(svc.getPipelines).mockRejectedValue(new Error("timeout"));
    renderPage();
    expect(await node("base")).not.toHaveAttribute("data-own");
  });
});
