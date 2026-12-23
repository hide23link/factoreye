import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithQueryClient, screen } from "../../test/test-utils";
import type { Sensor, Widget } from "../../types";
import { LineMonitorWidget } from "./LineMonitorWidget";

vi.mock("../../lib/api", () => ({
  fetchSensors: vi.fn(),
  fetchSensorReadings: vi.fn(),
  fetchSensorReadingsAggregate: vi.fn(),
  fetchLatestReadings: vi.fn(),
}));

import * as api from "../../lib/api";

const widget = { id: "w", type: "LineMonitor", sensorId: "cycle", config: { sensorIds: ["cycle"], countSensorIds: ["count"], lineBaseSeconds: 7.5 } } as unknown as Widget;
const sensor = (id: string, deviceId: string | null = null) => ({ id, name: id, unit: id === "count" ? "個" : "秒", deviceId }) as Sensor;

/** 今から secondsAgo 秒前の受信 */
const reading = (sensorId: string, secondsAgo: number, value: number) => ({ sensorId, value, recordedAt: new Date(Date.now() - secondsAgo * 1000).toISOString() });

/** 通過数は 5 秒ごとに届き、最後の通過が passAgo 秒前、最後の受信が seenAgo 秒前（API と同じ新しい順） */
function setup(options: { passAgo: number; seenAgo: number; idleSends?: boolean; sensors?: Sensor[]; latest?: ReturnType<typeof reading>[] }) {
  const { passAgo, seenAgo, idleSends = true, sensors = [sensor("cycle"), sensor("count")], latest = [] } = options;
  const counts: ReturnType<typeof reading>[] = [];
  for (let ago = seenAgo; ago <= seenAgo + 300; ago += 5) {
    // 200 秒前ごろに短い空きを入れる（通過していても、0 が届く機器と分かるように）
    const gap = ago > seenAgo + 200 && ago <= seenAgo + 210;
    const value = ago >= passAgo && !gap ? 1 : 0;
    if (idleSends || value > 0) counts.push(reading("count", ago, value));
  }
  const cycles = counts.filter((r) => r.value > 0).map((r) => ({ ...r, sensorId: "cycle", value: 7.5 }));
  vi.mocked(api.fetchSensors).mockResolvedValue(sensors);
  vi.mocked(api.fetchSensorReadings).mockImplementation(async (id) => ({ readings: id === "count" ? counts : cycles, total: 0 }));
  vi.mocked(api.fetchSensorReadingsAggregate).mockResolvedValue({ sum: 10, count: 10 });
  vi.mocked(api.fetchLatestReadings).mockResolvedValue({ readings: latest, total: latest.length });
  renderWithQueryClient(<LineMonitorWidget widget={widget} />);
}

const state = async () => (await screen.findByTestId("line-state")).textContent;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("LineMonitorWidget の停止と通信なし", () => {
  it("0 を送り続けている間に通過がなければ停止", async () => {
    setup({ passAgo: 100, seenAgo: 2 });
    expect(await state()).toMatch(/停止/);
    expect(screen.queryByText(/区別できません/)).not.toBeInTheDocument();
  });

  it("受信が途切れたら通信なし", async () => {
    setup({ passAgo: 100, seenAgo: 90 });
    expect(await state()).toBe("? 通信なし");
  });

  it("途切れて30秒になるまでは、停止と出さない", async () => {
    setup({ passAgo: 28, seenAgo: 28 });
    expect(await state()).not.toMatch(/停止|通信なし/);
  });

  it("同じ機器のほかのセンサーが届いていれば、通信なしにしない", async () => {
    setup({ passAgo: 100, seenAgo: 90, sensors: [sensor("cycle", "d"), sensor("count", "d"), sensor("temp", "d")], latest: [reading("temp", 1, 20)] });
    expect(await state()).toMatch(/停止/);
  });

  it("通ったときだけ送るセンサーは停止のままで、区別できないと出す", async () => {
    setup({ passAgo: 100, seenAgo: 100, idleSends: false });
    expect(await state()).toMatch(/停止/);
    expect(screen.getByText(/区別できません/)).toBeInTheDocument();
  });

  it("終わった停止は、回数だけでなく履歴にも出す", async () => {
    // 通過がない時間が 150〜50 秒前にあり、今は流れている
    const counts = Array.from({ length: 60 }, (_, i) => i * 5 + 1).map((ago) => reading("count", ago, ago > 50 && ago < 150 ? 0 : 1));
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor("cycle"), sensor("count")]);
    vi.mocked(api.fetchSensorReadings).mockImplementation(async (id) => ({ readings: id === "count" ? counts : [], total: 0 }));
    vi.mocked(api.fetchSensorReadingsAggregate).mockResolvedValue({ sum: 10, count: 10 });
    vi.mocked(api.fetchLatestReadings).mockResolvedValue({ readings: [], total: 0 });
    renderWithQueryClient(<LineMonitorWidget widget={widget} />);
    expect(await state()).not.toMatch(/停止|通信なし/);
    expect(screen.getByRole("cell", { name: /^cycle 停止 \d+秒$/ })).toBeInTheDocument();
    expect(screen.queryByText("停止・遅れはありません")).not.toBeInTheDocument();
  });

  it("下流が止まっていれば、上流が流れていても停止", async () => {
    const two = { ...widget, config: { sensorIds: ["up", "cycle"], countSensorIds: ["upcount", "count"], lineBaseSeconds: 7.5 } } as Widget;
    const times = Array.from({ length: 60 }, (_, i) => i * 5 + 1);
    vi.mocked(api.fetchSensors).mockResolvedValue(["up", "upcount", "cycle", "count"].map((id) => sensor(id)));
    vi.mocked(api.fetchSensorReadings).mockImplementation(async (id) => ({
      readings: id === "upcount" ? times.map((ago) => reading(id, ago, 1)) : id === "count" ? times.map((ago) => reading(id, ago, ago > 100 ? 1 : 0)) : [],
      total: 0,
    }));
    vi.mocked(api.fetchSensorReadingsAggregate).mockResolvedValue({ sum: 10, count: 10 });
    vi.mocked(api.fetchLatestReadings).mockResolvedValue({ readings: [], total: 0 });
    renderWithQueryClient(<LineMonitorWidget widget={two} />);
    expect(await state()).toMatch(/停止/);
    expect(screen.getByRole("img", { name: "ライン全体図（停止）" })).toHaveTextContent("up運転中");
  });
});
