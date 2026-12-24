import userEvent from "@testing-library/user-event";
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanup, fireEvent, renderWithQueryClient, screen } from "../test/test-utils";
import { useKioskStore } from "../store/useKioskStore";
import { useUiStore } from "../store/useUiStore";
import { KioskBar } from "./KioskBar";

vi.mock("../lib/api", () => ({
  fetchDashboards: vi.fn(),
}));
import * as api from "../lib/api";

const dashboards = ["a", "b", "c"].map((id) => ({
  id,
  name: `ボード${id}`,
  description: null,
  layoutConfig: {},
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
}));

beforeEach(() => {
  localStorage.clear();
  useKioskStore.setState({ cycleSeconds: 0, cycleExcluded: [] });
  useUiStore.setState({ selectedDashboardId: "a", kiosk: true });
  vi.mocked(api.fetchDashboards).mockResolvedValue(dashboards);
});
afterEach(cleanup);

describe("KioskBar", () => {
  it("表示中のダッシュボード名を出し、サイズ・収め方の操作は無い（並びと大きさは通常と同じ）", async () => {
    renderWithQueryClient(<KioskBar dashboardId="a" onExit={() => {}} onInteract={() => {}} />);

    expect(await screen.findByText("ボードa")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "150%" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "1 画面に収める" })).not.toBeInTheDocument();
  });

  it("「次」で画面表示モードを保ったまま次のダッシュボードへ移る", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<KioskBar dashboardId="a" onExit={() => {}} onInteract={() => {}} />);

    await user.click(await screen.findByRole("button", { name: "次のダッシュボード" }));

    expect(useUiStore.getState()).toMatchObject({ selectedDashboardId: "b", kiosk: true });
  });

  it("自動で切り替える間隔を選ぶと、出さない画面を外せる。設定は端末に保存される", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<KioskBar dashboardId="a" onExit={() => {}} onInteract={() => {}} />);

    // 札を押すたびに、次の間隔になる（オフ → 15秒 → 30秒）
    const dial = await screen.findByRole("spinbutton", { name: "自動で切り替え" });
    await user.click(dial);
    await user.click(dial);
    await user.click(screen.getByRole("button", { name: /ボードc/ }));

    expect(screen.getByRole("button", { name: /ボードc/ })).toHaveAttribute("aria-pressed", "false");
    expect(useKioskStore.getState()).toMatchObject({ cycleSeconds: 30, cycleExcluded: ["c"] });
    expect(JSON.parse(localStorage.getItem("factoreye.kiosk") ?? "{}")).toEqual({ cycleSeconds: 30, cycleExcluded: ["c"] });
  });

  it("終える帯は、押しただけでは終えず、Enter で終える", async () => {
    const onExit = vi.fn();
    const user = userEvent.setup();
    renderWithQueryClient(<KioskBar dashboardId="a" onExit={onExit} onInteract={() => {}} />);
    const pull = screen.getByRole("button", { name: /壁掛けを終える/ });

    fireEvent.click(pull, { detail: 1 });
    expect(onExit).not.toHaveBeenCalled();

    pull.focus();
    await user.keyboard("{Enter}");
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("操作すると onInteract を呼ぶ（バーが隠れるまでの時間を延ばすため）", async () => {
    const onInteract = vi.fn();
    const user = userEvent.setup();
    renderWithQueryClient(<KioskBar dashboardId="a" onExit={() => {}} onInteract={onInteract} />);

    await user.click(await screen.findByRole("button", { name: "次のダッシュボード" }));

    expect(onInteract).toHaveBeenCalled();
  });
});

describe("useKioskStore", () => {
  it("保存された値が壊れていても、既定値で起動する", async () => {
    localStorage.setItem("factoreye.kiosk", JSON.stringify({ cycleSeconds: 7, cycleExcluded: [1, "x"] }));
    vi.resetModules();
    const { useKioskStore: fresh } = await import("../store/useKioskStore");
    act(() => {});
    expect(fresh.getState()).toMatchObject({ cycleSeconds: 0, cycleExcluded: ["x"] });
  });
});
