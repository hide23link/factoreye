/**
 * SaaS 版（VITE_AUTH_MODE=multi_tenant）のスマホの画面: OSS 版だけの項目を出さず、ログアウトとログイン端末を出す。
 */
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "../../store/useAuthStore";
import { useUiStore } from "../../store/useUiStore";
import { renderWithQueryClient, screen, waitFor } from "../../test/test-utils";
import type { MeResponse } from "../../types";
import { PhoneApp } from "./PhoneApp";

// 画面の部品は読み込みのときに動作モードを決めるので、import より先に差し替える
vi.hoisted(() => {
  vi.stubEnv("VITE_AUTH_MODE", "multi_tenant");
});

vi.mock("../../lib/api", () => ({
  fetchHealth: vi.fn(),
  fetchDashboards: vi.fn(),
  fetchAlarms: vi.fn(),
  fetchSensors: vi.fn(),
  fetchPasskeys: vi.fn(),
  fetchKeptSessions: vi.fn(),
  logout: vi.fn(),
}));

import * as api from "../../lib/api";

const initialUi = useUiStore.getState();
const me: MeResponse = { userId: "u", email: "user@example.com", workspaceId: "w", workspaceName: "第一工場", plan: "free", loginMethod: "passkey" };

beforeEach(() => {
  vi.mocked(api.fetchHealth).mockResolvedValue({ status: "ok" } as Awaited<ReturnType<typeof api.fetchHealth>>);
  vi.mocked(api.fetchDashboards).mockResolvedValue([]);
  vi.mocked(api.fetchAlarms).mockResolvedValue({ alarms: [], total: 0 });
  vi.mocked(api.fetchSensors).mockResolvedValue([]);
  vi.mocked(api.fetchPasskeys).mockResolvedValue([{ id: "p1", name: "この電話", credentialId: "c", createdAt: "2026-01-01T00:00:00Z", lastUsedAt: null }]);
  vi.mocked(api.fetchKeptSessions).mockResolvedValue([]);
  useAuthStore.setState({ me });
  useUiStore.setState({ view: "settings" });
});

afterEach(() => {
  vi.clearAllMocks();
  useUiStore.setState(initialUi, true);
  useAuthStore.setState({ me: null });
  window.history.replaceState(null, "", "/");
});

describe("SaaS 版の設定", () => {
  it("OSS 版だけの項目（機器と送信キー・受信の設定・バックアップ）を出さず、ログイン端末を出す", async () => {
    renderWithQueryClient(<PhoneApp />);

    expect(await screen.findByRole("button", { name: /^ログイン端末/ })).toBeInTheDocument();
    for (const name of [/^機器と送信キー/, /^受信の設定/, /^バックアップ/]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    expect(screen.getByText("第一工場（free）")).toBeInTheDocument();
  });

  it("ログアウトできる", async () => {
    renderWithQueryClient(<PhoneApp />);

    await userEvent.setup().click(await screen.findByRole("button", { name: "ログアウト" }));

    expect(api.logout).toHaveBeenCalled();
  });

  it("ログイン端末にパスキーの一覧を出す。最後の 1 台は削除できない", async () => {
    renderWithQueryClient(<PhoneApp />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /^ログイン端末/ }));
    await user.click(await screen.findByRole("button", { name: /^この電話/ }));

    await waitFor(() => expect(screen.getByRole("button", { name: "この端末を削除" })).toBeDisabled());
  });
});
