import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Sensor } from "../types";
import { useSensorSnapshot } from "./useSensorSnapshot";

vi.mock("../lib/api", () => ({
  fetchLatestReadings: vi.fn(),
  fetchSensorReadingsAggregate: vi.fn(),
  fetchSensorReadingsDownsampled: vi.fn(),
}));

import * as api from "../lib/api";

function sensor(name: string, unit: string, over: Partial<Sensor> = {}): Sensor {
  return {
    id: "s",
    name,
    ingestKey: name,
    unit,
    thresholdMinWarning: null,
    thresholdMinCritical: null,
    thresholdMaxWarning: 80,
    thresholdMaxCritical: 90,
    thresholdDeadBand: 0,
    enabled: true,
    createdAt: "",
    updatedAt: "",
    ...over,
  };
}

const readings = (...values: number[]) => ({
  readings: values.map((value, i) => ({ id: i, sensorId: "s", value, recordedAt: new Date().toISOString() })),
  total: values.length,
});

function run(target: Sensor, enabled = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useSensorSnapshot(target, enabled), { wrapper });
}

describe("useSensorSnapshot", () => {
  beforeEach(() => {
    vi.mocked(api.fetchLatestReadings).mockReset();
    vi.mocked(api.fetchSensorReadingsAggregate).mockReset();
    vi.mocked(api.fetchSensorReadingsAggregate).mockResolvedValue({ sum: 1234.4, count: 5 });
    vi.mocked(api.fetchSensorReadingsDownsampled).mockReset();
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({ bucketSeconds: 600, buckets: [] });
  });

  it("計測値: 最新の値と、しきい値に応じた点の色。推移線は 6 時間を区間に分けた平均（古い順）", async () => {
    vi.mocked(api.fetchLatestReadings).mockResolvedValue(readings(95));
    const bucket = (start: string, avg: number) => ({ start, avg, min: avg, max: avg, count: 1 });
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({
      bucketSeconds: 600,
      buckets: [bucket("2026-10-23T00:00:00Z", 70), bucket("2026-10-23T00:10:00Z", 95)],
    });
    const { result } = run(sensor("温度", "℃"));
    await waitFor(() => expect(result.current.shown).toBe("95"));
    expect(result.current.dotClass).toBe("bg-red-600");
    await waitFor(() => expect(result.current.series).toEqual([70, 95]));
    // 推移線は 36 区間で頼む
    expect(vi.mocked(api.fetchSensorReadingsDownsampled).mock.calls[0][3]).toBe(36);
  });

  it("軽故障のしきい値を超えると橙、正常は緑", async () => {
    vi.mocked(api.fetchLatestReadings).mockResolvedValue(readings(85));
    const warn = run(sensor("温度", "℃"));
    await waitFor(() => expect(warn.result.current.dotClass).toBe("bg-amber-500"));

    vi.mocked(api.fetchLatestReadings).mockResolvedValue(readings(50));
    const ok = run(sensor("温度2", "℃"));
    await waitFor(() => expect(ok.result.current.dotClass).toBe("bg-green-600"));
  });

  it("稼働: 値が 0 より大きければ「稼働中」（緑）、0 なら「停止中」（赤）", async () => {
    vi.mocked(api.fetchLatestReadings).mockResolvedValue(readings(1));
    const on = run(sensor("搬送機 稼働", ""));
    await waitFor(() => expect(on.result.current.shown).toBe("稼働中"));
    expect(on.result.current.dotClass).toBe("bg-green-600");

    vi.mocked(api.fetchLatestReadings).mockResolvedValue(readings(0));
    const off = run(sensor("搬送機2 稼働", ""));
    await waitFor(() => expect(off.result.current.shown).toBe("停止中"));
    expect(off.result.current.dotClass).toBe("bg-red-600");
  });

  it("稼働: 最後の受信が 15 分より古ければ、稼働中にせず「受信なし」（灰色）", async () => {
    const old = new Date(Date.now() - 16 * 60_000).toISOString();
    vi.mocked(api.fetchLatestReadings).mockResolvedValue({ readings: [{ sensorId: "s", value: 1, recordedAt: old }], total: 1 });
    const { result } = run(sensor("搬送機 稼働", ""));
    await waitFor(() => expect(result.current.shown).toBe("受信なし"));
    expect(result.current.dotClass).toBe("bg-gray-400");
  });

  it.each([
    ["温度", "℃"],
    ["間隔", "秒"],
    ["ライン1 生産数", "個"],
  ])("%s: 受信が止まっていれば、点は灰色（しきい値の外の値でも、正常の値でも）", async (name, unit) => {
    const old = new Date(Date.now() - 16 * 60_000).toISOString();
    for (const value of [50, 95]) {
      vi.mocked(api.fetchLatestReadings).mockClear();
      vi.mocked(api.fetchLatestReadings).mockResolvedValue({ readings: [{ sensorId: "s", value, recordedAt: old }], total: 1 });
      const { result, unmount } = run(sensor(name, unit));
      // 計測値は、最後の値を出したまま
      await waitFor(() => expect(result.current.shown).toBe(unit === "個" ? "1,234" : String(value)));
      await waitFor(() => expect(api.fetchLatestReadings).toHaveBeenCalled());
      expect(result.current.dotClass).toBe("bg-gray-400");
      unmount();
    }
  });

  it("生産数: 推移線は区間の合計（平均 × 件数）", async () => {
    vi.mocked(api.fetchLatestReadings).mockResolvedValue(readings(3));
    const bucket = (start: string, avg: number, count: number) => ({ start, avg, min: avg, max: avg, count });
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({
      bucketSeconds: 600,
      buckets: [bucket("2026-10-23T00:00:00Z", 2, 5), bucket("2026-10-23T00:10:00Z", 3, 4)],
    });
    const { result } = run(sensor("ライン1 生産数", "個"));
    await waitFor(() => expect(result.current.series).toEqual([10, 12]));
  });

  it("生産数: 最新の値ではなく、本日の累計を出す", async () => {
    vi.mocked(api.fetchLatestReadings).mockResolvedValue(readings(3));
    const { result } = run(sensor("ライン1 生産数", "個"));
    await waitFor(() => expect(result.current.shown).toBe("1,234"));
  });

  it("画面に見えていない（enabled=false）あいだは取得しない。値は「—」で灰色", () => {
    const { result } = run(sensor("温度", "℃"), false);
    // 今の値は全センサー分を 1 回で取るので、ここでは数えない
    expect(api.fetchSensorReadingsAggregate).not.toHaveBeenCalled();
    expect(result.current.shown).toBe("—");
    expect(result.current.dotClass).toBe("bg-gray-400");
  });
});
