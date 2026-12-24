import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as api from "../lib/api";
import { newLine } from "../lib/line-definition";
import { useLineData } from "./useLineData";

vi.mock("../lib/api", async (original) => ({ ...(await original<typeof api>()), fetchSensors: vi.fn(), fetchLatestReadings: vi.fn(), fetchSensorReadingsDownsampled: vi.fn() }));

const DAY = 86_400_000;

/** 30 時間前に電源が切れた機器: 最後の受信より前は、5 秒ごとに passes(i) を送っていた */
function powerOff(passes: (i: number) => number) {
  const last = Date.now() - 2 * DAY;
  vi.mocked(api.fetchSensors).mockResolvedValue([{ id: "c", name: "個数", deviceId: null }] as Awaited<ReturnType<typeof api.fetchSensors>>);
  vi.mocked(api.fetchLatestReadings).mockResolvedValue({ readings: [{ sensorId: "c", value: 0, recordedAt: new Date(last).toISOString() }], total: 1 } as Awaited<ReturnType<typeof api.fetchLatestReadings>>);
  vi.mocked(api.fetchSensorReadingsDownsampled).mockImplementation(async (_id, from, to) => {
    const buckets = Array.from({ length: 100 }, (_, i) => ({ at: last - (99 - i) * 5000, value: passes(i) }))
      .filter(({ at }) => at >= Date.parse(from) && at <= Date.parse(to))
      .map(({ at, value }) => ({ start: new Date(at).toISOString(), min: value, avg: value, max: value, count: 1 }));
    return { bucketSeconds: 5, buckets };
  });
}

function read() {
  const line = newLine("a");
  line.stages[0].stations[0].countSensorId = "c";
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  // 実行する時刻に左右されないように、24 時間の直にする
  const shifts = [{ name: "終日", start: "00:00", end: "00:00", breaks: [] }];
  return renderHook(() => useLineData(line, shifts), { wrapper });
}

describe("前日からの電源断", () => {
  beforeEach(() => vi.clearAllMocks());

  it("0 を送っていた機器は、本日の受信がなくても通信なし", async () => {
    powerOff((i) => i % 2);
    const { result } = read();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.summary.state).toBe("offline");
  });

  it("物が通ったときだけ送るセンサーは、停止のまま", async () => {
    powerOff(() => 1);
    const { result } = read();
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.summary.state).not.toBe("offline");
  });
});
