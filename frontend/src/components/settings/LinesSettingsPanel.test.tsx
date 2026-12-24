import { afterEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { act, fireEvent } from "@testing-library/react";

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

// jsdom の click は detail=0 のとき「キーボードから」。右へ引く帯は、これで実行する
const pull = async (label: string) => fireEvent.click(await screen.findByRole("button", { name: label }));

afterEach(() => {
  useLineDialogStore.getState().close();
  vi.restoreAllMocks();
});

describe("設定 › ライン", () => {
  it("ラインが無ければ案内を出し、作って保存できる", async () => {
    setup();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "ラインを作る" }));
    // 札を押して選び、置く所を押す
    await user.click(await screen.findByRole("button", { name: "新しい工程" }));
    await user.click(screen.getByRole("group", { name: "工程の並び" }));
    await pull("右へ引いて保存する");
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
    await pull("右へ引いて保存する");
    expect(await screen.findByRole("alert")).toHaveTextContent("ほかの画面で先に保存された");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("読めない時刻は入れず、前の休憩のままにする", async () => {
    setup();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "ラインを作る" }));
    const start = await screen.findByRole("spinbutton", { name: "休憩1の開始" });
    await user.click(start);
    const input = screen.getByRole("textbox", { name: "休憩1の開始" });
    await user.clear(input);
    await user.type(input, "12時ごろ{Enter}");
    expect(start).toHaveAttribute("aria-valuetext", "12:00");
  });
});
