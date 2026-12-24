import { describe, expect, it } from "vitest";

import { cycleKind, lineStatus, lostSeconds, median, movingMedian } from "./line-monitor-detail";

describe("ラインモニターの計算", () => {
  it("基準との比で、早い・正常・遅い・かなり遅いを分ける", () => {
    expect([6.7, 7.5, 8.4, 16.8].map((v) => cycleKind(v, 7.55))).toEqual(["fast", "ok", "slow", "verySlow"]);
  });

  it("中央値と、直近の中央値の列", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2, 4])).toBe(2.5);
    const points = [5, 9, 7].map((value, time) => ({ time, value }));
    expect(movingMedian(points, 2).map((p) => p.value)).toEqual([5, 7, 8]);
  });

  it("何も通らない時間が長ければ停止。通っていなければ受信なし", () => {
    expect(lineStatus(null, null, 7.5, 0, 25).state).toBe("none");
    expect(lineStatus(0, 7.5, 7.5, 26_000, 25)).toEqual({ state: "stop", idleSeconds: 26 });
    expect(lineStatus(0, 9, 7.5, 5_000, 25).state).toBe("slow");
  });

  it("遅れで失った時間は、遅い分だけの、基準との差の合計", () => {
    const points = [7.5, 9.5, 16.5, 5].map((value, time) => ({ time, value }));
    expect(lostSeconds(points, 7.5)).toEqual({ seconds: 11, times: 2 });
  });
});
