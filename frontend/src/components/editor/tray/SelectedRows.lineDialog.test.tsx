import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithQueryClient, screen } from "../../../test/test-utils";
import { useLineDialogStore } from "../../../store/useLineDialogStore";
import { useLineSelectStore } from "../../../store/useLineSelectStore";
import { newLine } from "../../../lib/line-definition";
import type { DashboardDetail, Widget } from "../../../types";
import { LineSettingsDialog } from "../../line/LineSettingsDialog";
import { SelectedRows } from "./SelectedRows";

vi.mock("../../../lib/api", () => ({ fetchSensors: vi.fn(async () => []), fetchLineConfig: vi.fn() }));

import * as api from "../../../lib/api";

/** 種類ごとの設定を開き、「ラインの設定を開く」を押す。開くときに指定したラインを返す */
async function openedLine(type: Widget["type"], config: Widget["config"] = {}) {
  const widget = { id: "w1", dashboardId: "d1", sensorId: null, type, gridColumn: 1, gridRow: 1, gridWidth: 6, gridHeight: 6, config } as Widget;
  const dashboard = { id: "d1", name: "D", widgets: [widget] } as DashboardDetail;
  renderWithQueryClient(<SelectedRows widget={widget} dashboard={dashboard} />);
  await userEvent.click(screen.getByRole("button", { name: "⚙ ラインの設定を開く" }));
  return useLineDialogStore.getState().target?.lineId;
}

afterEach(() => {
  useLineSelectStore.setState({ picked: {}, lists: {} });
  useLineDialogStore.getState().close();
});

describe("下の棚: ラインの設定を開く", () => {
  it.each(["LineList", "LineKpi"] as const)("%s: ライン一覧で選んでいるラインを開く", async (type) => {
    useLineSelectStore.getState().pick("d1", "line-2");
    expect(await openedLine(type)).toBe("line-2");
  });

  it("部品でラインを決めていれば、一覧の選択より優先する", async () => {
    useLineSelectStore.getState().pick("d1", "line-2");
    expect(await openedLine("LineKpi", { lineId: "line-3" })).toBe("line-3");
  });

  it("別のダッシュボードで選んだラインは使わない", async () => {
    useLineSelectStore.getState().pick("other", "line-2");
    expect(await openedLine("LineList")).toBeUndefined();
  });
});

describe("ラインの設定の窓: 指定されたラインが削除されていたとき", () => {
  it("先頭のラインを選んで開く（何も選ばれていない画面にしない）", async () => {
    vi.mocked(api.fetchLineConfig).mockResolvedValue({ definition: { lines: [newLine("包装")], shifts: [] }, revision: 1 });
    renderWithQueryClient(<LineSettingsDialog target={{ lineId: "deleted-line" }} />);
    expect(await screen.findByRole("button", { name: /^包装/ })).toBeInTheDocument();
  });
});
