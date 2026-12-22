import { describe, expect, it } from "vitest";

import {
  PERIOD_OPTIONS,
  currentChoice,
  describeDuration,
  MIN_DRAG_FRACTION,
  dragPeriod,
  earliestCreatedMs,
  isAtEarliest,
  isAtLatest,
  periodFromRange,
  periodToRange,
  selectPeriod,
  shiftPeriod,
} from "./graph-period";

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2026, 11, 22, 10, 0, 0);

describe("PERIOD_OPTIONS（期間のプルダウンの選択肢）", () => {
  it("ユーザー指定の 8 つ: 10分・1時間・3時間・6時間・12時間・24時間・2日・7日", () => {
    expect(PERIOD_OPTIONS.map((o) => o.label)).toEqual(["10分", "1時間", "3時間", "6時間", "12時間", "24時間", "2日", "7日"]);
    expect(PERIOD_OPTIONS.map((o) => o.durationMs / MIN)).toEqual([10, 60, 180, 360, 720, 1440, 2880, 10080]);
  });
});

describe("periodToRange・selectPeriod", () => {
  it("選んだ期間は直近（右端が今に追従）、固定の期間は右端を持つ", () => {
    expect(periodToRange(selectPeriod(3 * HOUR))).toEqual({ mode: "relative", durationMs: 3 * HOUR });
    expect(periodToRange({ durationMs: HOUR, end: NOW, custom: false })).toEqual({ mode: "absolute", from: NOW - HOUR, to: NOW });
  });
});

describe("shiftPeriod（◀ ▶ で、期間の長さだけ送る）", () => {
  it("直近の期間で ◀ を押すと、その長さだけ過去の固定の期間になる", () => {
    const next = shiftPeriod({ mode: "relative", durationMs: 6 * HOUR }, -1, NOW, Infinity, false);
    expect(next).toEqual({ durationMs: 6 * HOUR, end: NOW - 6 * HOUR, custom: false });
  });
  it("固定の期間で ▶ を押すと、その長さだけ未来へ。右端が今に届いたら、直近（今に追従）に戻る", () => {
    const past = { mode: "absolute" as const, from: NOW - 12 * HOUR, to: NOW - 6 * HOUR };
    expect(shiftPeriod(past, 1, NOW, Infinity, false)).toEqual({ durationMs: 6 * HOUR, end: null, custom: false });
    const farther = { mode: "absolute" as const, from: NOW - 20 * HOUR, to: NOW - 14 * HOUR };
    expect(shiftPeriod(farther, 1, NOW, Infinity, false)).toEqual({ durationMs: 6 * HOUR, end: NOW - 8 * HOUR, custom: false });
  });
  it("ドラッグで指定した期間（custom）で送っても、custom のまま、長さは変わらない", () => {
    const range = { mode: "absolute" as const, from: NOW - 3 * HOUR - 25 * MIN, to: NOW - 3 * HOUR };
    const next = shiftPeriod(range, -1, NOW, Infinity, true);
    expect(next.custom).toBe(true);
    expect(next.durationMs).toBe(3 * HOUR + 25 * MIN - 3 * HOUR);
    expect(next.end).toBe(NOW - 3 * HOUR - (25 * MIN));
  });
});

describe("isAtEarliest（◀ を押せるか）", () => {
  const range = (from: number) => ({ mode: "absolute" as const, from, to: from + HOUR });
  it("左端がデータの先頭（登録日時）以前なら止める。先頭より後ろなら止めない", () => {
    expect(isAtEarliest(range(NOW - 5 * HOUR), NOW, Number.POSITIVE_INFINITY, NOW - 5 * HOUR)).toBe(true);
    expect(isAtEarliest(range(NOW - 6 * HOUR), NOW, Number.POSITIVE_INFINITY, NOW - 5 * HOUR)).toBe(true);
    expect(isAtEarliest(range(NOW - 4 * HOUR), NOW, Number.POSITIVE_INFINITY, NOW - 5 * HOUR)).toBe(false);
  });
  it("先頭が分からなくても、保持期間（maxMs）の端では止める。どちらも無ければ止めない", () => {
    expect(isAtEarliest(range(NOW - 14 * 24 * HOUR), NOW, 14 * 24 * HOUR, null)).toBe(true);
    expect(isAtEarliest(range(NOW - 2 * HOUR), NOW, Number.POSITIVE_INFINITY, null)).toBe(false);
  });
  it("earliestCreatedMs: 見える範囲のセンサーのうち、いちばん古い登録日時。無ければ null", () => {
    const sensors = [
      { id: "a", createdAt: "2026-12-01T00:00:00Z" },
      { id: "b", createdAt: "2026-11-01T00:00:00Z" },
    ];
    expect(earliestCreatedMs(sensors, ["a"])).toBe(Date.parse("2026-12-01T00:00:00Z"));
    expect(earliestCreatedMs(sensors, ["a", "b"])).toBe(Date.parse("2026-11-01T00:00:00Z"));
    expect(earliestCreatedMs(sensors, ["x"])).toBeNull();
    expect(earliestCreatedMs(undefined, ["a"])).toBeNull();
  });
});

describe("isAtLatest（▶ を押せるか）", () => {
  it("直近は最新。固定でも、右端が今に届いていれば最新", () => {
    expect(isAtLatest({ mode: "relative", durationMs: HOUR }, NOW)).toBe(true);
    expect(isAtLatest({ mode: "absolute", from: NOW - HOUR, to: NOW }, NOW)).toBe(true);
    expect(isAtLatest({ mode: "absolute", from: NOW - 2 * HOUR, to: NOW - HOUR }, NOW)).toBe(false);
  });
});

describe("dragPeriod（ドラッグで指定した範囲）", () => {
  const VISIBLE = 6 * HOUR;
  it("分に丸めて、固定の期間（custom）にする。左右どちらへのドラッグでも同じ", () => {
    const from = Date.UTC(2026, 11, 22, 10, 0, 20);
    const to = Date.UTC(2026, 11, 22, 10, 2, 40);
    const expected = { durationMs: 3 * MIN, end: Date.UTC(2026, 11, 22, 10, 3, 0), custom: true };
    expect(dragPeriod(from, to, 10 * MIN)).toEqual(expected);
    expect(dragPeriod(to, from, 10 * MIN)).toEqual(expected);
  });
  it("1 分に満たない範囲・数でない値は無視する（null）", () => {
    expect(dragPeriod(NOW, NOW + 20_000, 10 * MIN)).toBeNull();
    expect(dragPeriod(NOW, NOW, 10 * MIN)).toBeNull();
    expect(dragPeriod(Number.NaN, NOW, 10 * MIN)).toBeNull();
  });
  it("表示している期間の 1.2%（約 8px）に満たない動きは、誤操作として無視する（長い期間で、クリックの揺れが期間を変えない）", () => {
    // 6 時間表示なら、1.2% は約 4.3 分。2 分の動きは無視、10 分の動きは通す
    expect(MIN_DRAG_FRACTION * VISIBLE).toBeCloseTo(4.32 * MIN, -3);
    expect(dragPeriod(NOW, NOW + 2 * MIN, VISIBLE)).toBeNull();
    expect(dragPeriod(NOW, NOW + 10 * MIN, VISIBLE)).toEqual({ durationMs: 10 * MIN, end: NOW + 10 * MIN, custom: true });
  });
});

describe("periodFromRange（ホイールの拡大・縮小の結果を、期間にする）", () => {
  it("固定は右端を持つ、直近は右端なし（今に追従）。どちらも custom", () => {
    expect(periodFromRange({ mode: "absolute", from: NOW - HOUR, to: NOW - 10 * MIN }, NOW)).toEqual({ durationMs: 50 * MIN, end: NOW - 10 * MIN, custom: true });
    expect(periodFromRange({ mode: "relative", durationMs: 2 * HOUR }, NOW)).toEqual({ durationMs: 2 * HOUR, end: null, custom: true });
  });
});

describe("describeDuration（期間の長さの文字）", () => {
  it("分・時間・日で、読みやすい形にする", () => {
    expect(describeDuration(10 * MIN)).toBe("10分");
    expect(describeDuration(HOUR)).toBe("1時間");
    expect(describeDuration(2 * HOUR + 25 * MIN)).toBe("2時間25分");
    expect(describeDuration(48 * HOUR)).toBe("2日");
    expect(describeDuration(36 * HOUR)).toBe("36時間");
  });
});

describe("currentChoice（プルダウンの選択）", () => {
  it("そのグラフだけの期間が無ければ global、ドラッグで指定したなら custom、選択肢の長さならその選択肢", () => {
    expect(currentChoice(null)).toBe("global");
    expect(currentChoice({ durationMs: 3 * HOUR, end: null, custom: false })).toBe(String(3 * HOUR));
    expect(currentChoice({ durationMs: 3 * HOUR, end: NOW - 9 * HOUR, custom: false })).toBe(String(3 * HOUR));
    expect(currentChoice({ durationMs: 3 * HOUR, end: NOW, custom: true })).toBe("custom");
    expect(currentChoice({ durationMs: 7 * MIN, end: null, custom: false })).toBe("custom");
  });
});
