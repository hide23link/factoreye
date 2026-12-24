import { describe, expect, it } from "vitest";

import { newLine } from "./line-definition";
import { evidenceRange, recentCount, recentRange, sendsDensely, signalsSince, totalRange, type Total } from "./line-list";

const total = (change: Partial<Total>): Total => ({ time: 300_000, seconds: 600, n: 120, sum: 100, min: 0, max: 1, ...change });

describe("一覧が読む範囲", () => {
  it("直近は 2 分以上で、停止の判定の秒数の 2 倍", () => {
    expect(recentCount(newLine("a"), 5)).toBe(24);
    expect(recentCount({ ...newLine("a"), baseSeconds: 600 }, 10)).toBe(300);
  });

  it("範囲は区間の境目にそろう", () => {
    expect(recentRange(12_345, 5, 24)).toEqual({ from: 15_000 - 120_000, to: 15_000 });
  });

  it("まとめは 1 分ごとに終わりが進み、直の始まりの直後は読まない", () => {
    expect(totalRange(0, 50_000, 5)).toBeNull();
    expect(totalRange(0, 1_275_000, 5)).toEqual({ from: 0, to: 1_260_000, buckets: 3 });
  });
});

describe("止まったセンサーの直前を読む範囲", () => {
  it("直の中で 30 秒を超えて黙ったら、最後の受信の前 200 区間を読む。届いている間は読まない", () => {
    expect(evidenceRange(2_000_000, 0, 2_020_000, 5)).toBeNull();
    expect(evidenceRange(2_000_000, 0, 2_040_000, 5)).toEqual({ from: 1_000_000, to: 2_005_000 });
  });
});

describe("定期的に送る機器か", () => {
  it("通過数は、件数が多く 0 もある区間があること", () => {
    expect(sendsDensely([total({})], 30, "count")).toBe(true);
    expect(sendsDensely([total({ min: 1 })], 30, "count")).toBe(false);
    expect(sendsDensely([total({ n: 5 })], 30, "count")).toBe(false);
  });

  it("信号は、同じ値の繰り返しであること。通信なしを判定しないラインは false", () => {
    expect(sendsDensely([total({ min: 1, max: 1 })], 30, "run")).toBe(true);
    expect(sendsDensely([total({})], 30, "run")).toBe(false);
    expect(sendsDensely([total({})], 0, "value")).toBe(false);
  });
});

describe("直の生産数", () => {
  const sample = (time: number, sum: number) => ({ time, n: 1, sum, min: sum, avg: sum, max: sum });

  it("まとめの範囲の後だけ、直近の区間を足す", () => {
    const recent = [sample(50_000, 1), sample(65_000, 2)];
    expect(signalsSince(0, 60_000, [total({})], recent, true)).toBe(102);
  });

  it("個数のセンサーが無ければ、受信の回数を数える", () => {
    expect(signalsSince(0, 0, [], [sample(5_000, 4.8), sample(10_000, 5.1)], false)).toBe(2);
  });
});
