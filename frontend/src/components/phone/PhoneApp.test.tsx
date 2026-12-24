import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useEditorStore } from "../../store/useEditorStore";
import { useUiStore } from "../../store/useUiStore";
import { renderWithQueryClient, screen, waitFor, within } from "../../test/test-utils";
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
  acknowledgeAlarm: vi.fn(),
  fetchNotificationSettings: vi.fn(),
  updateNotificationSettings: vi.fn(),
  saveLineConfig: vi.fn(),
  fetchLatestReadings: vi.fn(),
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

  it("部品を押すと、その部品の画面になり、「この画面から消す」で削除して戻る", async () => {
    vi.mocked(api.deleteWidget).mockResolvedValue(undefined);
    renderWithQueryClient(<PhoneApp />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "警報の一覧を開く" }));
    expect(screen.getByRole("heading", { level: 1, name: "警報の一覧" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /この画面から消す/ }));

    await waitFor(() => expect(api.deleteWidget).toHaveBeenCalledWith("w1"));
    expect(await screen.findByRole("button", { name: "元に戻す" })).toBeInTheDocument();
  });

  it("足す画面で見本を押すと、部品を作る", async () => {
    vi.mocked(api.addWidget).mockResolvedValue({ ...alarmList, id: "w2", type: "DeviceTree", config: {} });
    renderWithQueryClient(<PhoneApp />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "＋ 見たいものを足す" }));
    await user.click(screen.getByRole("button", { name: /アラーム・配置図・機器/ }));
    await user.click(await screen.findByRole("button", { name: "機器のつながり（機器の系統）の見本を開く" }));

    await waitFor(() => expect(api.addWidget).toHaveBeenCalledWith("d1", expect.objectContaining({ type: "DeviceTree" })));
  });

  it("並び替えは、格子の位置として保存する", async () => {
    const second: Widget = { ...alarmList, id: "w2", gridColumn: 5, config: { title: "2 つ目" } };
    vi.mocked(api.fetchDashboard).mockResolvedValue({ ...dashboard, widgets: [alarmList, second] });
    vi.mocked(api.updateWidget).mockImplementation(async () => second);
    renderWithQueryClient(<PhoneApp />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "⇅ 並び替え" }));
    await user.click(await screen.findByRole("button", { name: "2 つ目を上へ" }));

    await waitFor(() => expect(api.updateWidget).toHaveBeenCalledWith("w2", expect.objectContaining({ gridColumn: 1, gridRow: 1 })));
    expect(api.updateWidget).toHaveBeenCalledWith("w1", expect.objectContaining({ gridColumn: 5, gridRow: 1 }));
  });

  it("期間を選ぶと、画面に戻って、その期間になる", async () => {
    renderWithQueryClient(<PhoneApp />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /期間を替える/ }));
    await user.click(screen.getByRole("button", { name: "6時間" }));

    expect(await screen.findByRole("button", { name: /今までの 6時間.*期間を替える/ })).toBeInTheDocument();
  });

  it("アラームの帯から記録を開き、「確認した」で確認する", async () => {
    const alarm = { id: "a1", sensorId: "s1", triggeredAt: "2026-12-24T01:00:00Z", resolvedAt: null, acknowledgedAt: null, acknowledgedBy: null, value: 91, status: "active" as const, thresholdBreached: "max" as const, severity: "critical" as const };
    vi.mocked(api.fetchAlarms).mockResolvedValue({ alarms: [alarm], total: 1 });
    vi.mocked(api.acknowledgeAlarm).mockResolvedValue({ ...alarm, status: "acknowledged" });
    renderWithQueryClient(<PhoneApp />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /危険 1 件.*見て確認/ }));
    await user.click(await screen.findByRole("button", { name: "✓ 確認した" }));

    await waitFor(() => expect(api.acknowledgeAlarm).toHaveBeenCalledWith("a1", "admin"));
  });

  it("設定の「通知」を直して保存する", async () => {
    const settings = { discordWebhookUrlCritical: "", discordWebhookUrlWarning: "", enabled: true, criticalRepeatEnabled: false, criticalRepeatIntervalMinutes: 30 };
    vi.mocked(api.fetchNotificationSettings).mockResolvedValue(settings);
    vi.mocked(api.updateNotificationSettings).mockResolvedValue(settings);
    renderWithQueryClient(<PhoneApp />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("button", { name: /^通知/ }));
    await user.type(await screen.findByRole("textbox", { name: /危険（重故障）の送り先/ }), "https://discord.example/hook");
    await user.click(screen.getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(api.updateNotificationSettings).toHaveBeenCalledWith(expect.objectContaining({ discordWebhookUrlCritical: "https://discord.example/hook" })));
  });

  it("ラインは 4 回に分けて登録し、保存する", async () => {
    vi.mocked(api.saveLineConfig).mockImplementation(async (config) => ({ ...config, revision: 1 }));
    renderWithQueryClient(<PhoneApp />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("button", { name: /^⇉?ライン/ }));
    await user.click(await screen.findByRole("button", { name: "＋ 新しいラインを登録" }));
    expect(await screen.findByRole("heading", { level: 1, name: /1\/4/ })).toBeInTheDocument();
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole("button", { name: "次へ ›" }));
    await user.click(screen.getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(api.saveLineConfig).toHaveBeenCalled());
    expect(vi.mocked(api.saveLineConfig).mock.calls[0][0].definition.lines[0].name).toBe("ライン1");
    expect(await screen.findByRole("heading", { level: 1, name: "ライン" })).toBeInTheDocument();
  });

  it("保存していないラインの入力があるときは、「戻る」で確かめる", async () => {
    renderWithQueryClient(<PhoneApp />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("button", { name: /^⇉?ライン/ }));
    await user.click(await screen.findByRole("button", { name: "＋ 新しいラインを登録" }));
    await user.click(await screen.findByRole("button", { name: "‹ 戻る" }));

    expect(await screen.findByRole("dialog", { name: "変更を破棄しますか" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "破棄する" }));
    expect(await screen.findByRole("heading", { level: 1, name: "ライン" })).toBeInTheDocument();
  });

  it("下のメニューで画面を移る", async () => {
    renderWithQueryClient(<PhoneApp />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "設定" }));

    expect(useUiStore.getState().view).toBe("settings");
  });
});
