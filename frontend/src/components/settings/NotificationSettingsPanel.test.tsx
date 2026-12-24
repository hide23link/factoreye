import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { drag, resetGrab } from "../../test/grab";
import { renderWithQueryClient, screen, waitFor } from "../../test/test-utils";
import type { NotificationSettings } from "../../types";
import { NotificationSettingsPanel } from "./NotificationSettingsPanel";

vi.mock("../../lib/api", () => ({
  fetchNotificationSettings: vi.fn(),
  updateNotificationSettings: vi.fn(),
}));

import * as api from "../../lib/api";

const settings: NotificationSettings = {
  discordWebhookUrlCritical: "https://discord.com/api/webhooks/critical/xxx",
  discordWebhookUrlWarning: "https://discord.com/api/webhooks/warning/yyy",
  enabled: true,
  criticalRepeatEnabled: true,
  criticalRepeatIntervalMinutes: 15,
};

afterEach(() => {
  resetGrab();
  vi.clearAllMocks();
});

const chip = (name: string | RegExp) => screen.getByRole("button", { name });
const box = (name: string) => screen.getByRole("region", { name: `${name}のとき` });

/** 棚の札を、枠へ運ぶ */
function putChip(name: string | RegExp, target: string) {
  drag(chip(name), { to: [10, 10], over: box(target) });
}

describe("NotificationSettingsPanel", () => {
  it("取得した設定を、札・切り替え・つまみに反映する", async () => {
    vi.mocked(api.fetchNotificationSettings).mockResolvedValue(settings);
    renderWithQueryClient(<NotificationSettingsPanel />);

    expect(await screen.findByRole("button", { name: `Discord: ${settings.discordWebhookUrlCritical}` })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Discord: ${settings.discordWebhookUrlWarning}` })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "知らせる" })).toBeChecked();
    expect(screen.getByRole("spinbutton", { name: "再通知の間隔" })).toHaveAttribute("aria-valuetext", "15分");
  });

  it("札を置いて URL を入れ、「保存」で updateNotificationSettings が呼ばれる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchNotificationSettings).mockResolvedValue({
      discordWebhookUrlCritical: "",
      discordWebhookUrlWarning: "",
      enabled: true,
      criticalRepeatEnabled: false,
      criticalRepeatIntervalMinutes: 30,
    });
    vi.mocked(api.updateNotificationSettings).mockResolvedValue(settings);
    renderWithQueryClient(<NotificationSettingsPanel />);
    await screen.findByRole("button", { name: "Discord" });

    putChip("Discord", "重故障");
    await user.type(screen.getByRole("textbox"), `${settings.discordWebhookUrlCritical}{Enter}`);
    putChip("Discord", "軽故障");
    await user.type(screen.getByRole("textbox"), `${settings.discordWebhookUrlWarning}{Enter}`);
    putChip(/^繰り返し知らせる/, "重故障");
    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() =>
      expect(api.updateNotificationSettings).toHaveBeenCalledWith({
        discordWebhookUrlCritical: settings.discordWebhookUrlCritical,
        discordWebhookUrlWarning: settings.discordWebhookUrlWarning,
        enabled: true,
        criticalRepeatEnabled: true,
        criticalRepeatIntervalMinutes: 30,
      }),
    );
  });

  it("札を Delete で外せる。繰り返しは軽故障に付かない", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchNotificationSettings).mockResolvedValue({ ...settings, criticalRepeatEnabled: false });
    vi.mocked(api.updateNotificationSettings).mockResolvedValue(settings);
    renderWithQueryClient(<NotificationSettingsPanel />);
    const attached = await screen.findByRole("button", { name: `Discord: ${settings.discordWebhookUrlWarning}` });

    attached.focus();
    await user.keyboard("{Delete}");
    putChip(/^繰り返し知らせる/, "軽故障");
    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() =>
      expect(api.updateNotificationSettings).toHaveBeenCalledWith(
        expect.objectContaining({ discordWebhookUrlWarning: "", criticalRepeatEnabled: false }),
      ),
    );
  });
});
