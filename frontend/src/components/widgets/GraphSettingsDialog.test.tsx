import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { fireEvent, render, screen, waitFor, within } from "../../test/test-utils";
import type { Widget, WidgetConfig } from "../../types";
import { GraphSettingsDialog } from "./GraphSettingsDialog";

const SENSORS = [
  { id: "s1", name: "温度", unit: "°C" },
  { id: "s2", name: "湿度", unit: "%" },
];

function widget(config: WidgetConfig = {}, sensorIds = ["s1"]): Widget {
  return {
    id: "w1",
    dashboardId: "d1",
    sensorId: sensorIds[0],
    type: sensorIds.length > 1 ? "MultiSensorComparison" : "SensorGraph",
    gridColumn: 1,
    gridRow: 1,
    gridWidth: 6,
    gridHeight: 6,
    config: { sensorIds, ...config },
    createdAt: "",
    updatedAt: "",
  };
}

function open(w: Widget, props: { onSave?: (patch: Partial<WidgetConfig>) => Promise<unknown> | void } = {}) {
  const onSave = vi.fn<(patch: Partial<WidgetConfig>) => Promise<unknown> | void>(props.onSave ?? (() => undefined));
  const onClose = vi.fn();
  const view = render(<GraphSettingsDialog widget={w} sensors={SENSORS} onSave={onSave} onClose={onClose} />);
  return { onSave, onClose, unmount: view.unmount };
}

const groups = () => screen.getAllByRole("group").map((g) => g.querySelector("legend")?.textContent).filter(Boolean);

describe("GraphSettingsDialog（⚙ のチャート設定）", () => {
  it("見出しは、基本・データ・縦軸の範囲・見た目。Ambient のように、ラベルつきの項目が並ぶ", () => {
    open(widget());
    expect(groups()).toEqual(["基本", "データ", "縦軸の範囲", "見た目"]);
    for (const label of ["グラフ名", "グラフの種類", "表示期間の既定", "集計", "更新の間隔", "目盛りの線", "点", "線の太さ", "凡例", "マウスで値を表示"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByRole("button", { name: "設定を変更" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "キャンセル" })).toBeInTheDocument();
  });

  it("センサーが 1 つのときは、縦軸（左右）・右の縦軸・凡例の表を出さず、しきい値を出す。複数のときは逆", () => {
    const single = render(<GraphSettingsDialog widget={widget()} sensors={SENSORS} onSave={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole("columnheader", { name: "縦軸" })).not.toBeInTheDocument();
    expect(screen.queryByText("右の縦軸")).not.toBeInTheDocument();
    expect(screen.queryByText("凡例の表")).not.toBeInTheDocument();
    expect(screen.getByText("警報のしきい値")).toBeInTheDocument();
    single.unmount();

    render(<GraphSettingsDialog widget={widget({}, ["s1", "s2"])} sensors={SENSORS} onSave={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("columnheader", { name: "縦軸" })).toBeInTheDocument();
    expect(screen.getByText("右の縦軸")).toBeInTheDocument();
    expect(screen.getByText("縦軸の目盛り")).toBeInTheDocument();
    expect(screen.getByText("凡例の表")).toBeInTheDocument();
    expect(screen.queryByText("警報のしきい値")).not.toBeInTheDocument();
  });

  it("グラフの種類: センサー 1 つは 5 つ、複数は積み上げを足して 9 つ。塗りの濃さは、面の種類のときだけ", async () => {
    const user = userEvent.setup();
    const single = render(<GraphSettingsDialog widget={widget()} sensors={SENSORS} onSave={vi.fn()} onClose={vi.fn()} />);
    expect(within(screen.getByRole("radiogroup", { name: "グラフの種類" })).getAllByRole("radio")).toHaveLength(5);
    expect(screen.queryByLabelText("塗りの濃さ")).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "面" }));
    expect(screen.getByLabelText("塗りの濃さ")).toBeInTheDocument();
    single.unmount();
    render(<GraphSettingsDialog widget={widget({}, ["s1", "s2"])} sensors={SENSORS} onSave={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("radio", { name: "面（積み上げ）" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "棒（100% 積み上げ）" })).toBeInTheDocument();
  });

  it("開いたら、最初の入力（グラフ名）にフォーカスする", () => {
    open(widget());
    expect(screen.getByLabelText("グラフ名")).toHaveFocus();
  });

  it("変えた項目だけを、「設定を変更」で保存する。保存できたら閉じる", async () => {
    const user = userEvent.setup();
    const { onSave, onClose } = open(widget());
    await user.type(screen.getByLabelText("グラフ名"), "居間の温度");
    await user.click(screen.getByLabelText("表示する"));
    await user.click(screen.getByRole("button", { name: "設定を変更" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    // 変えた項目（グラフ名・目盛りの線）だけ。ほかの既定の値は、設定に書かない
    expect(onSave.mock.calls[0][0]).toEqual({ title: "居間の温度", showGrid: false });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("何も変えずに「設定を変更」を押すと、保存せずに閉じる", async () => {
    const user = userEvent.setup();
    const { onSave, onClose } = open(widget());
    await user.click(screen.getByRole("button", { name: "設定を変更" }));
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("キャンセル・×・Esc は、変更を捨てて閉じる（保存しない）", async () => {
    const user = userEvent.setup();
    const closers: Array<() => Promise<void>> = [
      () => user.click(screen.getByRole("button", { name: "キャンセル" })),
      () => user.click(screen.getByRole("button", { name: /閉じる/ })),
      () => user.keyboard("{Escape}"),
    ];
    for (const close of closers) {
      const { onSave, onClose, unmount } = open(widget());
      await user.type(screen.getByLabelText("グラフ名"), "変えた");
      await close();
      expect(onSave).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledTimes(1);
      unmount();
    }
  });

  it("縦軸の最小が最大以上なら、理由を出して、「設定を変更」を押せなくする。直せば押せる", async () => {
    const user = userEvent.setup();
    open(widget());
    await user.type(screen.getByLabelText("左の縦軸の最小"), "50");
    await user.type(screen.getByLabelText("左の縦軸の最大"), "10");
    expect(screen.getByRole("alert")).toHaveTextContent("左の縦軸は、最小を最大より小さくしてください");
    expect(screen.getByRole("button", { name: "設定を変更" })).toBeDisabled();
    await user.clear(screen.getByLabelText("左の縦軸の最大"));
    await user.type(screen.getByLabelText("左の縦軸の最大"), "100");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "設定を変更" })).toBeEnabled();
  });

  it("縦軸の範囲は、数にして保存する。数でない文字は、理由を出して保存できない", async () => {
    const user = userEvent.setup();
    const { onSave } = open(widget());
    await user.type(screen.getByLabelText("左の縦軸の最小"), "abc");
    expect(screen.getByRole("alert")).toHaveTextContent("左の縦軸の最小は、数を入れてください");
    await user.clear(screen.getByLabelText("左の縦軸の最小"));
    await user.type(screen.getByLabelText("左の縦軸の最小"), "10");
    await user.click(screen.getByRole("button", { name: "設定を変更" }));
    expect(onSave).toHaveBeenCalledWith({ yAxisMin: 10 });
  });

  it("全部のデータは隠せない: 表示が 1 つだけになったら、そのチェックは外せない", async () => {
    const user = userEvent.setup();
    open(widget({}, ["s1", "s2"]));
    const temp = screen.getByLabelText("温度を表示");
    const humi = screen.getByLabelText("湿度を表示");
    await user.click(humi);
    expect(humi).not.toBeChecked();
    expect(temp).toBeDisabled();
    await user.click(humi);
    expect(temp).toBeEnabled();
  });

  it("データごとの 表示・縦軸（左右）・色・凡例の名前 を変えて保存する", async () => {
    const user = userEvent.setup();
    const { onSave } = open(widget({}, ["s1", "s2"]));
    await user.click(screen.getByLabelText("湿度を表示"));
    await user.selectOptions(screen.getByLabelText("温度の縦軸"), "right");
    await user.type(screen.getByLabelText("温度の凡例の名前"), "居間");
    await user.click(screen.getAllByLabelText("#8b5cf6")[0]);
    await user.click(screen.getByRole("button", { name: "設定を変更" }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const patch = onSave.mock.calls[0][0];
    expect(patch.hiddenSensorIds).toEqual(["s2"]);
    expect(patch.axisSides).toMatchObject({ s1: "right" });
    expect(patch.seriesNames).toEqual({ s1: "居間" });
    expect(patch.colors?.[0]).toBe("#8b5cf6");
  });

  it("保存に失敗したら、理由を出して、閉じない（もう一度押せる）", async () => {
    const user = userEvent.setup();
    const { onClose } = open(widget(), { onSave: () => Promise.reject(new Error("fail")) });
    await user.type(screen.getByLabelText("グラフ名"), "x");
    await user.click(screen.getByRole("button", { name: "設定を変更" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("保存できませんでした");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "設定を変更" })).toBeEnabled();
  });

  it("Tab は、ダイアログの中で循環する（最後の次は最初、最初の前は最後）", () => {
    open(widget());
    const buttons = screen.getAllByRole("button");
    const last = buttons[buttons.length - 1];
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(screen.getByRole("button", { name: /閉じる/ })).toHaveFocus();
  });

  it("外側（暗い所）を押して離すと閉じる。中で押して外で離したとき・中を押したときは閉じない", () => {
    const { onClose } = open(widget());
    const dialog = screen.getByRole("dialog");
    const backdrop = dialog.parentElement as HTMLElement;
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
    // 中で押して、外で離した（文字の選択など）: 閉じない
    fireEvent.mouseDown(dialog);
    fireEvent.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("GraphSettingsDialog の上部の操作", () => {
  it("操作（actions）は、設定の項目より上に出す", () => {
    render(<GraphSettingsDialog widget={widget()} sensors={SENSORS} onSave={vi.fn()} actions={<button>操作の例</button>} onClose={vi.fn()} />);
    const action = screen.getByRole("button", { name: "操作の例" });
    expect(action.compareDocumentPosition(screen.getByLabelText("グラフ名")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("保存の入口が無い（壁掛けの画面表示）ときは、操作だけを出し、閉じるボタンにフォーカスする", () => {
    render(<GraphSettingsDialog widget={widget()} sensors={SENSORS} actions={<button>操作の例</button>} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "グラフの操作" })).toBeInTheDocument();
    expect(screen.queryByLabelText("グラフ名")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "設定を変更" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "閉じる" })).toHaveFocus();
  });
});
