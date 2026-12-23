/**
 * ふつうのグラフ・複数のグラフの、見出し帯（期間のプルダウン・◀ ▶・ドラッグ）のつなぎ込みの試験（2026-12-22）:
 * 同期しないグラフは、そのグラフだけの期間が取得の範囲に効き、全体の期間とほかのグラフを変えない。
 * 同期するグラフ（既定）は、操作が全体の期間になる。
 *
 * jsdom ではグラフの大きさが 0 になるので、ResponsiveContainer を固定の大きさ（600×300）にする。
 */
import { cloneElement, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fireEvent, renderWithQueryClient, screen, waitFor, within } from "../../test/test-utils";
import type { Sensor, Widget } from "../../types";
import { DEFAULT_RANGE } from "../../lib/timeRange";
import { useTimeRangeStore } from "../../store/useTimeRangeStore";
import { MultiSensorComparisonWidget } from "./MultiSensorComparisonWidget";
import { SensorGraphWidget } from "./SensorGraphWidget";
import { WidgetFrameContext } from "./WidgetFrameContext";
import userEvent from "@testing-library/user-event";

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({
      children,
    }: {
      children: ReactElement<{ width?: number; height?: number }>;
    }) => cloneElement(children, { width: 600, height: 300 }),
  };
});

vi.mock("../../lib/api", () => ({
  fetchSensors: vi.fn(),
  fetchSensorReadingsDownsampled: vi.fn(),
  fetchLatestReadings: vi.fn(),
}));

vi.mock("../../hooks/useNow", () => ({
  useNow: () => new Date("2024-01-01T01:00:00.000Z").getTime(),
}));

import * as api from "../../lib/api";

const FROM = Date.parse("2024-01-01T00:00:00.000Z");

function sensor(id: string, name: string, unit: string): Sensor {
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
    createdAt: "2023-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
  };
}

function widget(
  type: Widget["type"],
  config: Widget["config"],
  sensorId: string | null = null,
): Widget {
  return {
    id: "w1",
    dashboardId: "d1",
    sensorId,
    type,
    gridColumn: 1,
    gridRow: 1,
    gridWidth: 6,
    gridHeight: 6,
    config,
    createdAt: "2023-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
  };
}

/** センサーごとの [開始からの分, 値]。s2 は 3 点（15 分に 400）にして、0〜100% にそろえても s1 と同じ形にならないようにする */
const BUCKETS: Record<string, Array<[number, number]>> = {
  s1: [
    [10, 10],
    [20, 30],
  ],
  s2: [
    [10, 100],
    [15, 400],
    [20, 200],
  ],
};
function mockReadings() {
  vi.mocked(api.fetchLatestReadings).mockResolvedValue({ readings: [] } as never);
  vi.mocked(api.fetchSensorReadingsDownsampled).mockImplementation(async (sensorId) => ({
    bucketSeconds: 60,
    buckets: (BUCKETS[sensorId] ?? []).map(([minute, value]) => ({
      start: new Date(FROM + minute * 60_000).toISOString(),
      min: value,
      max: value,
      avg: value,
      count: 1,
    })),
  }));
}


const HOUR = 3_600_000;
// 時間を他のグラフと同期しないグラフの設定
const ALONE: Widget["config"] = { independentTime: true };
// useNow の固定の時刻（2024-01-01 01:00 UTC）。直近の期間の右端は、これ
const NOW = Date.parse("2024-01-01T01:00:00.000Z");

afterEach(() => {
  vi.restoreAllMocks();
  useTimeRangeStore.setState({ range: DEFAULT_RANGE, barRange: DEFAULT_RANGE, globalOperations: 0, barOperations: 0 });
});

const periodSelect = (index = 0) => screen.getAllByRole("combobox", { name: "表示する期間" })[index];
const fetchedRanges = () => vi.mocked(api.fetchSensorReadingsDownsampled).mock.calls.map(([, from, to]) => [Date.parse(from), Date.parse(to)]);

describe("見出し帯の期間（時間を同期しないふつうのグラフ）", () => {
  it("プルダウンで 24時間を選ぶと、そのグラフの取得が 24 時間分になる。ダッシュボード全体の期間は変わらない", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    renderWithQueryClient(<SensorGraphWidget widget={widget("SensorGraph", ALONE, "s1")} />);
    await screen.findByRole("combobox", { name: "表示する期間" });
    // 最初は、全体の期間（既定は直近 1 時間）
    expect(fetchedRanges().at(-1)).toEqual([NOW - HOUR, NOW]);
    expect(periodSelect()).toHaveValue("global");

    fireEvent.change(periodSelect(), { target: { value: String(24 * HOUR) } });
    await waitFor(() => expect(fetchedRanges().at(-1)).toEqual([NOW - 24 * HOUR, NOW]));
    expect(useTimeRangeStore.getState().range).toEqual(DEFAULT_RANGE);
    // 「全体に合わせる」で、全体の期間に戻る
    fireEvent.change(periodSelect(), { target: { value: "global" } });
    await waitFor(() => expect(fetchedRanges().at(-1)).toEqual([NOW - HOUR, NOW]));
  });

  it("◀ で、期間の長さだけ過去へ送る（取得の範囲が動く）。▶ は、送ったときだけ押せる", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    renderWithQueryClient(<SensorGraphWidget widget={widget("SensorGraph", ALONE, "s1")} />);
    await screen.findByRole("combobox", { name: "表示する期間" });
    expect(screen.getByRole("button", { name: "次の期間へ送る" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "前の期間へ送る" }));
    await waitFor(() => expect(fetchedRanges().at(-1)).toEqual([NOW - 2 * HOUR, NOW - HOUR]));
    expect(screen.getByRole("button", { name: "次の期間へ送る" })).toBeEnabled();
    expect(useTimeRangeStore.getState().range).toEqual(DEFAULT_RANGE);

    fireEvent.click(screen.getByRole("button", { name: "次の期間へ送る" }));
    await waitFor(() => expect(fetchedRanges().at(-1)).toEqual([NOW - HOUR, NOW]));
    expect(screen.getByRole("button", { name: "次の期間へ送る" })).toBeDisabled();
  });

  it("センサーの登録日時（データの先頭の目安）まで送ると、◀ は押せなくなる", async () => {
    // 登録は NOW の 90 分前。1 時間の期間を 1 回送ると、左端（2 時間前）が先頭より前になる
    vi.mocked(api.fetchSensors).mockResolvedValue([{ ...sensor("s1", "温度", "°C"), createdAt: new Date(NOW - 90 * 60_000).toISOString() }]);
    mockReadings();
    renderWithQueryClient(<SensorGraphWidget widget={widget("SensorGraph", ALONE, "s1")} />);
    await screen.findByRole("combobox", { name: "表示する期間" });
    await waitFor(() => expect(screen.getByRole("button", { name: "前の期間へ送る" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "前の期間へ送る" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "前の期間へ送る" })).toBeDisabled());
  });

  it("選んだ期間は、そのグラフだけ。同じ画面のほかのグラフは、全体の期間のまま", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C"), sensor("s2", "湿度", "%")]);
    mockReadings();
    renderWithQueryClient(
      <>
        <SensorGraphWidget widget={{ ...widget("SensorGraph", ALONE, "s1"), id: "w1" }} />
        <SensorGraphWidget widget={{ ...widget("SensorGraph", ALONE, "s2"), id: "w2" }} />
      </>,
    );
    await waitFor(() => expect(screen.getAllByRole("combobox", { name: "表示する期間" })).toHaveLength(2));
    fireEvent.change(periodSelect(0), { target: { value: String(6 * HOUR) } });
    expect(periodSelect(0)).toHaveValue(String(6 * HOUR));
    expect(periodSelect(1)).toHaveValue("global");
  });

  it("グラフ名は、設定のグラフ名（タイトル）があればそれ、無ければセンサーの名前", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    const { rerender } = renderWithQueryClient(<SensorGraphWidget widget={widget("SensorGraph", {}, "s1")} />);
    // 帯のグラフ名は、太字の span（title に同じ文字）。右の今の値の札にも同じ名前が出るので、帯のものを選ぶ
    const bandTitle = () => [...document.querySelectorAll("span[title].font-bold.truncate.flex-1")].map((e) => e.textContent);
    await waitFor(() => expect(bandTitle()).toEqual(["温度"]));
    rerender(<SensorGraphWidget widget={widget("SensorGraph", { title: "居間の温度" }, "s1")} />);
    await waitFor(() => expect(bandTitle()).toEqual(["居間の温度"]));
  });

  it("リンクの画面（linkView）には、見出し帯を出さない（期間はリンクの画面が持つ）", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    const linkView = { bounds: { from: NOW - HOUR, to: NOW }, fetchBounds: { from: NOW - HOUR, to: NOW }, live: false, cursorTime: null };
    const { container } = renderWithQueryClient(<SensorGraphWidget widget={widget("SensorGraph", {}, "s1")} linkView={linkView} />);
    await waitFor(() => expect(container.querySelector("path.recharts-line-curve")).not.toBeNull());
    expect(screen.queryByRole("combobox", { name: "表示する期間" })).not.toBeInTheDocument();
  });

  it("編集モードでは、帯の中身は隠れる（場所だけ残る）", async () => {
    const { useEditorStore } = await import("../../store/useEditorStore");
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    useEditorStore.setState({ editing: true });
    try {
      renderWithQueryClient(<SensorGraphWidget widget={widget("SensorGraph", {}, "s1")} />);
      const select = await screen.findByLabelText("表示する期間", { selector: "select" }, { timeout: 3000 }).catch(() => null);
      const hidden = document.querySelector('[aria-hidden="true"].invisible');
      expect(hidden).not.toBeNull();
      expect(select === null || hidden?.contains(select)).toBe(true);
    } finally {
      useEditorStore.setState({ editing: false });
    }
  });
});

describe("見出し帯の期間（時間を同期しない複数のグラフ）", () => {
  it("プルダウン・◀ で、全センサーの取得の範囲がそろって動く。全体の期間は変わらない", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C"), sensor("s2", "湿度", "%")]);
    mockReadings();
    renderWithQueryClient(<MultiSensorComparisonWidget widget={widget("MultiSensorComparison", { ...ALONE, sensorIds: ["s1", "s2"] })} />);
    await screen.findByRole("combobox", { name: "表示する期間" });

    fireEvent.change(periodSelect(), { target: { value: String(3 * HOUR) } });
    await waitFor(() => {
      const last2 = fetchedRanges().slice(-2);
      expect(last2).toEqual([[NOW - 3 * HOUR, NOW], [NOW - 3 * HOUR, NOW]]);
    });
    fireEvent.click(screen.getByRole("button", { name: "前の期間へ送る" }));
    await waitFor(() => {
      const last2 = fetchedRanges().slice(-2);
      expect(last2).toEqual([[NOW - 6 * HOUR, NOW - 3 * HOUR], [NOW - 6 * HOUR, NOW - 3 * HOUR]]);
    });
    expect(useTimeRangeStore.getState().range).toEqual(DEFAULT_RANGE);
    // グラフ名は、センサーの名前をつないだもの
    expect(within(document.body).getByTitle("温度・湿度")).toBeInTheDocument();
  });
});

describe("見出し帯の期間（時間を同期するグラフ。既定）", () => {
  it("1 つのグラフで期間を選ぶ・◀ で送ると、全体の期間が変わり、ほかのグラフも同じ範囲を取る。「全体に合わせる」は出ない", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C"), sensor("s2", "湿度", "%")]);
    mockReadings();
    renderWithQueryClient(
      <>
        <SensorGraphWidget widget={{ ...widget("SensorGraph", {}, "s1"), id: "w1" }} />
        <SensorGraphWidget widget={{ ...widget("SensorGraph", {}, "s2"), id: "w2" }} />
      </>,
    );
    await waitFor(() => expect(screen.getAllByRole("combobox", { name: "表示する期間" })).toHaveLength(2));
    expect(screen.queryByRole("option", { name: "全体に合わせる" })).not.toBeInTheDocument();
    expect(periodSelect(1)).toHaveValue(String(HOUR));

    fireEvent.change(periodSelect(0), { target: { value: String(6 * HOUR) } });
    await waitFor(() => expect(periodSelect(1)).toHaveValue(String(6 * HOUR)));
    expect(useTimeRangeStore.getState().range).toEqual({ mode: "relative", durationMs: 6 * HOUR });

    fireEvent.click(screen.getAllByRole("button", { name: "前の期間へ送る" })[1]);
    expect(useTimeRangeStore.getState().range).toEqual({ mode: "absolute", from: NOW - 12 * HOUR, to: NOW - 6 * HOUR });
    await waitFor(() => {
      expect(fetchedRanges().slice(-2)).toEqual([[NOW - 12 * HOUR, NOW - 6 * HOUR], [NOW - 12 * HOUR, NOW - 6 * HOUR]]);
    });
  });
});

describe("⚙ の設定ダイアログ（枠が設定を保存する入口を渡したときだけ）", () => {
  it("入口が無ければ、⚙ を出さない（全画面の中・壁掛けの画面表示のあいだ）", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    renderWithQueryClient(<SensorGraphWidget widget={widget("SensorGraph", {}, "s1")} />);
    await screen.findByRole("combobox", { name: "表示する期間" });
    expect(screen.queryByRole("button", { name: "設定" })).not.toBeInTheDocument();
  });

  it("入口があれば ⚙ を出し、押すと設定ダイアログが開く。「設定を変更」で、変えた項目だけが入口へ渡る", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    const onPatchConfig = vi.fn(async () => undefined);
    renderWithQueryClient(
      <WidgetFrameContext.Provider value={{ onPatchConfig }}>
        <SensorGraphWidget widget={widget("SensorGraph", {}, "s1")} />
      </WidgetFrameContext.Provider>,
    );
    await user.click(await screen.findByRole("button", { name: "設定" }));
    const dialog = await screen.findByRole("dialog", { name: "チャート設定" });
    await user.type(within(dialog).getByLabelText("グラフ名"), "居間の温度");
    await user.click(within(dialog).getByRole("button", { name: "設定を変更" }));
    await waitFor(() => expect(onPatchConfig).toHaveBeenCalledWith({ title: "居間の温度" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("キャンセルでは入口へ渡さず、閉じる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    const onPatchConfig = vi.fn(async () => undefined);
    renderWithQueryClient(
      <WidgetFrameContext.Provider value={{ onPatchConfig }}>
        <SensorGraphWidget widget={widget("SensorGraph", {}, "s1")} />
      </WidgetFrameContext.Provider>,
    );
    await user.click(await screen.findByRole("button", { name: "設定" }));
    const dialog = await screen.findByRole("dialog", { name: "チャート設定" });
    await user.type(within(dialog).getByLabelText("グラフ名"), "x");
    await user.click(within(dialog).getByRole("button", { name: "キャンセル" }));
    expect(onPatchConfig).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("複数のグラフでも ⚙ が開き、そのグラフの全センサーが「データ」に並ぶ", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C"), sensor("s2", "湿度", "%")]);
    mockReadings();
    renderWithQueryClient(
      <WidgetFrameContext.Provider value={{ onPatchConfig: vi.fn(async () => undefined) }}>
        <MultiSensorComparisonWidget widget={widget("MultiSensorComparison", { sensorIds: ["s1", "s2"] })} />
      </WidgetFrameContext.Provider>,
    );
    await user.click(await screen.findByRole("button", { name: "設定" }));
    const dialog = await screen.findByRole("dialog", { name: "チャート設定" });
    expect(within(dialog).getByLabelText("温度を表示")).toBeChecked();
    expect(within(dialog).getByLabelText("湿度を表示")).toBeChecked();
  });
});

describe("非表示にしたセンサー（hiddenSensorIds）", () => {
  it("非表示のセンサーは、線・凡例・グラフ名から外れる。残ったセンサーの色は、全体の並びの番号で引く", async () => {
    useTimeRangeStore.setState({ range: { mode: "absolute", from: FROM, to: FROM + 30 * 60_000 } });
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C"), sensor("s2", "湿度", "%")]);
    mockReadings();
    const { container } = renderWithQueryClient(
      <MultiSensorComparisonWidget
        widget={widget("MultiSensorComparison", { sensorIds: ["s1", "s2"], hiddenSensorIds: ["s1"], colors: ["#111111", "#222222"], showLegendTable: false })}
      />,
    );
    await waitFor(() => expect(container.querySelectorAll("path.recharts-line-curve").length).toBe(1));
    // 残ったのは 2 番目（湿度）。色は、2 番目の色（#222222）。1 番目の色（#111111）にならない
    expect(container.querySelector("path.recharts-line-curve")?.getAttribute("stroke")).toBe("#222222");
    expect(container.querySelector('span[title].font-bold.truncate.flex-1')?.textContent).toBe("湿度");
    expect(container.querySelector(".recharts-legend-item-text")?.textContent).toBe("湿度");
  });
});
