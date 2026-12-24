import { describe, expect, it } from "vitest";

import type { GraphRow } from "./graph-series";

import {
  breakAtGaps,
  estimateTextWidth,
  formatCursorTime,
  gapThreshold,
  levelOf,
  maxTimeTicks,
  niceScale,
  seriesLineRows,
  timeTicks,
  trendLimits,
  xPercent,
} from "./trend-stack";

describe("niceScale（縦軸の目盛り）", () => {
  it("温度 18.4〜23.1 としきい値 18・28 は、16〜30 を 2 ごと", () => {
    const scale = niceScale(18, 28);
    expect(scale.step).toBe(2);
    expect(scale.min).toBe(16);
    expect(scale.max).toBe(30);
    expect(scale.ticks).toEqual([16, 18, 20, 22, 24, 26, 28, 30]);
  });

  it("CO2 520〜1103 を 5 区間までにすると、200 ごとで 400〜1200", () => {
    const scale = niceScale(520, 1103, 5);
    expect(scale.step).toBe(200);
    expect(scale.ticks[0]).toBe(400);
    expect(scale.ticks[scale.ticks.length - 1]).toBe(1200);
  });

  it("小数の間隔でも、目盛りに 0.1+0.2 のような誤差が残らない", () => {
    const scale = niceScale(0.1, 0.9);
    expect(scale.ticks.every((t) => String(t).length <= 4)).toBe(true);
  });

  it("平らな線（最低＝最高）でも、0 で割らずに上下へ広げる", () => {
    const scale = niceScale(5, 5);
    expect(scale.max).toBeGreaterThan(5);
    expect(scale.min).toBeLessThan(5);
  });
});

describe("niceScale の区間の数と小さな値", () => {
  it("区間の数は maxIntervals 以下（0〜1 は 5 区間以内）", () => {
    for (const [lo, hi, n] of [[0, 1, 5], [0, 1, 3], [18, 28, 5], [520, 1103, 4], [-3.2, 7.7, 2]] as const) {
      const scale = niceScale(lo, hi, n);
      expect(scale.ticks.length - 1).toBeLessThanOrEqual(n);
      expect(scale.min).toBeLessThanOrEqual(lo);
      expect(scale.max).toBeGreaterThanOrEqual(hi);
    }
  });

});

describe("位置の計算", () => {
  it("時刻は、表示範囲の割合", () => {
    expect(xPercent(150, 100, 200)).toBe(50);
  });
});

describe("しきい値", () => {
  const sensor = { thresholdMaxWarning: 900, thresholdMaxCritical: 1000, thresholdMinWarning: null, thresholdMinCritical: null };
  const limits = trendLimits(sensor);

  it("設定されているものだけを返す", () => {
    expect(limits.map((l) => `${l.side}${l.severity}${l.value}`)).toEqual(["maxcritical1000", "maxwarning900"]);
  });

  it("重故障の外 → critical、軽故障の外 → warning、内 → normal", () => {
    expect(levelOf(1050, limits)).toBe("critical");
    expect(levelOf(950, limits)).toBe("warning");
    expect(levelOf(800, limits)).toBe("normal");
  });
});

describe("gapThreshold（線を切る長さ）", () => {
  it("区間より間をあけて送る機器（1 分ごと）でも、線を途切れさせない", () => {
    const minute = 60_000;
    const points = [0, 1, 2, 3, 4].map((m) => ({ time: m * minute, value: m }));
    expect(gapThreshold(points.slice(1).map((point, i) => point.time - points[i].time), 7_000)).toBe(3 * minute);
  });
  it("点が 1 つなら、区間の幅から決める", () => {
    expect(gapThreshold([], 10_000)).toBe(25_000);
  });
});

describe("timeTicks（時間の軸）", () => {
  it("24 時間なら 3 時間ごとの切りのよい時刻", () => {
    const from = new Date(2026, 10, 17, 9, 42).getTime();
    const to = from + 24 * 3_600_000;
    const ticks = timeTicks(from, to);
    expect(ticks.length).toBeGreaterThanOrEqual(4);
    expect(ticks.length).toBeLessThanOrEqual(8);
    expect(ticks.every((t) => new Date(t).getMinutes() === 0 && new Date(t).getHours() % 3 === 0)).toBe(true);
  });
});

describe("時間の軸の目盛りの数（スマホの狭い幅）", () => {
  it("幅から目盛りの数の上限を決める（64px に 1 つ。2〜8）", () => {
    expect(maxTimeTicks(320)).toBe(5);
    expect(maxTimeTicks(100)).toBe(2);
    expect(maxTimeTicks(2000)).toBe(8);
    expect(maxTimeTicks(0)).toBe(8);
  });

  it("上限を小さくすると、目盛りの間隔が広がり、数が上限以下になる", () => {
    const from = new Date(2026, 10, 17, 9, 42).getTime();
    const to = from + 24 * 3_600_000;
    expect(timeTicks(from, to, 4).length).toBeLessThanOrEqual(4);
    expect(timeTicks(from, to, 4).length).toBeLessThan(timeTicks(from, to, 8).length + 1);
  });
});

describe("札の文字の幅", () => {
  it("文字の幅は、全角を文字の大きさ、半角を 0.62 倍で見積もる", () => {
    expect(estimateTextWidth("最高", 10)).toBe(20);
    expect(estimateTextWidth("1103", 10)).toBe(Math.ceil(4 * 6.2));
  });

});

describe("breakAtGaps・seriesLineRows（受信が止まった所の線を切る。ふつうのグラフ・複数のグラフ）", () => {
  const MINUTE = 60_000;
  const rows = (minutes: number[]) => minutes.map((m) => ({ time: m * MINUTE, value: m as number | null }));

  it("点の間が区間 2.5 個分より空いた所の真ん中に、値の無い行を 1 つ入れる", () => {
    const result = breakAtGaps(rows([0, 1, 2, 3, 10, 11]), MINUTE, (time) => ({ time, value: null }));
    expect(result.map((row) => row.value)).toEqual([0, 1, 2, 3, null, 10, 11]);
    expect(result[4].time).toBe(6.5 * MINUTE);
  });

  it("止まっていなければ、行はそのまま（入れない）", () => {
    expect(breakAtGaps(rows([0, 1, 2, 3]), MINUTE, (time) => ({ time, value: null })).map((row) => row.value)).toEqual([0, 1, 2, 3]);
  });

  it("送る間隔が途中で短くなっても（1 分ごと → 2 秒ごと）、前の線を切らない。止まった所は切る", () => {
    const slow = Array.from({ length: 10 }, (_, i) => i * MINUTE);
    const fast = Array.from({ length: 100 }, (_, i) => 9 * MINUTE + (i + 1) * 2_000);
    const later = fast.map((time) => time + 10 * MINUTE);
    const line = [...slow, ...fast, ...later].map((time) => ({ time, value: 1 as number | null }));
    const result = breakAtGaps(line, 2_000, (time) => ({ time, value: null }));
    expect(result.filter((row) => row.value === null)).toHaveLength(1);
  });

  it("送る間隔が区間より長い機器（3 分ごと）は、間隔の 3 倍までは切らない（gapThreshold と同じ）", () => {
    expect(breakAtGaps(rows([0, 3, 6, 9]), MINUTE, (time) => ({ time, value: null })).map((row) => row.value)).toEqual([0, 3, 6, 9]);
    expect(breakAtGaps(rows([0, 3, 6, 9, 30]), MINUTE, (time) => ({ time, value: null })).map((row) => row.value)).toEqual([0, 3, 6, 9, null, 30]);
  });

  it("seriesLineRows: そのセンサーの値がある行だけを取り出し、止まった所に null の行を入れる（ほかのセンサーの行は入れない）", () => {
    const graphRows: GraphRow[] = [
      { time: 0, a: 1, b: 5 },
      { time: MINUTE, a: 2 },
      { time: 2 * MINUTE, a: 3, b: 6 },
      { time: 3 * MINUTE, b: 6 },
      { time: 10 * MINUTE, a: 4, b: 7 },
    ];
    expect(seriesLineRows(graphRows, "a", MINUTE)).toEqual([
      { time: 0, a: 1, b: 5 },
      { time: MINUTE, a: 2 },
      { time: 2 * MINUTE, a: 3, b: 6 },
      { time: 6 * MINUTE, a: null },
      { time: 10 * MINUTE, a: 4, b: 7 },
    ]);
  });
});

describe("formatCursorTime（カーソルの札の時刻）", () => {
  const time = new Date(2026, 10, 25, 10, 41, 23).getTime();

  it("表示範囲が 1 時間より短い（拡大した）ときだけ、秒まで出す", () => {
    expect(formatCursorTime(time, 15 * 60_000)).toBe("10:41:23");
    expect(formatCursorTime(time, 59 * 60_000)).toBe("10:41:23");
  });

  it("1 時間ちょうど・6 時間・24 時間は、今までどおり時:分（1 日を超えると日付つき）", () => {
    expect(formatCursorTime(time, 60 * 60_000)).toBe("10:41");
    expect(formatCursorTime(time, 6 * 3_600_000)).toBe("10:41");
    expect(formatCursorTime(time, 24 * 3_600_000)).toBe("10:41");
    expect(formatCursorTime(time, 3 * 24 * 3_600_000)).toBe("11/25 10:41");
  });
});
