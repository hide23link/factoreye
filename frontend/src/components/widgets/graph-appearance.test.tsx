/**
 * ふつうのグラフ・複数のグラフの見た目（2026-12-22 の Ambient 風）の試験:
 * 縦軸の名前が左右の端に縦書きで出る・目盛りの線は実線（縦は主・副の 2 段）・縦軸の線は描かない・凡例は下の短い線と名前。
 *
 * jsdom ではグラフの大きさが 0 になるので、ResponsiveContainer を固定の大きさ（600×300）にする。
 */
import { cloneElement, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithQueryClient, waitFor } from "../../test/test-utils";
import type { Sensor, Widget } from "../../types";
import { DEFAULT_RANGE } from "../../lib/timeRange";
import { useTimeRangeStore } from "../../store/useTimeRangeStore";
import { MultiSensorComparisonWidget } from "./MultiSensorComparisonWidget";
import { SensorGraphWidget } from "./SensorGraphWidget";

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
const TO = Date.parse("2024-01-01T00:30:00.000Z");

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
    createdAt: "2024-01-01T00:00:00.000Z",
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
    createdAt: "2024-01-01T00:00:00.000Z",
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

afterEach(() => {
  vi.restoreAllMocks();
  useTimeRangeStore.setState({ range: DEFAULT_RANGE });
});

const labels = (container: HTMLElement, selector: string) => [...container.querySelectorAll(selector)].map((e) => e.textContent);

describe("グラフの見た目（ふつうのグラフ）", () => {
  it("縦軸の名前を左の端に縦書きで出す（「温度 (℃)」）。凡例は下に、センサーの名前", async () => {
    useTimeRangeStore.setState({ range: { mode: "absolute", from: FROM, to: TO } });
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    const { container } = renderWithQueryClient(<SensorGraphWidget widget={widget("SensorGraph", { timeRangeHours: 1 }, "s1")} />);
    await waitFor(() => expect(container.querySelector("path.recharts-line-curve")).not.toBeNull());

    await waitFor(() => expect(labels(container, ".recharts-label")).toContain("温度 (℃)"));
    // 回転（縦書き）して、左の端に置く
    const text = [...container.querySelectorAll(".recharts-label")].find((e) => e.textContent === "温度 (℃)") as SVGTextElement;
    expect(text.closest("[transform]")?.getAttribute("transform") ?? text.getAttribute("transform") ?? "").toMatch(/rotate\(-90/);
    expect(container.querySelector(".recharts-legend-item-text")?.textContent).toBe("温度");
  });

  it("目盛りの線は実線（破線でない）で、縦軸・横軸の線は描かない", async () => {
    useTimeRangeStore.setState({ range: { mode: "absolute", from: FROM, to: TO } });
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    const { container } = renderWithQueryClient(<SensorGraphWidget widget={widget("SensorGraph", { timeRangeHours: 1 }, "s1")} />);
    await waitFor(() => expect(container.querySelector("path.recharts-line-curve")).not.toBeNull());

    const grids = container.querySelectorAll(".recharts-cartesian-grid");
    expect(grids.length).toBeGreaterThanOrEqual(2); // 主（横＋縦）と副（縦）
    expect(container.querySelectorAll(".recharts-cartesian-grid line[stroke-dasharray]")).toHaveLength(0);
    expect(container.querySelector(".recharts-yAxis .recharts-cartesian-axis-line")).toBeNull();
    expect(container.querySelector(".recharts-xAxis .recharts-cartesian-axis-line")).toBeNull();
  });

  it("設定「目盛りの線」を切ると、目盛りの線を出さない。線の太さの既定は 2", async () => {
    useTimeRangeStore.setState({ range: { mode: "absolute", from: FROM, to: TO } });
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    const { container } = renderWithQueryClient(
      <SensorGraphWidget widget={widget("SensorGraph", { timeRangeHours: 1, showGrid: false }, "s1")} />,
    );
    await waitFor(() => expect(container.querySelector("path.recharts-line-curve")).not.toBeNull());
    expect(container.querySelectorAll(".recharts-cartesian-grid line")).toHaveLength(0);
    expect(container.querySelector("path.recharts-line-curve")?.getAttribute("stroke-width")).toBe("2");
  });
});

describe("グラフの見た目（複数のグラフ）", () => {
  it("単位の違う 2 つは、左右の端に縦書きで、それぞれ「温度 (℃)」と、種類名が決まらない % は単位だけ「%」", async () => {
    useTimeRangeStore.setState({ range: { mode: "absolute", from: FROM, to: TO } });
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C"), sensor("s2", "湿度", "%")]);
    mockReadings();
    const { container } = renderWithQueryClient(
      <MultiSensorComparisonWidget widget={widget("MultiSensorComparison", { sensorIds: ["s1", "s2"], timeRangeHours: 1, showLegendTable: false })} />,
    );
    await waitFor(() => expect(container.querySelectorAll("path.recharts-line-curve").length).toBe(2));

    await waitFor(() => expect(labels(container, ".recharts-label")).toEqual(expect.arrayContaining(["温度 (℃)", "%"])));
    // 凡例は、下の短い線と名前だけ
    expect(labels(container, ".recharts-legend-item-text")).toEqual(["温度", "湿度"]);
  });

  it("単位が同じ 2 つを同じ軸に載せるときは、単位から決めた種類名 1 つ（「温度 (℃)」）。単位が混ざる軸は、名前を並べて単位なし", async () => {
    useTimeRangeStore.setState({ range: { mode: "absolute", from: FROM, to: TO } });
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C"), sensor("s2", "室温", "°C")]);
    mockReadings();
    const { container } = renderWithQueryClient(
      <MultiSensorComparisonWidget widget={widget("MultiSensorComparison", { sensorIds: ["s1", "s2"], timeRangeHours: 1 })} />,
    );
    await waitFor(() => expect(container.querySelectorAll("path.recharts-line-curve").length).toBe(2));
    await waitFor(() => expect(labels(container, ".recharts-label")).toEqual(["温度 (℃)"]));
  });

  it("1 つの軸に単位が混ざるとき（dBm と %）は、センサー名を並べ、単位は付けない", async () => {
    useTimeRangeStore.setState({ range: { mode: "absolute", from: FROM, to: TO } });
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "電波", "dBm"), sensor("s2", "湿度", "%")]);
    mockReadings();
    const { container } = renderWithQueryClient(
      <MultiSensorComparisonWidget widget={widget("MultiSensorComparison", { sensorIds: ["s1", "s2"], timeRangeHours: 1, axisSides: { s1: "left", s2: "left" } })} />,
    );
    await waitFor(() => expect(container.querySelectorAll("path.recharts-line-curve").length).toBe(2));
    await waitFor(() => expect(labels(container, ".recharts-label")).toEqual(["電波・湿度"]));
  });
});

describe("データが無い範囲でも、目盛りを残す（◀ で先へ送ったとき・データの無い期間）", () => {
  // BUCKETS に無いセンサーは、データ 0 件を返す
  // 目盛りの文字は、軸の外の層に描かれる。時刻（「09:00:00」）は横軸、それ以外（数）は縦軸
  const allTicks = (container: HTMLElement) => labels(container, "text.recharts-cartesian-axis-tick-value");
  const yTicks = (container: HTMLElement) => allTicks(container).filter((text) => !text?.includes(":"));
  const xTicks = (container: HTMLElement) => allTicks(container).filter((text) => text?.includes(":"));

  it("ふつうのグラフ: 縦軸は 0〜1、横軸は時刻の目盛りが出る", async () => {
    useTimeRangeStore.setState({ range: { mode: "absolute", from: FROM, to: TO } });
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s9", "温度", "°C")]);
    mockReadings();
    const { container } = renderWithQueryClient(<SensorGraphWidget widget={widget("SensorGraph", { timeRangeHours: 1 }, "s9")} />);
        await waitFor(() => expect(yTicks(container)).toContain("1"));
    expect(yTicks(container)).toContain("0");
    expect(xTicks(container).length).toBeGreaterThan(0);
  });

  it("複数のグラフ: 縦軸は 0〜1、横軸は時刻の目盛りが出る", async () => {
    useTimeRangeStore.setState({ range: { mode: "absolute", from: FROM, to: TO } });
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s8", "温度", "°C"), sensor("s9", "室温", "°C")]);
    mockReadings();
    const { container } = renderWithQueryClient(<MultiSensorComparisonWidget widget={widget("MultiSensorComparison", { sensorIds: ["s8", "s9"] })} />);
    await waitFor(() => expect(yTicks(container)).toContain("1"));
    expect(yTicks(container)).toContain("0");
    await waitFor(() => expect(xTicks(container).length).toBeGreaterThan(0));
  });
});
