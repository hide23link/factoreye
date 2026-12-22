import { describe, expect, it } from "vitest";

import { formatChartTime, formatRangeJst, showsDateOnAxis } from "./time";

describe("formatChartTime（横軸の時刻・日本時間）", () => {
  // 2024-03-15 05:05:00 JST
  const early = new Date("2024-03-14T20:05:00.000Z").getTime();
  // 2024-03-15 00:00:00 JST
  const midnight = new Date("2024-03-14T15:00:00.000Z").getTime();

  it("時・分・秒は 2 桁にそろえる（5:05:00 ではなく 05:05:00）", () => {
    expect(formatChartTime(early, false)).toBe("05:05:00");
  });
  it("日付ありのときも、日付が付くのは 0:00 の目盛りだけ", () => {
    expect(formatChartTime(early, true)).toBe("05:05:00");
    expect(formatChartTime(midnight, true)).toBe("3/15 00:00");
    expect(formatChartTime(midnight, false)).toBe("00:00:00");
  });
});

describe("showsDateOnAxis（横軸に日付を付けるか）", () => {
  const HOUR = 3_600_000;
  const base = new Date("2024-03-14T20:00:00.000Z").getTime(); // 3/15 05:00 JST
  it("26 時間を超える範囲、または日本時間で日をまたぐ範囲は true。同じ日の中なら false", () => {
    expect(showsDateOnAxis(base, base + 6 * HOUR)).toBe(false);
    expect(showsDateOnAxis(base, base + 27 * HOUR)).toBe(true);
    expect(showsDateOnAxis(base + 15 * HOUR, base + 20 * HOUR)).toBe(true); // 20:00 → 翌 01:00
  });
});

describe("formatRangeJst（範囲の文字）", () => {
  it("日本時間で「月/日 時:分 〜 月/日 時:分（JST）」。分・時は 2 桁", () => {
    const from = new Date("2026-12-21T19:19:00.000Z").getTime(); // 12/22 04:19 JST
    const to = new Date("2026-12-22T01:19:00.000Z").getTime(); // 12/22 10:19 JST
    expect(formatRangeJst(from, to)).toBe("12/22 04:19 〜 12/22 10:19（JST）");
  });
});

describe("formatLastReceived", () => {
  it("UTC の時刻を日本時間（JST）で出す", async () => {
    const { formatLastReceived } = await import("./time");
    expect(formatLastReceived("2026-11-02T01:23:00Z")).toContain("10:23");
  });
  it("まだ受信がなければ『まだ受信なし』", async () => {
    const { formatLastReceived } = await import("./time");
    expect(formatLastReceived(null)).toBe("まだ受信なし");
  });
});
