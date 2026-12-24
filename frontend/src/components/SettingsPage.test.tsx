import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSettingsTabStore } from "../store/useSettingsTabStore";
import { renderWithQueryClient, screen } from "../test/test-utils";
import { SettingsPage } from "./SettingsPage";

vi.mock("../lib/api", () => ({
  fetchSensors: vi.fn(),
  fetchDashboards: vi.fn(),
  fetchAlarms: vi.fn(),
  fetchNotificationSettings: vi.fn(),
  fetchWebhookSubscriptions: vi.fn(),
}));

import * as api from "../lib/api";

beforeEach(() => {
  useSettingsTabStore.setState({ tab: "sensors" });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SettingsPage", () => {
  it("デフォルトはセンサータブを表示する", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([]);

    renderWithQueryClient(<SettingsPage />);

    expect(screen.getByRole("button", { name: "センサー" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "アラームの記録" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "通知" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "外部連携" })).toBeInTheDocument();
  });

  it("「ダッシュボード」タブで、新しいダッシュボードを作る欄が出る", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.fetchDashboards).mockResolvedValue([]);

    renderWithQueryClient(<SettingsPage />);
    await userEvent.click(screen.getByRole("button", { name: "ダッシュボードの管理" }));

    expect(await screen.findByRole("button", { name: "作成" })).toBeInTheDocument();
  });

  it("OSS 版には「受信の設定」タブがある", () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([]);

    renderWithQueryClient(<SettingsPage />);

    expect(screen.getByRole("button", { name: "受信の設定" })).toBeInTheDocument();
  });

  it("アラームタブに切り替えられる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.fetchAlarms).mockResolvedValue({ alarms: [], total: 0 });

    renderWithQueryClient(<SettingsPage />);

    await user.click(screen.getByRole("button", { name: "アラームの記録" }));

    expect(await screen.findByRole("heading", { name: "アラームの記録" })).toBeInTheDocument();
  });

  it("通知タブに切り替えられる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.fetchNotificationSettings).mockResolvedValue({
      discordWebhookUrlCritical: "",
      discordWebhookUrlWarning: "",
      enabled: false,
      criticalRepeatEnabled: false,
      criticalRepeatIntervalMinutes: 60,
    });

    renderWithQueryClient(<SettingsPage />);

    await user.click(screen.getByRole("button", { name: "通知" }));

    // NotificationSettingsPanelが描画されていれば静的テキストが表示される
    expect(await screen.findByText("通知", { selector: "h2" })).toBeInTheDocument();
  });

  it("外部連携タブに切り替えられる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.fetchWebhookSubscriptions).mockResolvedValue([]);

    renderWithQueryClient(<SettingsPage />);

    await user.click(screen.getByRole("button", { name: "外部連携" }));

    // WebhookSettingsPanelが描画されていれば静的見出しが表示される
    expect(await screen.findByText("外部連携", { selector: "h2" })).toBeInTheDocument();
  });
});
