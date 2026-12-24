import { describe, expect, it } from "vitest";

import { DAY, rangeFromKnobs, rangeOnDay, timeScale } from "./time-rail";

const HOUR = 3_600_000;
const now = Date.parse("2024-01-10T00:00:00.000Z");

describe("時間の帯", () => {
  it("1 日以内の期間は 24 時間の帯、長い期間は保持期間の帯になる", () => {
    expect(timeScale({ from: now - HOUR, to: now }, now, 30 * DAY)).toMatchObject({ hours: 24, end: now, endsNow: true });
    expect(timeScale({ from: now - 7 * DAY, to: now }, now, 30 * DAY)).toMatchObject({ hours: 720, endsNow: true });
    expect(timeScale({ from: now - 3 * DAY, to: now - 2 * DAY - HOUR }, now, 30 * DAY)).toMatchObject({ end: now - 2 * DAY, endsNow: false });
  });

  it("右のつまみが端（今）なら直近の期間、離すと固定の期間", () => {
    const scale = timeScale({ from: now - HOUR, to: now }, now, 30 * DAY);
    expect(rangeFromKnobs(-6, 0, scale)).toEqual({ mode: "relative", durationMs: 6 * HOUR });
    expect(rangeFromKnobs(-6, -3, scale)).toEqual({ mode: "absolute", from: now - 6 * HOUR, to: now - 3 * HOUR });
    expect(rangeFromKnobs(-3, -6, scale)).toBeNull();
  });

  it("日付を変えると、幅と時刻を保って前の日へ移る。今より先には行かない", () => {
    const bounds = { from: now - HOUR, to: now };
    expect(rangeOnDay(bounds, 2, now)).toEqual({ mode: "absolute", from: now - 2 * DAY - HOUR, to: now - 2 * DAY });
    expect(rangeOnDay({ from: now - DAY - HOUR, to: now - DAY }, 0, now)).toEqual({ mode: "absolute", from: now - HOUR, to: now });
  });
});
