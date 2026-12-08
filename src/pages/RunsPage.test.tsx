// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as svc from "../services/buildService";
import type { CurrentRuns, Job, Run } from "../types/build";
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

beforeEach(() => {
  features.keys = ["view", "control"];
  vi.mocked(svc.getCurrent).mockResolvedValue(current());
  vi.mocked(svc.listRuns).mockResolvedValue(
    page([run({}), run({ id: 9, project_name: "zlib", result: 2, job_count: 0, counts: zero, done_at: "2026-12-08 09:00:00" })]),
  );
  vi.mocked(svc.listRunJobs).mockResolvedValue(
    page([job({}), job({ id: 2, project_name: "execlens", status: 4, version: null, message: "master 파이프라인 실패", has_log: true })]),
  );
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const lastRunsCall = () => vi.mocked(svc.listRuns).mock.calls.slice(-1)[0];
const renderPage = () => render(<MemoryRouter><RunsPage /></MemoryRouter>);

describe("연쇄 빌드 현황 — 상태", () => {
  it("상태와 마지막으로 바꾼 사람 · 시각 · 이유를 보인다", async () => {
    vi.mocked(svc.getCurrent).mockResolvedValue(
      current({ control: { mode: 2, reason: "러너 점검", changed_by: "전상연", changed_at: "2026-12-08 09:30:00" } }),
    );
    renderPage();
    expect(await screen.findByText("러너 점검")).toBeInTheDocument();
    expect(screen.getByText("전상연")).toBeInTheDocument();
    expect(screen.getByText(/2026-12-08 09:30:00/)).toBeInTheDocument();
    // 일시중지 상태 → 바꿀 수 있는 것은 다시 켜기 · 정지
    expect(screen.getByRole("button", { name: "다시 켜기" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "정지" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "일시중지" })).not.toBeInTheDocument();
  });

  it("control 권한이 없으면 바꾸는 버튼이 없다", async () => {
    features.keys = ["view"];
    renderPage();
    await screen.findByText("처음 값");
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

  it("빌드 중 1건과 대기열을 순서대로 보인다", async () => {
    vi.mocked(svc.getCurrent).mockResolvedValue(
      current({ building: job({ status: 2, done_at: null }), waiting: [job({ id: 5, status: 1, project_name: "npsvc" })] }),
    );
    renderPage();
    const queue = await screen.findByRole("list", { name: "대기열" });
    expect(within(queue).getByText("npsvc")).toBeInTheDocument();
    expect(screen.getByText("isalens")).toBeInTheDocument();
    expect(screen.queryByText("진행 중인 연쇄 빌드가 없습니다.")).not.toBeInTheDocument();
  });

  it("아무것도 없으면 없다고 말한다", async () => {
    renderPage();
    expect(await screen.findByText("진행 중인 연쇄 빌드가 없습니다.")).toBeInTheDocument();
  });
});

describe("연쇄 빌드 현황 — 기록", () => {
  it("정지 중에 들어온 릴리스는 '정지 중이라 건너뜀' 이고 펼칠 수 없다", async () => {
    renderPage();
    expect(await screen.findByText("정지 중이라 건너뜀")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /zlib 릴리스 펼치기/ })).not.toBeInTheDocument();
  });

  it("줄을 펼치면 다시 빌드된 프로젝트가, 실패한 줄의 '로그' 를 누르면 실패 로그가 나온다", async () => {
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
    fireEvent.click(await screen.findByRole("button", { name: "base 릴리스 펼치기" }));
    expect(await screen.findByText("execlens")).toBeInTheDocument();
    expect(svc.listRunJobs).toHaveBeenCalledWith(10, { background: false });
    fireEvent.click(screen.getByRole("button", { name: "로그" }));
    expect(await screen.findByText("build-windows-x64")).toBeInTheDocument();
    expect(screen.getByLabelText("build-windows-x64 로그 끝")).toHaveTextContent("error C2065");
    expect(screen.getByText("로그가 지워졌습니다.")).toBeInTheDocument();
    expect(svc.getJobLog).toHaveBeenCalledWith(2);
    // GitLab 링크는 두지 않는다
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("AutoFlow 단계 실패는 받은 오류 내용을, GitLab 설정이 없으면 안내를 보인다", async () => {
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
    fireEvent.click(await screen.findByRole("button", { name: "base 릴리스 펼치기" }));
    fireEvent.click(await screen.findByRole("button", { name: "로그" }));
    expect(await screen.findByLabelText("AutoFlow 오류 내용")).toHaveTextContent("merge request cannot be merged");

    vi.mocked(svc.getJobLog).mockResolvedValue({
      kind: "pipeline",
      message: null,
      error_detail: null,
      pipeline_id: 901,
      available: false,
      error: null,
      jobs: [],
    });
    fireEvent.click(screen.getByRole("button", { name: "로그 닫기" }));
    fireEvent.click(screen.getByRole("button", { name: "로그" }));
    expect(await screen.findByText(/GitLab 설정이 없어/)).toBeInTheDocument();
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

describe("연쇄 빌드 현황 — 자동 새로 고침", () => {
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
      expect(last[4]).toEqual({ background: true });
      expect(svc.getCurrent).toHaveBeenLastCalledWith({ background: true });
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
