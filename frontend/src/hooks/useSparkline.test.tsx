import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSparkline } from "./useSparkline";

vi.mock("../lib/api", () => ({ fetchSensorReadingsDownsampled: vi.fn() }));

import * as api from "../lib/api";

// 12:03:20（区間 10 分の途中）
const NOW = Date.UTC(2026, 10, 30, 3, 3, 20);

function run(sensorId: string | null, hours = 6, points = 36) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useSparkline(sensorId, hours, points), { wrapper });
}

describe("useSparkline", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
    vi.mocked(api.fetchSensorReadingsDownsampled).mockReset();
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({
      bucketSeconds: 600,
      buckets: [
        { start: "2026-11-30T02:50:00.000Z", min: 1, avg: 2, max: 3, count: 4 },
        { start: "2026-11-30T03:00:00.000Z", min: 1, avg: 5, max: 9, count: 2 },
      ],
    });
  });
  afterEach(() => vi.useRealTimers());

  it("期間の終わりを区間の幅に切り上げ、期間全体を points 区間で頼む。値は区間の平均（古い順）", async () => {
    const { result } = run("s1");
    await waitFor(() => expect(result.current.values).toEqual([2, 5]));
    const [sensorId, from, to, buckets] = vi.mocked(api.fetchSensorReadingsDownsampled).mock.calls[0];
    expect(sensorId).toBe("s1");
    expect(buckets).toBe(36);
    expect(to).toBe("2026-11-30T03:10:00.000Z"); // 12:03:20 → 12:10 に切り上げ（10 分の区間）
    expect(from).toBe("2026-11-29T21:10:00.000Z"); // その 6 時間前
  });

  it("sensorId が null のあいだは取りに行かない（値は空）", () => {
    const { result } = run(null);
    expect(api.fetchSensorReadingsDownsampled).not.toHaveBeenCalled();
    expect(result.current.values).toEqual([]);
  });
});
