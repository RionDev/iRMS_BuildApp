// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as svc from "../services/buildService";
import type { DiffItem, ProjectRef, SyncDiff } from "../types/build";
import { SyncPage } from "./SyncPage";

vi.mock("@common/hooks/useFeatures", () => ({ useFeatures: () => ({ can: () => true, loaded: true, features: [] }) }));
vi.mock("../components/PageShell", () => ({ PageShell: ({ children }: { children: unknown }) => <div>{children as never}</div> }));
vi.mock("../services/buildService");

const ref = (id: number, name: string): ProjectRef => ({ project_id: id, project_name: name, project_type: 1 });
const item = (o: Partial<DiffItem>): DiffItem => ({
  project_id: 10,
  project_name: "ixtepe",
  group: "firstparty-library",
  kind: "deps",
  applicable: true,
  reason: null,
  db: { project_type: 1, dependencies: [ref(1, "base"), ref(3, "7zip")] },
  gitlab: { project_type: 1, dependencies: [ref(1, "base"), ref(4, "isalens")] },
  ...o,
});
const diff = (o: Partial<SyncDiff> = {}): SyncDiff => ({
  available: true,
  error: null,
  checked_at: "2026-12-08 10:00:00",
  same: false,
  items: [
    item({}),
    item({ project_id: 11, project_name: "ixtedir", kind: "check", applicable: false, reason: "master 에 CMakeLists.txt 가 없습니다", db: null, gitlab: null }),
  ],
  ...o,
});

beforeEach(() => {
  vi.mocked(svc.getSyncDiff).mockResolvedValue(diff());
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const renderPage = () => render(<MemoryRouter><SyncPage /></MemoryRouter>);

describe("프로젝트 등록", () => {
  it("처음에는 캐시된 비교를 읽고, 'GitLab 과 비교' 는 다시 읽는다(refresh)", async () => {
    renderPage();
    await screen.findByText("ixtepe");
    expect(svc.getSyncDiff).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole("button", { name: "GitLab 과 비교" }));
    await waitFor(() => expect(svc.getSyncDiff).toHaveBeenLastCalledWith(true));
  });

  it("의존은 더해지는 것과 빠지는 것을 구분해 보인다", async () => {
    renderPage();
    expect(await screen.findByText("+ isalens")).toBeInTheDocument();
    expect(screen.getByText("− 7zip")).toBeInTheDocument();
    expect(screen.getAllByText("base")).toHaveLength(2);
  });

  it("확인 필요 줄은 체크할 수 없고 이유를 보인다", async () => {
    renderPage();
    expect(await screen.findByText("master 에 CMakeLists.txt 가 없습니다")).toBeInTheDocument();
    expect(screen.getByLabelText("ixtepe 반영")).toBeInTheDocument();
    expect(screen.queryByLabelText("ixtedir 반영")).not.toBeInTheDocument();
  });

  it("고른 줄만 반영하고, 확인 창에 바뀌는 내용과 AutoFlow 안내를 적고, 결과를 보인다", async () => {
    vi.mocked(svc.applySync).mockResolvedValue({
      applied: [],
      rejected: [{ project_id: 10, project_name: "ixtepe", kind: "deps", reason: "GitLab 값이 바뀌었습니다. 다시 비교해 주세요" }],
    });
    renderPage();
    const apply = await screen.findByRole("button", { name: "반영" });
    expect(apply).toBeDisabled();
    fireEvent.click(screen.getByLabelText("ixtepe 반영"));
    fireEvent.click(screen.getByRole("button", { name: "반영 (1)" }));
    expect(screen.getByText(/의존 더함 isalens \/ 뺌 7zip/)).toBeInTheDocument();
    expect(screen.getByText("AutoFlow 가 다음 릴리스부터 이 내용으로 연쇄 빌드합니다.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "반영" }));
    await waitFor(() => expect(svc.applySync).toHaveBeenCalledWith([{ project_id: 10, kind: "deps" }]));
    expect(await screen.findByText(/GitLab 값이 바뀌었습니다. 다시 비교해 주세요/)).toBeInTheDocument();
    expect(screen.getByText("반영하지 못함 1개")).toBeInTheDocument();
  });

  it("순환 의존(400)은 확인 창 안에 그대로 보인다", async () => {
    const { AxiosError, AxiosHeaders } = await import("axios");
    const config = { headers: new AxiosHeaders() };
    vi.mocked(svc.applySync).mockRejectedValue(
      new AxiosError("x", "ERR", config, null, { status: 400, statusText: "", headers: {}, config, data: { detail: "반영하면 순환 의존이 생깁니다: a → b → a" } }),
    );
    renderPage();
    fireEvent.click(await screen.findByLabelText("ixtepe 반영"));
    fireEvent.click(screen.getByRole("button", { name: "반영 (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "반영" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("반영하면 순환 의존이 생깁니다: a → b → a");
  });

  it("머리 칸으로 반영할 수 있는 줄을 한꺼번에 고르고 푼다 (확인 필요 줄은 자물쇠)", async () => {
    vi.mocked(svc.getSyncDiff).mockResolvedValue(diff({ items: [...diff().items, item({ project_id: 12, project_name: "ixtemod", kind: "add", db: null })] }));
    renderPage();
    await screen.findByText("ixtemod");
    expect(screen.getByRole("img", { name: /반영할 수 없음 — master 에 CMakeLists.txt 가 없습니다/ })).toBeInTheDocument();
    const all = screen.getByLabelText("반영할 수 있는 줄 모두 고르기");
    fireEvent.click(all);
    expect(screen.getByLabelText("ixtepe 반영")).toBeChecked();
    expect(screen.getByLabelText("ixtemod 반영")).toBeChecked();
    expect(screen.getByRole("button", { name: "반영 (2)" })).toBeEnabled();
    fireEvent.click(all);
    expect(screen.getByLabelText("ixtepe 반영")).not.toBeChecked();
    expect(screen.getByText(/저절로 반영되는 것은 없습니다/)).toBeInTheDocument();
  });

  it("비교를 못 읽으면 실패 띠와 다시 시도", async () => {
    vi.mocked(svc.getSyncDiff).mockRejectedValueOnce(new Error("x"));
    renderPage();
    expect(await screen.findByText(/목록을 불러오지 못했습니다/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    await waitFor(() => expect(svc.getSyncDiff).toHaveBeenLastCalledWith(true));
    expect(await screen.findByText("ixtepe")).toBeInTheDocument();
  });

  it("다른 점이 없으면 'GitLab 과 같습니다' 와 마지막 비교 시각", async () => {
    vi.mocked(svc.getSyncDiff).mockResolvedValue(diff({ same: true, items: [] }));
    renderPage();
    expect(await screen.findByText("GitLab 과 같습니다.")).toBeInTheDocument();
    expect(screen.getAllByText(/2026-12-08 10:00:00/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /^반영/ })).not.toBeInTheDocument();
  });

  it("GitLab 설정이 없으면 안내한다", async () => {
    vi.mocked(svc.getSyncDiff).mockResolvedValue(diff({ available: false, checked_at: null, items: [] }));
    renderPage();
    expect(await screen.findByText(/GitLab 설정이 없어 비교할 수 없습니다/)).toBeInTheDocument();
  });
});
