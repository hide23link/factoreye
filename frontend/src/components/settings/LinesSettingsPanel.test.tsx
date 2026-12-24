import { afterEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { act } from "@testing-library/react";

import { renderWithQueryClient, screen } from "../../test/test-utils";
import { resetAccountScopedState } from "../../lib/account-reset";
import { useLineDialogStore } from "../../store/useLineDialogStore";
import type { LineConfig } from "../../types";
import { LineSettingsHost } from "../line/LineSettingsHost";
import { LinesSettingsPanel } from "./LinesSettingsPanel";

vi.mock("../../lib/api", () => ({ fetchLineConfig: vi.fn(), saveLineConfig: vi.fn(), fetchSensors: vi.fn() }));

import * as api from "../../lib/api";

const empty: LineConfig = { revision: 0, definition: { lines: [], shifts: [] } };

function setup() {
  vi.mocked(api.fetchLineConfig).mockResolvedValue(empty);
  vi.mocked(api.fetchSensors).mockResolvedValue([]);
  vi.mocked(api.saveLineConfig).mockImplementation(async (config) => ({ ...config, revision: config.revision + 1 }));
  renderWithQueryClient(
    <>
      <LinesSettingsPanel />
      <LineSettingsHost />
    </>,
  );
}

afterEach(() => {
  useLineDialogStore.getState().close();
  vi.restoreAllMocks();
});

describe("設定 › ライン", () => {
  it("ラインが無ければ案内を出し、作って保存できる", async () => {
    setup();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "ラインを作る" }));
    await user.click(await screen.findByRole("button", { name: "＋ 工程を追加" }));
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(api.saveLineConfig).toHaveBeenCalledWith(expect.objectContaining({ revision: 0 }));
    expect(await screen.findByText(/工程 2・号機 2/)).toBeInTheDocument();
  });

  it("アカウントが替わったら、窓を閉じる（下書きを持ち越さない）", async () => {
    setup();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "ラインを作る" }));
    expect(await screen.findByRole("dialog")).toHaveFocus();
    act(() => resetAccountScopedState());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("ほかの画面が先に保存していたら、閉じずに知らせる", async () => {
    setup();
    const { ApiError } = await import("../../lib/errors");
    vi.mocked(api.saveLineConfig).mockRejectedValue(new ApiError(409, "conflict"));
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "ラインを作る" }));
    await user.click(await screen.findByRole("button", { name: "保存" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ほかの画面で先に保存された");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("休憩の欄が読めないままなら、保存しない", async () => {
    setup();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "ラインを作る" }));
    const breaks = await screen.findByRole("textbox", { name: "直1の休憩" });
    await user.clear(breaks);
    await user.type(breaks, "12時から");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(api.saveLineConfig).not.toHaveBeenCalled();
    expect(breaks).toHaveValue("12時から");
    expect(screen.getByText("休憩の入力を直してください")).toBeInTheDocument();
  });
});
