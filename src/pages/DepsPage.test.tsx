// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as svc from "../services/buildService";
import type { ProjectDetail, ProjectItem, ProjectRef } from "../types/build";
import { DepsPage } from "./DepsPage";

vi.mock("../components/PageShell", () => ({ PageShell: ({ children }: { children: unknown }) => <div>{children as never}</div> }));
vi.mock("../services/buildService");

const ref = (id: number, name: string | null, type = 1): ProjectRef => ({ project_id: id, project_name: name, project_type: type });
const proj = (id: number, name: string, type: number, rebuild: number): ProjectItem => ({
  project_id: id,
  project_name: name,
  project_type: type,
  dependencies: [],
  rebuild_count: rebuild,
  not_rebuilt_count: 0,
});
const details: Record<number, ProjectDetail> = {
  1: {
    project: ref(1, "base"),
    dependencies: [ref(99, null)],
    rebuild_order: [ref(2, "isalens"), ref(3, "npsvc", 3)],
    not_rebuilt: [ref(4, "7zip", 2)],
  },
  2: { project: ref(2, "isalens"), dependencies: [ref(1, "base")], rebuild_order: [], not_rebuilt: [] },
};

beforeEach(() => {
  vi.mocked(svc.listProjects).mockResolvedValue({
    items: [proj(4, "7zip", 2, 0), proj(1, "base", 1, 32), proj(2, "isalens", 1, 19), proj(3, "npsvc", 3, 0)],
    next_cursor: null,
    has_more: false,
    total: 4,
    snapshot_idx: 0,
  });
  vi.mocked(svc.getProject).mockImplementation(async (id) => details[id]);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const renderPage = (path = "/deps") => render(<MemoryRouter initialEntries={[path]}><DepsPage /></MemoryRouter>);

describe("의존 관계", () => {
  it("목록 줄마다 유형과 '다시 빌드 N', 이름 · 유형으로 거른다", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: "프로젝트 목록" });
    await within(list).findByText("base");
    expect(within(list).getByText("다시 빌드 32")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("프로젝트 이름"), { target: { value: "isa" } });
    expect(within(list).queryByText("base")).not.toBeInTheDocument();
    expect(within(list).getByText("isalens")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("프로젝트 이름"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "DYNAMIC" }));
    expect(within(list).getByText("7zip")).toBeInTheDocument();
    expect(within(list).queryByText("base")).not.toBeInTheDocument();
  });

  it("고르면 재빌드 순서(번호) · 자동으로 안 되는 것 · 쓰는 것을 보이고, 이름을 누르면 그 프로젝트로 넘어간다", async () => {
    renderPage();
    fireEvent.click(await screen.findByText("base"));
    const order = within(await screen.findByRole("region", { name: "이 프로젝트가 릴리스되면" }));
    expect(order.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["1isalensSTATIC", "2npsvcEXECUTABLE"]);
    const not = within(screen.getByRole("region", { name: "자동으로 다시 빌드되지 않음" }));
    expect(not.getByText("7zip")).toBeInTheDocument();
    expect(not.getByText(/직접 릴리스해야 합니다/)).toBeInTheDocument();
    // 룰에 없는 의존 대상은 번호로, 누를 수 없다
    const uses = within(screen.getByRole("region", { name: "이 프로젝트가 쓰는 것" }));
    expect(uses.getByRole("button", { name: /#99/ })).toBeDisabled();

    fireEvent.click(order.getByRole("button", { name: /isalens/ }));
    await waitFor(() => expect(svc.getProject).toHaveBeenLastCalledWith(2));
    expect(await screen.findByRole("heading", { name: "isalens" })).toBeInTheDocument();
  });

  it("주소의 project 로 바로 연다", async () => {
    renderPage("/deps?project=2");
    expect(await screen.findByRole("heading", { name: "isalens" })).toBeInTheDocument();
    expect(svc.getProject).toHaveBeenCalledWith(2);
  });
});
