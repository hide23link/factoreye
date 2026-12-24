import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { drag, resetGrab } from "../../test/grab";
import { renderWithQueryClient, screen, waitFor, within } from "../../test/test-utils";
import type { WebhookSubscription } from "../../types";
import { WebhookSettingsPanel } from "./WebhookSettingsPanel";

vi.mock("../../lib/api", () => ({
  fetchWebhookSubscriptions: vi.fn(),
  createWebhookSubscription: vi.fn(),
  updateWebhookSubscription: vi.fn(),
  deleteWebhookSubscription: vi.fn(),
}));

import * as api from "../../lib/api";

const webhook: WebhookSubscription = {
  id: "11111111-1111-1111-1111-111111111111",
  eventType: "reading.received",
  url: "https://hooks.example.com/abc",
  enabled: true,
  createdAt: "2026-10-04T00:00:00Z",
  updatedAt: "2026-10-04T00:00:00Z",
};

afterEach(() => {
  resetGrab();
  vi.clearAllMocks();
});

describe("WebhookSettingsPanel", () => {
  it("登録済みのWebhookを一覧表示する", async () => {
    vi.mocked(api.fetchWebhookSubscriptions).mockResolvedValue([webhook]);
    renderWithQueryClient(<WebhookSettingsPanel />);

    expect(await screen.findByText(webhook.url)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "送る" })).toBeChecked();
  });

  it("新規追加フォームでcreateWebhookSubscriptionが呼ばれる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchWebhookSubscriptions).mockResolvedValue([]);
    vi.mocked(api.createWebhookSubscription).mockResolvedValue(webhook);
    renderWithQueryClient(<WebhookSettingsPanel />);

    await user.click(await screen.findByRole("button", { name: "新しい送り先" }));
    await user.type(
      screen.getByPlaceholderText("https://hooks.zapier.com/..."),
      webhook.url,
    );
    await user.click(screen.getByRole("button", { name: "追加" }));

    await waitFor(() =>
      expect(api.createWebhookSubscription).toHaveBeenCalledWith({
        eventType: "reading.received",
        url: webhook.url,
      }),
    );
  });

  it("「止める・送る」の切り替えでupdateWebhookSubscriptionが呼ばれる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchWebhookSubscriptions).mockResolvedValue([webhook]);
    vi.mocked(api.updateWebhookSubscription).mockResolvedValue({
      ...webhook,
      enabled: false,
    });
    renderWithQueryClient(<WebhookSettingsPanel />);

    await user.click(await screen.findByRole("radio", { name: "止める" }));

    await waitFor(() =>
      expect(api.updateWebhookSubscription).toHaveBeenCalledWith(webhook.id, {
        enabled: false,
      }),
    );
  });

  it("削除ボタンでdeleteWebhookSubscriptionが呼ばれる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchWebhookSubscriptions).mockResolvedValue([webhook]);
    vi.mocked(api.deleteWebhookSubscription).mockResolvedValue(undefined);
    renderWithQueryClient(<WebhookSettingsPanel />);

    await user.click(await screen.findByRole("button", { name: "削除" }));
    // 確認の小窓（もう1つの「削除」ボタン）で確定する
    expect(api.deleteWebhookSubscription).not.toHaveBeenCalled();
    const buttons = await screen.findAllByRole("button", { name: "削除" });
    await user.click(buttons[buttons.length - 1]);

    await waitFor(() => expect(api.deleteWebhookSubscription).toHaveBeenCalledWith(webhook.id));
  });
});

describe("WebhookSettingsPanel の削除の確認と失敗", () => {
  it("確認でキャンセルすると削除しない", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchWebhookSubscriptions).mockResolvedValue([webhook]);
    renderWithQueryClient(<WebhookSettingsPanel />);

    await user.click(await screen.findByRole("button", { name: "削除" }));
    await user.click(await screen.findByRole("button", { name: "キャンセル" }));

    expect(api.deleteWebhookSubscription).not.toHaveBeenCalled();
  });

  it("削除に失敗したとき、利用者向けの文言を表示する", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchWebhookSubscriptions).mockResolvedValue([webhook]);
    vi.mocked(api.deleteWebhookSubscription).mockRejectedValue(new Error("network"));
    renderWithQueryClient(<WebhookSettingsPanel />);

    await user.click(await screen.findByRole("button", { name: "削除" }));
    const buttons = await screen.findAllByRole("button", { name: "削除" });
    await user.click(buttons[buttons.length - 1]);

    expect(await screen.findByText(/Webhookの削除に失敗しました/)).toBeInTheDocument();
  });
});

describe("WebhookSettingsPanel のつかむ操作", () => {
  const box = () => within(screen.getByRole("list", { name: "送り先の一覧" })).getByRole("listitem");

  it("「きっかけ」を送り先の箱へ運ぶと、同じ URL に足す", async () => {
    vi.mocked(api.fetchWebhookSubscriptions).mockResolvedValue([webhook]);
    vi.mocked(api.createWebhookSubscription).mockResolvedValue(webhook);
    renderWithQueryClient(<WebhookSettingsPanel />);
    await screen.findByText(webhook.url);

    drag(screen.getByRole("button", { name: "アラームが発生するたび" }), { to: [10, 10], over: box() });

    await waitFor(() =>
      expect(api.createWebhookSubscription).toHaveBeenCalledWith({ eventType: "alarm.triggered", url: webhook.url }),
    );
  });

  it("同じきっかけは、二重に足せない", async () => {
    vi.mocked(api.fetchWebhookSubscriptions).mockResolvedValue([webhook]);
    renderWithQueryClient(<WebhookSettingsPanel />);
    await screen.findByText(webhook.url);

    drag(screen.getByRole("button", { name: "センサー値を受信するたび" }), { to: [10, 10], over: box() });

    expect(api.createWebhookSubscription).not.toHaveBeenCalled();
  });

  it("帯を Delete しても、確認してから削除する", async () => {
    vi.mocked(api.fetchWebhookSubscriptions).mockResolvedValue([webhook]);
    renderWithQueryClient(<WebhookSettingsPanel />);
    const title = await screen.findByText(webhook.url);

    title.closest<HTMLElement>("[data-grab-source]")?.focus();
    await userEvent.keyboard("{Delete}");

    expect(screen.getByRole("dialog")).toHaveTextContent(webhook.url);
    expect(api.deleteWebhookSubscription).not.toHaveBeenCalled();
  });
});
