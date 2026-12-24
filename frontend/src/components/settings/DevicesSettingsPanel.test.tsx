import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { drag, resetGrab } from "../../test/grab";
import { renderWithQueryClient, screen, waitFor } from "../../test/test-utils";
import type { Device, DeviceCreated, Sensor } from "../../types";
import { DevicesSettingsPanel } from "./DevicesSettingsPanel";

vi.mock("../../lib/api", () => ({
  fetchDevices: vi.fn(),
  fetchSensors: vi.fn(),
  createDevice: vi.fn(),
  attachDeviceSensors: vi.fn(),
  revokeDevice: vi.fn(),
  deleteDevice: vi.fn(),
}));

import * as api from "../../lib/api";

const device: Device = {
  id: "11111111-1111-1111-1111-111111111111",
  name: "atom01",
  line: null,
  createdAt: "2026-11-02T00:57:00Z",
  revokedAt: null,
  keyHint: "aB3xK9",
  lastReceivedAt: "2026-11-02T01:23:00Z", // 日本時間 10:23
  sensors: ["atom01-temp"],
};

const looseSensor = { id: "s1", name: "ld01-v", ingestKey: "ld01-v", deviceId: null } as Sensor;

afterEach(() => {
  resetGrab();
  vi.restoreAllMocks();
});

/** 「機器なし」のセンサーの札を、機器の箱へ運ぶ */
async function carrySensorToDevice() {
  const chip = await screen.findByRole("button", { name: "ld01-v" });
  drag(chip, { to: [10, 10], over: screen.getByRole("listitem", { name: "atom01" }) });
}

/** 所属は戻せないので、確認の小窓で確定する */
async function confirmAttach() {
  expect(screen.getByRole("dialog")).toHaveTextContent("画面からは外せません");
  expect(api.attachDeviceSensors).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "所属させる" }));
}

function mockLists(devices: Device[], sensors: Sensor[] = []) {
  vi.mocked(api.fetchDevices).mockResolvedValue(devices);
  vi.mocked(api.fetchSensors).mockResolvedValue(sensors);
}

describe("DevicesSettingsPanel", () => {
  it("機器の箱に、日本時間の最後の受信・所属センサー・キーの目印を出す", async () => {
    mockLists([device]);
    renderWithQueryClient(<DevicesSettingsPanel />);

    expect(await screen.findByRole("listitem", { name: "atom01" })).toBeInTheDocument();
    expect(screen.getByText("atom01-temp")).toBeInTheDocument();
    expect(screen.getByText(/10:23/)).toBeInTheDocument();
    // キーは全体を出さず、先頭 6 文字の目印だけを出す
    expect(screen.getAllByTestId("key-hint")[0]).toHaveTextContent("aB3xK9••••••••");
  });

  it("目印のない（古い）機器は「目印なし」と出す", async () => {
    mockLists([{ ...device, keyHint: null }]);
    renderWithQueryClient(<DevicesSettingsPanel />);
    expect((await screen.findAllByText("目印なし")).length).toBeGreaterThan(0);
  });

  it("機器がなければ案内を出す", async () => {
    mockLists([]);
    renderWithQueryClient(<DevicesSettingsPanel />);
    expect(await screen.findByText(/機器がありません/)).toBeInTheDocument();
  });

  it("追加するとキーを 1 回だけ出し、控えたと確認するまで閉じられない", async () => {
    const user = userEvent.setup();
    mockLists([]);
    const created: DeviceCreated = { ...device, key: "secret-key-value-1234567890" };
    vi.mocked(api.createDevice).mockResolvedValue(created);
    renderWithQueryClient(<DevicesSettingsPanel />);

    await user.click(await screen.findByRole("button", { name: "機器を追加" }));
    await user.type(screen.getByLabelText("機器名"), "atom01");
    await user.click(screen.getByRole("button", { name: "追加してキーを発行" }));

    expect(vi.mocked(api.createDevice).mock.calls[0][0]).toEqual({ name: "atom01" });
    expect(await screen.findByTestId("device-key")).toHaveTextContent("secret-key-value-1234567890");
    const close = screen.getByRole("button", { name: "閉じる" });
    expect(close).toBeDisabled();
    await user.click(screen.getByLabelText("控えました"));
    await user.click(close);
    expect(screen.queryByTestId("device-key")).not.toBeInTheDocument();
    expect(screen.queryByText("secret-key-value-1234567890")).not.toBeInTheDocument();
  });

  it("同じ名前の機器を追加すると、重複のエラーを出す", async () => {
    const user = userEvent.setup();
    mockLists([]);
    const { ApiError } = await import("../../lib/errors");
    vi.mocked(api.createDevice).mockRejectedValue(new ApiError(409, "dup"));
    renderWithQueryClient(<DevicesSettingsPanel />);

    await user.click(await screen.findByRole("button", { name: "機器を追加" }));
    await user.type(screen.getByLabelText("機器名"), "atom01");
    await user.click(screen.getByRole("button", { name: "追加してキーを発行" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("すでにある");
  });

  it("未所属のセンサーの札を機器の箱へ運ぶと所属させる", async () => {
    mockLists([device], [looseSensor]);
    vi.mocked(api.attachDeviceSensors).mockResolvedValue({ missing: [] });
    renderWithQueryClient(<DevicesSettingsPanel />);

    await carrySensorToDevice();
    await confirmAttach();
    await waitFor(() => expect(api.attachDeviceSensors).toHaveBeenCalledWith(device.id, ["ld01-v"]));
  });

  it("見つからないセンサーがあれば、成功とは見せずに知らせる", async () => {
    mockLists([device], [looseSensor]);
    vi.mocked(api.attachDeviceSensors).mockResolvedValue({ missing: ["ld01-v"] });
    renderWithQueryClient(<DevicesSettingsPanel />);

    await carrySensorToDevice();
    await confirmAttach();
    expect(await screen.findByRole("alert")).toHaveTextContent("見つからないセンサー");
  });

  it("キーの小窓は、作成直後の一覧の再取得が失敗しても消えない", async () => {
    const user = userEvent.setup();
    const created: DeviceCreated = { ...device, key: "secret-key-value-1234567890" };
    // 1 回目（最初の表示）は空、作成後の再取得（invalidate）は失敗する
    vi.mocked(api.fetchDevices).mockResolvedValueOnce([]).mockRejectedValue(new Error("network"));
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.createDevice).mockResolvedValue(created);
    renderWithQueryClient(<DevicesSettingsPanel />);

    await user.click(await screen.findByRole("button", { name: "機器を追加" }));
    await user.type(screen.getByLabelText("機器名"), "atom01");
    await user.click(screen.getByRole("button", { name: "追加してキーを発行" }));

    expect(await screen.findByTestId("device-key")).toBeInTheDocument();
    await waitFor(() => expect(vi.mocked(api.fetchDevices).mock.calls.length).toBeGreaterThan(1));
    expect(screen.getByTestId("device-key")).toBeInTheDocument();
  });

  it("失効は確認してから実行する", async () => {
    const user = userEvent.setup();
    mockLists([device]);
    vi.mocked(api.revokeDevice).mockResolvedValue({ ...device, revokedAt: "2026-11-02T02:00:00Z" });
    renderWithQueryClient(<DevicesSettingsPanel />);

    await user.click(await screen.findByRole("button", { name: "キーを失効" }));
    expect(api.revokeDevice).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "失効する" }));
    await waitFor(() => expect(api.revokeDevice).toHaveBeenCalledWith(device.id));
  });

  it("削除は、失効した機器にだけ出し、確認してから実行する", async () => {
    const user = userEvent.setup();
    mockLists([{ ...device, revokedAt: "2026-11-02T02:00:00Z" }]);
    vi.mocked(api.deleteDevice).mockResolvedValue(undefined);
    renderWithQueryClient(<DevicesSettingsPanel />);

    await user.click(await screen.findByRole("button", { name: "この機器を削除" }));
    expect(api.deleteDevice).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "削除する" }));
    await waitFor(() => expect(api.deleteDevice).toHaveBeenCalledWith(device.id));
  });

  it("有効な機器には、削除ボタンを出さない", async () => {
    mockLists([device]);
    renderWithQueryClient(<DevicesSettingsPanel />);
    await screen.findByRole("button", { name: "キーを失効" });
    expect(screen.queryByRole("button", { name: "この機器を削除" })).not.toBeInTheDocument();
  });

  it("失効済みの機器には、失効ボタンを出さず、所属付けもできない", async () => {
    mockLists([{ ...device, revokedAt: "2026-11-02T02:00:00Z" }], [looseSensor]);
    renderWithQueryClient(<DevicesSettingsPanel />);

    expect(await screen.findByText(/失効済みです/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "キーを失効" })).not.toBeInTheDocument();
    await carrySensorToDevice();
    expect(api.attachDeviceSensors).not.toHaveBeenCalled();
  });

  it("キーで押して選び、箱の上で Enter でも所属させられる", async () => {
    const user = userEvent.setup();
    mockLists([device], [looseSensor]);
    vi.mocked(api.attachDeviceSensors).mockResolvedValue({ missing: [] });
    renderWithQueryClient(<DevicesSettingsPanel />);

    (await screen.findByRole("button", { name: "ld01-v" })).focus();
    await user.keyboard(" ");
    screen.getByRole("listitem", { name: "atom01" }).focus();
    await user.keyboard("{Enter}");
    await confirmAttach();

    await waitFor(() => expect(api.attachDeviceSensors).toHaveBeenCalledWith(device.id, ["ld01-v"]));
  });

  it("鍵の札を Delete すると、確認してから失効する。有効な機器の帯は片付けられない", async () => {
    const user = userEvent.setup();
    mockLists([device]);
    renderWithQueryClient(<DevicesSettingsPanel />);

    (await screen.findByRole("button", { name: /送信キー/ })).focus();
    await user.keyboard("{Delete}");
    expect(screen.getByRole("dialog")).toHaveTextContent("元に戻せません");
    await user.click(screen.getByRole("button", { name: "キャンセル" }));

    screen.getByRole("button", { name: /atom01/ }).focus();
    await user.keyboard("{Delete}");
    expect(screen.getByRole("alert")).toHaveTextContent("先に鍵を失効");
    expect(api.revokeDevice).not.toHaveBeenCalled();
    expect(api.deleteDevice).not.toHaveBeenCalled();
  });
});
