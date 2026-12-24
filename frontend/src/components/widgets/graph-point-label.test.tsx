/**
 * ふつうのグラフ・複数のグラフが、マウスを重ねた点の横の値の札（PointValueLabel）を、正しくつないでいるかの試験。
 * 札の部品単体の試験は PointValueLabel.test.tsx。ここは、ウィジェットが線ごとの点・縦軸・換算前の値を正しく渡すかを見る。
 *
 * jsdom ではグラフの大きさが 0 になるので、ResponsiveContainer を固定の大きさ（600×300）にする。
 * 線の位置は、描かれた線（path）の座標から読む（座標の計算を試験に書かないため）。
 */
import { cloneElement, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fireEvent, renderWithQueryClient, screen, waitFor } from "../../test/test-utils";
import type { Sensor, Widget } from "../../types";
import { DEFAULT_RANGE } from "../../lib/timeRange";
import { useTimeRangeStore } from "../../store/useTimeRangeStore";
import { MultiSensorComparisonWidget } from "./MultiSensorComparisonWidget";
import { SensorGraphWidget } from "./SensorGraphWidget";
import type { LinkGraphView } from "./graph-parts";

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

/** i 番目の線の、n 番目の点の位置（描かれた path の "M x,y L x,y …" から読む）。面グラフは、塗りでなく線（recharts-area-curve）を選ぶ */
function pointOf(
  container: HTMLElement,
  i: number,
  n = 0,
  selector = "path.recharts-line-curve",
): { x: number; y: number } {
  const path = container.querySelectorAll(selector)[i];
  const points = [...(path?.getAttribute("d") ?? "").matchAll(/[ML]\s*([\d.]+)[ ,]\s*([\d.]+)/g)];
  if (!points[n]) throw new Error(`線 ${i} の ${n} 番目の点の座標が読めない`);
  return { x: Number(points[n][1]), y: Number(points[n][2]) };
}

/** グラフを包む要素の上で、位置（svg の左上からの px。jsdom では svg の左上が (0, 0)）にマウスを動かす */
function hoverAt(container: HTMLElement, point: { x: number; y: number }) {
  const wrapper = container.querySelector("svg.recharts-surface")?.parentElement
    ?.parentElement as HTMLElement;
  fireEvent.pointerMove(wrapper, { clientX: point.x, clientY: point.y, pointerType: "mouse" });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useTimeRangeStore.setState({ range: DEFAULT_RANGE });
});

function useFixedRange() {
  useTimeRangeStore.setState({ range: { mode: "absolute", from: FROM, to: TO } });
}

describe("値の札のつなぎ込み（ふつうのグラフ）", () => {
  it("線の点にマウスを重ねると、値・単位の札が出る。縦線は無く、札は最前面の層にある", async () => {
    useFixedRange();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    const { container } = renderWithQueryClient(
      <SensorGraphWidget widget={widget("SensorGraph", { timeRangeHours: 1 }, "s1")} />,
    );
    await waitFor(() => expect(container.querySelector("path.recharts-line-curve")).not.toBeNull());

    hoverAt(container, pointOf(container, 0));
    const label = await screen.findByTestId("point-value-label");
    expect(label.textContent).toContain("10 ℃");
    // マウス位置の縦線（共有カーソルの線・recharts のカーソル）は描かない
    expect(screen.queryByTestId("shared-cursor")).not.toBeInTheDocument();
    expect(container.querySelector(".recharts-tooltip-cursor")).toBeNull();
    // recharts 3 は線を重なり順で描くので、札は最前面（label）の層に置く。層の外だと、線の下に隠れる
    expect(label.closest('[class*="recharts-zIndex-layer_2000"]')).not.toBeNull();
  });

  it("指の画面では、線から縦に離れた所を押しても札が出る", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("coarse"), addEventListener: () => {}, removeEventListener: () => {} }));
    useFixedRange();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    const { container } = renderWithQueryClient(<SensorGraphWidget widget={widget("SensorGraph", { timeRangeHours: 1 }, "s1")} />);
    await waitFor(() => expect(container.querySelector("path.recharts-line-curve")).not.toBeNull());
    const point = pointOf(container, 0);
    const wrapper = container.querySelector("svg.recharts-surface")?.parentElement?.parentElement as HTMLElement;

    fireEvent.click(wrapper, { clientX: point.x, clientY: point.y + 90 });

    expect((await screen.findByTestId("point-value-label")).textContent).toContain("10 ℃");
  });

  it("リンクの画面（linkView）でも札が出る（以前は、点が光るだけで数字が出なかった）", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    const linkView: LinkGraphView = {
      bounds: { from: FROM, to: TO },
      fetchBounds: { from: FROM, to: TO },
      live: false,
      cursorTime: null,
    };
    const { container } = renderWithQueryClient(
      <SensorGraphWidget widget={widget("SensorGraph", {}, "s1")} linkView={linkView} />,
    );
    await waitFor(() => expect(container.querySelector("path.recharts-line-curve")).not.toBeNull());

    hoverAt(container, pointOf(container, 0));
    expect((await screen.findByTestId("point-value-label")).textContent).toContain("10 ℃");
  });

  it("設定「ツールチップ」を切ると、札を出さない", async () => {
    useFixedRange();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "温度", "°C")]);
    mockReadings();
    const { container } = renderWithQueryClient(
      <SensorGraphWidget
        widget={widget("SensorGraph", { timeRangeHours: 1, showTooltip: false }, "s1")}
      />,
    );
    await waitFor(() => expect(container.querySelector("path.recharts-line-curve")).not.toBeNull());
    hoverAt(container, pointOf(container, 0));
    expect(screen.queryByTestId("point-value-label")).not.toBeInTheDocument();
  });
});

describe("値の札のつなぎ込み（複数のグラフ）", () => {
  it("0〜100% にそろえたグラフでは、線は換算後の高さだが、札には換算前の値を出す", async () => {
    useFixedRange();
    vi.mocked(api.fetchSensors).mockResolvedValue([
      sensor("s1", "温度", "°C"),
      sensor("s2", "湿度", "°C"),
    ]);
    mockReadings();
    const { container } = renderWithQueryClient(
      <MultiSensorComparisonWidget
        widget={widget("MultiSensorComparison", {
          sensorIds: ["s1", "s2"],
          timeRangeHours: 1,
          axisMode: "normalized",
        })}
      />,
    );
    await waitFor(() =>
      expect(container.querySelectorAll("path.recharts-line-curve").length).toBe(2),
    );

    // s2 の 15 分の点（400。換算後は 100%）。札は換算前の 400 を出す（100% ではない）
    hoverAt(container, pointOf(container, 1, 1));
    const text = (await screen.findByTestId("point-value-label")).textContent ?? "";
    expect(text).toContain("湿度");
    expect(text).toContain("400 ℃");
  });

  it("単位が違う 2 つのセンサー（左右 2 軸）は、右の軸のセンサーの点にも、その値の札が出る", async () => {
    useFixedRange();
    vi.mocked(api.fetchSensors).mockResolvedValue([
      sensor("s1", "温度", "°C"),
      sensor("s2", "湿度", "%"),
    ]);
    mockReadings();
    const { container } = renderWithQueryClient(
      <MultiSensorComparisonWidget
        widget={widget("MultiSensorComparison", { sensorIds: ["s1", "s2"], timeRangeHours: 1 })}
      />,
    );
    await waitFor(() =>
      expect(container.querySelectorAll("path.recharts-line-curve").length).toBe(2),
    );

    // 右の軸（s2）の 15 分の点。縦軸を取り違える（左の軸の目盛りで高さを求める）と、別の線の点か、何も出ないことになる
    hoverAt(container, pointOf(container, 1, 1));
    const text = (await screen.findByTestId("point-value-label")).textContent ?? "";
    expect(text).toContain("湿度");
    expect(text).toContain("400 %");
    // 左の軸（s1）の点
    hoverAt(container, pointOf(container, 0));
    await waitFor(() =>
      expect(screen.getByTestId("point-value-label").textContent).toContain("10 ℃"),
    );
  });

  it("積み上げ（面）は、積み上げた線の高さの点に札が出る。値は、そのセンサー自身の値", async () => {
    useFixedRange();
    vi.mocked(api.fetchSensors).mockResolvedValue([
      sensor("s1", "温度", "°C"),
      sensor("s2", "湿度", "°C"),
    ]);
    // 積み上げの差が大きく出るよう、s1 を大きな値（500）にする。s2 の線は、s1 の上に積んだ高さ（15 分で 500 + 400 = 900）にある
    mockReadings();
    vi.mocked(api.fetchSensorReadingsDownsampled).mockImplementation(async (sensorId) => ({
      bucketSeconds: 60,
      buckets: (sensorId === "s1"
        ? ([
            [10, 500],
            [15, 500],
            [20, 500],
          ] as const)
        : BUCKETS.s2
      ).map(([minute, value]) => ({
        start: new Date(FROM + minute * 60_000).toISOString(),
        min: value,
        max: value,
        avg: value,
        count: 1,
      })),
    }));
    const { container } = renderWithQueryClient(
      <MultiSensorComparisonWidget
        widget={widget("MultiSensorComparison", {
          sensorIds: ["s1", "s2"],
          timeRangeHours: 1,
          graphType: "area",
          stack: "normal",
        })}
      />,
    );
    await waitFor(() =>
      expect(container.querySelectorAll("path.recharts-area-curve").length).toBe(2),
    );
    // データの読み込み前（値の無い行）の空の線ではなく、点の並んだ線になるまで待つ
    await waitFor(() => expect(container.querySelectorAll("path.recharts-area-curve")[1]?.getAttribute("d") ?? "").toMatch(/L/));

    // 2 番目（s2）の線の 15 分の点にマウスを重ねる。積み上げの高さ（900）を使わず、値そのもの（400）の高さで探すと、点が見つからず札が出ない
    hoverAt(container, pointOf(container, 1, 1, "path.recharts-area-curve"));
    const text = (await screen.findByTestId("point-value-label")).textContent ?? "";
    expect(text).toContain("湿度");
    expect(text).toContain("400 ℃");
  });
});
