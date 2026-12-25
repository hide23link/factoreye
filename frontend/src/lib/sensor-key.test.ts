import { describe, expect, it, vi } from "vitest";

import { newDemoIngestKey, newSensorIngestKey } from "./sensor-key";

describe("センサーの受信キーの提案", () => {
  it("接頭辞のあとに、16 文字の 16 進数が付く", () => {
    expect(newSensorIngestKey()).toMatch(/^sensor-[0-9a-f]{16}$/);
    expect(newDemoIngestKey()).toMatch(/^demo-sensor-[0-9a-f]{16}$/);
  });

  it("時刻が同じでも、毎回違う（時刻から作らない）", () => {
    vi.spyOn(Date, "now").mockReturnValue(0);
    const keys = new Set(Array.from({ length: 100 }, newSensorIngestKey));
    expect(keys.size).toBe(100);
    vi.restoreAllMocks();
  });
});
