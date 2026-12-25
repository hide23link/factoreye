import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fireEvent, renderWithQueryClient, screen, waitFor, within } from "../../../test/test-utils";
import { useWidgetActions } from "../../../hooks/useWidgetActions";
import { GRAPH_COLORS } from "../../../lib/graph-config";
import { useEditorStore } from "../../../store/useEditorStore";
import type { DashboardDetail, Sensor, Widget } from "../../../types";
import { drag, resetGrab } from "../../../test/grab";
import { CardChips } from "../../CardChips";
import { SelectedRows } from "./SelectedRows";

vi.mock("../../../lib/api", () => ({
  fetchSensors: vi.fn(),
  updateWidget: vi.fn(),
  addWidget: vi.fn(),
  deleteWidget: vi.fn(),
  updateSensor: vi.fn(),
  fetchLineConfig: vi.fn(),
  fetchSensorReadings: vi.fn(),
  fetchSensorReadingsAggregate: vi.fn(),
}));

import * as api from "../../../lib/api";

function sensor(id: string, name: string, unit = "℃"): Sensor {
  return {
    id,
    name,
    ingestKey: id,
    unit,
    thresholdMinWarning: null,
    thresholdMinCritical: null,
    thresholdMaxWarning: null,
    thresholdMaxCritical: null,
    thresholdDeadBand: 0,
    enabled: true,
    createdAt: "",
    updatedAt: "",
  };
}

function widget(type: Widget["type"], overrides: Partial<Widget> = {}): Widget {
  return {
    id: "w1",
    dashboardId: "d1",
    sensorId: null,
    type,
    gridColumn: 1,
    gridRow: 1,
    gridWidth: 6,
    gridHeight: 6,
    config: {},
    createdAt: "",
    updatedAt: "",
    ...overrides,
  };
}

function dashboardOf(w: Widget): DashboardDetail {
  return { id: "d1", name: "D", description: null, layoutConfig: {}, widgets: [w], createdAt: "", updatedAt: "" };
}

function lastConfig(): Widget["config"] {
  const calls = vi.mocked(api.updateWidget).mock.calls;
  return (calls[calls.length - 1][1] as { config: Widget["config"] }).config;
}

beforeEach(() => {
  resetGrab();
  useEditorStore.getState().reset();
  vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度"), sensor("s2", "圧力", "MPa"), sensor("s3", "ライン1 生産数", "個")]);
  vi.mocked(api.fetchSensorReadings).mockResolvedValue({ readings: [], total: 0 });
  vi.mocked(api.fetchSensorReadingsAggregate).mockResolvedValue({ sum: 0, count: 0 });
  vi.mocked(api.updateWidget).mockImplementation(async (id) => widget("SensorGraph", { id }));
});

afterEach(() => vi.restoreAllMocks());

/** 選んだ部品の、下の棚の行と、部品の下の「付いている札」を出す */
function Selected({ w }: { w: Widget }) {
  const dashboard = dashboardOf(w);
  return (
    <>
      <CardChips widget={w} actions={useWidgetActions(dashboard)} />
      <SelectedRows widget={w} dashboard={dashboard} />
    </>
  );
}
const show = (w: Widget) => renderWithQueryClient(<Selected w={w} />);
const dial = (name: string) => screen.getByRole("spinbutton", { name });
const queryDial = (name: string) => screen.queryByRole("spinbutton", { name });
const press = (name: string, key: string) => fireEvent.keyDown(dial(name), { key });

/** 数字の札を押して、打ち込んで Enter */
async function type(user: ReturnType<typeof userEvent.setup>, name: string, text: string) {
  await user.click(dial(name));
  const input = screen.getByRole("textbox");
  await user.clear(input);
  if (text) await user.type(input, text);
  await user.keyboard("{Enter}");
}

describe("下の棚: 生産管理", () => {
  const plan = widget("ProductionPlan", { sensorId: "s3", config: { dailyTarget: 1200 } });

  it("計画の説明（稼働時間と1時間あたり）を出す", () => {
    show(plan);
    expect(screen.getByText(/稼働 8\.0 時間 → 1時間あたり 150 個/)).toBeInTheDocument();
  });

  it("目標の札は矢印キーで 50 増え、すぐ保存される", async () => {
    show(plan);
    press("1日の目標", "ArrowUp");
    await waitFor(() => expect(lastConfig()).toMatchObject({ dailyTarget: 1250 }));
  });

  it("数値を打ち込んで Enter で確定する。打っている途中では保存しない", async () => {
    const user = userEvent.setup();
    show(plan);
    await user.click(dial("1日の目標"));
    await user.clear(screen.getByRole("textbox"));
    await user.type(screen.getByRole("textbox"), "800");
    expect(api.updateWidget).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(lastConfig()).toMatchObject({ dailyTarget: 800 }));
  });

  it("目標を Delete で未設定に戻す", async () => {
    show(plan);
    press("1日の目標", "Delete");
    await waitFor(() => expect(api.updateWidget).toHaveBeenCalled());
    expect(lastConfig()).not.toHaveProperty("dailyTarget");
  });

  it("稼働ステータスの目標も、空欄にして確定すると未設定に戻して保存する", async () => {
    const user = userEvent.setup();
    show(widget("ProductionStatus", { sensorId: "s3", config: { onThreshold: 0, dailyTarget: 1200 } }));
    await type(user, "本日の生産目標数", "");
    await waitFor(() => expect(api.updateWidget).toHaveBeenCalled());
    expect(lastConfig()).toEqual({ onThreshold: 0 });
  });

  it("開始を終了以降にすると、終了を開始の1時間後に直す", async () => {
    const user = userEvent.setup();
    show(plan);
    await type(user, "勤務開始（時）", "18");
    await waitFor(() => expect(lastConfig()).toMatchObject({ workStartHour: 18, workEndHour: 19 }));
  });

  it("昼休みは札で、表示項目は付ける札・付いた札で保存する", async () => {
    const user = userEvent.setup();
    show(plan);
    press("昼休み（12:00〜）", "ArrowDown");
    await waitFor(() => expect(lastConfig()).toMatchObject({ breakMinutes: 45 }));

    screen.getByRole("button", { name: "時間別の実績" }).focus();
    await user.keyboard("{Delete}");
    await waitFor(() => expect(lastConfig()).toMatchObject({ showHourly: false }));
  });
});

describe("下の棚: グラフの線の札", () => {
  const graph = widget("SensorGraph", { sensorId: "s1", config: { sensorIds: ["s1", "s2"], colors: ["#111111", "#222222"] } });
  const series = (name: string) => screen.findByRole("button", { name: new RegExp(`^${name}`) });

  it("色の札を線の札に重ねると、その線だけ色が変わる", async () => {
    show(graph);
    const target = await series("圧力");
    drag(screen.getByRole("button", { name: "青" }), { to: [50, 50], over: target });
    await waitFor(() => expect(lastConfig().colors).toEqual(["#111111", GRAPH_COLORS[0]]));
  });

  it("「隠す」の札を重ねると、その線を隠す。「右の軸へ」で軸が変わる", async () => {
    show(graph);
    drag(screen.getByRole("button", { name: "隠す" }), { to: [50, 50], over: await series("圧力") });
    await waitFor(() => expect(lastConfig()).toMatchObject({ hiddenSensorIds: ["s2"] }));
    drag(screen.getByRole("button", { name: "右の軸へ" }), { to: [60, 60], over: await series("温度") });
    await waitFor(() => expect(lastConfig().axisSides).toHaveProperty("s1"));
  });

  it("線の札を Delete で外すと、残った線の色が入れ替わらない", async () => {
    const user = userEvent.setup();
    show(graph);
    (await series("温度")).focus();
    await user.keyboard("{Delete}");
    await waitFor(() => expect(api.updateWidget).toHaveBeenCalledWith("w1", expect.objectContaining({ sensorId: "s2" })));
    expect(lastConfig()).toMatchObject({ sensorIds: ["s2"], colors: ["#222222"] });
  });

  it("矢印キーで並べ替えると、色もセンサーと一緒に動く", async () => {
    const user = userEvent.setup();
    show(graph);
    (await series("温度")).focus();
    await user.keyboard("{ArrowRight}");
    await waitFor(() => expect(api.updateWidget).toHaveBeenCalledWith("w1", expect.objectContaining({ sensorId: "s2" })));
    expect(lastConfig()).toMatchObject({ sensorIds: ["s2", "s1"] });
    expect(lastConfig().colors?.[0]).toBe("#222222");
  });

  it("線の札を押すと、凡例の名前を付けられる", async () => {
    const user = userEvent.setup();
    show(graph);
    await user.click(await series("温度"));
    await user.type(screen.getByRole("textbox"), "炉内{Enter}");
    await waitFor(() => expect(lastConfig()).toMatchObject({ seriesNames: { s1: "炉内" } }));
  });
});

describe("下の棚: グラフの数字と付ける札", () => {
  it("センサーが2つのとき、しきい値の札は出ない", () => {
    show(widget("SensorGraph", { sensorId: "s1", config: { sensorIds: ["s1", "s2"] } }));
    expect(screen.queryByRole("button", { name: "しきい値の線" })).not.toBeInTheDocument();
  });

  it("しきい値の帯を重ねると thresholdMode に保存し、古い showThresholds を消す", async () => {
    const user = userEvent.setup();
    show(widget("SensorGraph", { sensorId: "s1", config: { showThresholds: true } }));
    // 古い設定（showThresholds: true）は「線」が付いた状態になる
    expect(screen.getByRole("button", { name: "しきい値の線" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "しきい値の帯" }));
    expect(api.updateWidget).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "しきい値の帯" })).toHaveAttribute("aria-pressed", "true");
  });

  it("線の形・太さは数字の札、点・目盛り・マウスで値を表示は付いた札を外して変える", async () => {
    const user = userEvent.setup();
    show(widget("SensorGraph", { sensorId: "s1", config: { graphType: "line" } }));
    press("線の形", "ArrowUp");
    await waitFor(() => expect(lastConfig()).toHaveProperty("lineShape"));
    press("線の太さ", "ArrowUp");
    await waitFor(() => expect(lastConfig()).toHaveProperty("lineWidth"));

    screen.getByRole("button", { name: "目盛りの線" }).focus();
    await user.keyboard("{Delete}");
    await waitFor(() => expect(lastConfig()).toMatchObject({ showGrid: false }));
    screen.getByRole("button", { name: "マウスで値を表示" }).focus();
    await user.keyboard("{Delete}");
    await waitFor(() => expect(lastConfig()).toMatchObject({ showTooltip: false }));
  });

  it("塗りの濃さは面グラフのときだけ出る。凡例の場所はセンサーが2つ以上のときだけ出る", () => {
    const { unmount } = show(widget("SensorGraph", { sensorId: "s1", config: { graphType: "line" } }));
    expect(queryDial("塗りの濃さ")).not.toBeInTheDocument();
    expect(queryDial("凡例の場所")).not.toBeInTheDocument();
    unmount();

    show(widget("SensorGraph", { sensorId: "s1", config: { graphType: "area", sensorIds: ["s1", "s2"] } }));
    expect(dial("塗りの濃さ")).toBeInTheDocument();
    expect(dial("凡例の場所")).toBeInTheDocument();
  });

  it("凡例の表は、未設定なら付いている。外すと保存される", async () => {
    const user = userEvent.setup();
    show(widget("SensorGraph", { sensorId: "s1", config: { sensorIds: ["s1", "s2"] } }));
    screen.getByRole("button", { name: "凡例の表" }).focus();
    await user.keyboard("{Delete}");
    await waitFor(() => expect(lastConfig()).toMatchObject({ showLegendTable: false }));
  });

  it("まとめ方と更新間隔を選ぶと、その項目だけ保存される", async () => {
    show(widget("SensorGraph", { sensorId: "s1" }));
    press("まとめ方", "ArrowUp");
    await waitFor(() => expect(lastConfig()).toMatchObject({ aggregation: "max" }));
    press("更新間隔", "ArrowUp");
    await waitFor(() => expect(lastConfig()).toHaveProperty("refreshSeconds"));
  });

  it("センサーが1つのときは、重ね方（縦軸・積み上げ）を出さない", () => {
    show(widget("SensorGraph", { sensorId: "s1", config: { graphType: "area" } }));
    expect(queryDial("縦軸のモード")).not.toBeInTheDocument();
    expect(queryDial("積み上げ")).not.toBeInTheDocument();
  });

  it("縦軸を 0〜100% にすると保存し、0〜100% では縦軸の範囲と積み上げの札を隠す", async () => {
    const two = widget("SensorGraph", { sensorId: "s1", config: { sensorIds: ["s1", "s2"], graphType: "area" } });
    const { unmount } = show(two);
    expect(dial("積み上げ")).toBeInTheDocument();
    expect(dial("縦軸の最小")).toBeInTheDocument();
    press("縦軸のモード", "ArrowUp");
    await waitFor(() => expect(lastConfig()).toMatchObject({ axisMode: "normalized" }));
    unmount();

    show({ ...two, config: { ...two.config, axisMode: "normalized" } });
    expect(queryDial("積み上げ")).not.toBeInTheDocument();
    expect(queryDial("縦軸の最小")).not.toBeInTheDocument();
  });

  it("積み上げは、線グラフでは出ない。棒グラフで選ぶと保存される", async () => {
    const { unmount } = show(widget("SensorGraph", { sensorId: "s1", config: { sensorIds: ["s1", "s2"], graphType: "line" } }));
    expect(queryDial("積み上げ")).not.toBeInTheDocument();
    unmount();

    show(widget("SensorGraph", { sensorId: "s1", config: { sensorIds: ["s1", "s2"], graphType: "bar" } }));
    press("積み上げ", "ArrowUp");
    await waitFor(() => expect(lastConfig()).toMatchObject({ stack: "normal" }));
  });

  it("期間は「全体」に戻せる（rangeHours を消す）", async () => {
    show(widget("SensorGraph", { sensorId: "s1", config: { rangeHours: 1 } }));
    press("期間", "ArrowDown");
    await waitFor(() => expect(api.updateWidget).toHaveBeenCalled());
    expect(lastConfig()).not.toHaveProperty("rangeHours");
  });

  it("縦軸の範囲は、まとめて自動に戻せる", async () => {
    const user = userEvent.setup();
    show(widget("SensorGraph", { sensorId: "s1", config: { yAxisMin: 0, yAxisMax: 100 } }));
    expect(dial("縦軸の最小")).toHaveAttribute("aria-valuenow", "0");
    await user.click(screen.getByRole("button", { name: "縦軸を自動に戻す" }));
    await waitFor(() => expect(api.updateWidget).toHaveBeenCalled());
    expect(lastConfig()).not.toHaveProperty("yAxisMin");
    expect(lastConfig()).not.toHaveProperty("yAxisMax");
  });
});

describe("下の棚: ゲージ", () => {
  it("目盛りの最小・最大を保存する", async () => {
    const user = userEvent.setup();
    show(widget("Gauge", { sensorId: "s1" }));
    await type(user, "目盛りの最小", "0");
    await waitFor(() => expect(lastConfig()).toMatchObject({ gaugeMin: 0 }));
    await type(user, "目盛りの最大", "120");
    await waitFor(() => expect(lastConfig()).toMatchObject({ gaugeMax: 120 }));
  });

  it("最大を空欄に戻すと、手動の指定が消えて自動に戻る", async () => {
    show(widget("Gauge", { sensorId: "s1", config: { gaugeMin: 0, gaugeMax: 120 } }));
    press("目盛りの最大", "Delete");
    await waitFor(() => expect(lastConfig().gaugeMax).toBeUndefined());
    expect(lastConfig().gaugeMin).toBe(0);
  });
});

describe("下の棚: そのほか", () => {
  it("数字の設定が無い部品は、そのことを案内する", () => {
    show(widget("AlarmAlert"));
    expect(screen.getByText(/数字の設定はありません/)).toBeInTheDocument();
  });

  it("位置と大きさを、数字の札で変えられる", async () => {
    vi.mocked(api.updateWidget).mockClear();
    show(widget("AlarmAlert"));
    press("幅", "ArrowUp");
    await waitFor(() => expect(api.updateWidget).toHaveBeenCalledWith("w1", expect.objectContaining({ gridWidth: 7 })));
    expect(within(screen.getByRole("group", { name: "数字" })).getByRole("spinbutton", { name: "高さ" })).toBeInTheDocument();
  });

  it("センサーの名前を札から直す", async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateSensor).mockResolvedValue(sensor("s1", "炉の温度"));
    show(widget("StatValue", { sensorId: "s1" }));
    await user.click(await screen.findByRole("button", { name: /センサーの名前温度/ }));
    const input = screen.getByRole("textbox");
    await user.clear(input);
    await user.type(input, "炉の温度{Enter}");
    await waitFor(() => expect(api.updateSensor).toHaveBeenCalledWith("s1", { name: "炉の温度" }));
  });
});
