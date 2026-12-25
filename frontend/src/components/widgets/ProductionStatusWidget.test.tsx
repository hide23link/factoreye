import { afterEach, describe, expect, it, vi } from "vitest";

import { act, renderWithQueryClient, screen } from "../../test/test-utils";
import type { Sensor, Widget } from "../../types";
import { ProductionStatusWidget } from "./ProductionStatusWidget";

vi.mock("../../lib/api", () => ({
  fetchSensors: vi.fn(),
  fetchLatestReadings: vi.fn(),
  fetchSensorReadingsAggregate: vi.fn(),
}));

import * as api from "../../lib/api";

const sensor: Sensor = {
  id: "s1",
  name: "テスト機械1号機 生産数",
  ingestKey: "machine1-production",
  unit: "個",
  thresholdMinWarning: null,
  thresholdMinCritical: null,
  thresholdMaxWarning: null,
  thresholdMaxCritical: null,
  thresholdDeadBand: 0,
  enabled: true,
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
};

/** 今から minutes 分前の受信 1 件 */
const reading = (value: number, minutes = 0) => ({
  readings: [{ sensorId: "s1", value, recordedAt: new Date(Date.now() - minutes * 60_000).toISOString() }],
  total: 1,
});

function makeWidget(config: Widget["config"] = {}): Widget {
  return {
    id: "w1",
    dashboardId: "d1",
    sensorId: "s1",
    type: "ProductionStatus",
    gridColumn: 1,
    gridRow: 1,
    gridWidth: 4,
    gridHeight: 4,
    config,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ProductionStatusWidget", () => {
  it("閾値を超えていれば稼働中、直近1時間/本日累計を表示する", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.fetchLatestReadings).mockResolvedValue(reading(5));
    vi.mocked(api.fetchSensorReadingsAggregate)
      .mockResolvedValueOnce({ sum: 42, count: 10 }) // 直近1時間
      .mockResolvedValueOnce({ sum: 300, count: 50 }); // 本日累計

    renderWithQueryClient(<ProductionStatusWidget widget={makeWidget({ onThreshold: 0 })} />);

    expect(await screen.findByText("稼働中")).toBeInTheDocument();
    expect(await screen.findByText("42")).toBeInTheDocument();
    expect(await screen.findByText("300")).toBeInTheDocument();
  });

  it("今の値は、部品がいくつあっても、全センサー分を 1 回だけ取りに行く", async () => {
    vi.mocked(api.fetchLatestReadings).mockClear();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.fetchLatestReadings).mockResolvedValue(reading(0));
    vi.mocked(api.fetchSensorReadingsAggregate).mockResolvedValue({ sum: 0, count: 0 });

    renderWithQueryClient(
      <>
        {["w1", "w2", "w3"].map((id) => (
          <ProductionStatusWidget key={id} widget={{ ...makeWidget(), id }} />
        ))}
      </>,
    );

    expect(await screen.findAllByText("停止中")).toHaveLength(3);
    expect(api.fetchLatestReadings).toHaveBeenCalledTimes(1);
  });

  it("1 件だけでも、しきい値以下なら停止中、超えれば稼働中（件数が少なくても判定は同じ）", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.fetchLatestReadings).mockResolvedValue(reading(5));
    vi.mocked(api.fetchSensorReadingsAggregate).mockResolvedValue({ sum: 0, count: 0 });

    renderWithQueryClient(<ProductionStatusWidget widget={makeWidget({ onThreshold: 5 })} />);

    expect(await screen.findByText("停止中")).toBeInTheDocument();
  });

  it("dailyTarget未設定時は達成率を表示しない", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.fetchLatestReadings).mockResolvedValue(reading(0));
    vi.mocked(api.fetchSensorReadingsAggregate).mockResolvedValue({ sum: 0, count: 0 });

    renderWithQueryClient(<ProductionStatusWidget widget={makeWidget()} />);

    await screen.findByText("停止中");
    expect(screen.queryByText(/目標達成率/)).not.toBeInTheDocument();
  });

  it("dailyTarget設定時は達成率を計算して表示する", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.fetchLatestReadings).mockResolvedValue(reading(0));
    vi.mocked(api.fetchSensorReadingsAggregate)
      .mockResolvedValueOnce({ sum: 0, count: 0 }) // 直近1時間
      .mockResolvedValueOnce({ sum: 50, count: 10 }); // 本日累計

    renderWithQueryClient(
      <ProductionStatusWidget widget={makeWidget({ dailyTarget: 200 })} />,
    );

    expect(await screen.findByText(/目標達成率: 25%/)).toBeInTheDocument();
  });

  it("センサー未設定ならメッセージを表示する", () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);

    renderWithQueryClient(
      <ProductionStatusWidget widget={{ ...makeWidget(), sensorId: null }} />,
    );
    expect(screen.getByText("センサーが設定されていません")).toBeInTheDocument();
  });

  it("稼働中は緑のカードで歯車が回る（motion-safe）。停止中は灰色で、歯車は回らない", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.fetchSensorReadingsAggregate).mockResolvedValue({ sum: 1, count: 1 });
    vi.mocked(api.fetchLatestReadings).mockResolvedValue(reading(5));
    const running = renderWithQueryClient(<ProductionStatusWidget widget={makeWidget()} />);
    expect(await screen.findByText("稼働中")).toBeInTheDocument();
    expect(running.container.firstElementChild).toHaveClass("border-green-500");
    expect(running.container.querySelector("g.motion-safe\\:animate-spin")).not.toBeNull();
    running.unmount();

    vi.mocked(api.fetchLatestReadings).mockResolvedValue(reading(0));
    const stopped = renderWithQueryClient(<ProductionStatusWidget widget={makeWidget({ onThreshold: 0 })} />);
    expect(await screen.findByText("停止中")).toBeInTheDocument();
    expect(stopped.container.firstElementChild).not.toHaveClass("border-green-500");
    expect(stopped.container.querySelector("g.motion-safe\\:animate-spin")).toBeNull();
  });

  it("最後の受信が 15 分より古ければ、稼働中にせず「受信なし」（歯車も回らない）", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.fetchSensorReadingsAggregate).mockResolvedValue({ sum: 1, count: 1 });
    vi.mocked(api.fetchLatestReadings).mockResolvedValue(reading(5, 16));

    const view = renderWithQueryClient(<ProductionStatusWidget widget={makeWidget()} />);

    expect(await screen.findByText("受信なし")).toBeInTheDocument();
    expect(screen.queryByText("稼働中")).not.toBeInTheDocument();
    expect(view.container.querySelector("g.motion-safe\\:animate-spin")).toBeNull();
  });

  it("直近 1 時間に受信が 1 件も無ければ「受信なし」（停止中とは言わない）", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.fetchSensorReadingsAggregate).mockResolvedValue({ sum: 0, count: 0 });
    vi.mocked(api.fetchLatestReadings).mockResolvedValue({ readings: [], total: 0 });

    renderWithQueryClient(<ProductionStatusWidget widget={makeWidget()} />);

    expect(await screen.findByText("受信なし")).toBeInTheDocument();
    expect(screen.queryByText("停止中")).not.toBeInTheDocument();
  });

  it("開いたままで受信が止まったら、15 分を過ぎた所で「受信なし」に変わる", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.fetchSensorReadingsAggregate).mockResolvedValue({ sum: 1, count: 1 });
    vi.mocked(api.fetchLatestReadings).mockResolvedValue(reading(5, 14));
    renderWithQueryClient(<ProductionStatusWidget widget={makeWidget()} />);
    expect(await screen.findByText("稼働中")).toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(2 * 60_000));

    expect(screen.getByText("受信なし")).toBeInTheDocument();
    vi.useRealTimers();
  });
});
