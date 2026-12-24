import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useEditorStore } from "../../store/useEditorStore";
import { useUiStore } from "../../store/useUiStore";
import { renderWithQueryClient, screen, within } from "../../test/test-utils";
import type { DashboardDetail, Widget } from "../../types";
import { PhoneApp } from "./PhoneApp";

vi.mock("../../lib/api", () => ({
  fetchHealth: vi.fn(),
  fetchDashboard: vi.fn(),
  fetchDashboards: vi.fn(),
  fetchSensors: vi.fn(),
  fetchSensorReadings: vi.fn(),
  fetchSensorReadingsDownsampled: vi.fn(),
  fetchAlarms: vi.fn(),
  fetchLineConfig: vi.fn(),
  addWidget: vi.fn(),
  updateWidget: vi.fn(),
  deleteWidget: vi.fn(),
}));

import * as api from "../../lib/api";

const alarmList: Widget = {
  id: "w1",
  dashboardId: "d1",
  sensorId: null,
  type: "AlarmAlert",
  gridColumn: 1,
  gridRow: 1,
  gridWidth: 4,
  gridHeight: 4,
  config: { title: "警報の一覧" },
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
};
const dashboard: DashboardDetail = {
  id: "d1",
  name: "確認用",
  description: null,
  layoutConfig: {},
  widgets: [alarmList],
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
};
const initialUi = useUiStore.getState();

beforeEach(() => {
  vi.mocked(api.fetchHealth).mockResolvedValue({ status: "ok" } as Awaited<ReturnType<typeof api.fetchHealth>>);
  vi.mocked(api.fetchDashboard).mockResolvedValue(dashboard);
  vi.mocked(api.fetchDashboards).mockResolvedValue([dashboard]);
  vi.mocked(api.fetchSensors).mockResolvedValue([]);
  vi.mocked(api.fetchAlarms).mockResolvedValue({ alarms: [], total: 0 });
  vi.mocked(api.fetchLineConfig).mockResolvedValue({ definition: { lines: [], shifts: [] }, revision: 0 });
});

afterEach(() => {
  vi.clearAllMocks();
  useUiStore.setState(initialUi, true);
  useEditorStore.getState().reset();
  window.history.replaceState(null, "", "/");
});

describe("PhoneApp", () => {
  it("下のメニューと、最後に見た画面の部品を出す", async () => {
    renderWithQueryClient(<PhoneApp />);

    expect(await screen.findByRole("button", { name: "警報の一覧を開く" })).toBeInTheDocument();
    const tabs = screen.getByRole("navigation", { name: "画面の切り替え" });
    for (const name of ["画面", "全体監視", "設定", "使い方"]) expect(within(tabs).getByRole("button", { name })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "＋ 見たいものを足す" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /期間を替える/ })).toBeInTheDocument();
  });

  it("下のメニューで画面を移る", async () => {
    renderWithQueryClient(<PhoneApp />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "設定" }));

    expect(useUiStore.getState().view).toBe("settings");
  });
});
