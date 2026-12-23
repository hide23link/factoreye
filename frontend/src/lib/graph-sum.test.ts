import { describe, expect, it } from "vitest";

import { buildRows, bucketValue, fetchSpec, withEmptyBuckets } from "./graph-series";

const MIN = 60_000;

describe("合計の集計", () => {
  it("区間の合計は、平均 × 件数", () => {
    expect(bucketValue({ avg: 0.25, min: 0, max: 1, count: 12 }, "sum")).toBe(3);
  });

  it("合計でなければ、取得の範囲と区間の数は変えない", () => {
    expect(fetchSpec({ aggregation: "avg", sumMinutes: 1 }, { from: 5, to: 1005 }, 500)).toEqual({ from: 5, to: 1005, buckets: 500 });
  });

  it("合計は、区切りのよい時刻にそろえて、指定の長さの区間にする", () => {
    const spec = fetchSpec({ aggregation: "sum", sumMinutes: 5 }, { from: 7 * MIN, to: 66 * MIN }, 500);
    expect(spec).toEqual({ from: 5 * MIN, to: 70 * MIN, buckets: 13 });
  });

  it("区間が 1000 を超えるときは、区間を整数倍に広げる", () => {
    const spec = fetchSpec({ aggregation: "sum", sumMinutes: 1 }, { from: 30_000, to: 30_000 + 24 * 60 * MIN }, 500);
    expect(spec.buckets).toBeLessThanOrEqual(1000);
    expect((spec.to - spec.from) / spec.buckets).toBe(2 * MIN);
  });

  it("区間を広げるときは、切りのよい長さにして、その長さを返す", () => {
    expect(fetchSpec({ aggregation: "sum", sumMinutes: 1 }, { from: 0, to: 7 * 24 * 60 * MIN }, 500).widenedMinutes).toBe(15);
    expect(fetchSpec({ aggregation: "sum", sumMinutes: 5 }, { from: 0, to: 60 * MIN }, 500).widenedMinutes).toBeUndefined();
  });

  it("測定がない区間は 0 件で埋め、これからの区間は埋めない", () => {
    const spec = { from: 0, to: 5 * MIN, buckets: 5 };
    const one = { start: new Date(MIN).toISOString(), avg: 1, min: 1, max: 1, count: 2 };
    expect(withEmptyBuckets([one], spec, "sum", 3.5 * MIN).map((b) => b.count)).toEqual([0, 2, 0, 0]);
    expect(withEmptyBuckets([], spec, "sum", 5 * MIN)).toEqual([]);
    expect(withEmptyBuckets([one], spec, "avg", 5 * MIN)).toEqual([one]);
  });

  it("積み上げの欠けは、合計では直前の値で埋めず 0 にする", () => {
    const b = (start: number) => ({ start: new Date(start).toISOString(), avg: 1, min: 1, max: 1, count: 3 });
    const rows = buildRows(
      [
        { sensorId: "a", bucketSeconds: 60, buckets: [b(0), b(2 * MIN)] },
        { sensorId: "b", bucketSeconds: 60, buckets: [b(0), b(MIN), b(2 * MIN)] },
      ],
      "sum",
      { fillGaps: true },
    );
    expect(rows.map((row) => row.a)).toEqual([3, 0, 3]);
  });
});
