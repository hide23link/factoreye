import { describe, expect, it } from "vitest";

import { countUntil, cycleKind, cycleRuns, lineStatus, lostSeconds, median, planCount, shortName, stopRanges } from "./line-monitor";

describe("ラインモニターの計算", () => {
  it("基準との比で、早い・正常・遅い・かなり遅いを分ける", () => {
    expect([6.7, 7.5, 8.4, 16.8].map((v) => cycleKind(v, 7.55))).toEqual(["fast", "ok", "slow", "verySlow"]);
  });

  it("中央値", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2, 4])).toBe(2.5);
  });

  it("何も通らない時間が長ければ停止。通っていなければ受信なし", () => {
    expect(lineStatus(null, null, 7.5, 0, 25).state).toBe("none");
    expect(lineStatus(0, 7.5, 7.5, 26_000, 25)).toEqual({ state: "stop", idleSeconds: 26 });
    expect(lineStatus(0, 9, 7.5, 5_000, 25).state).toBe("slow");
  });

  it("通過数の累計と、基準の間隔で流れた場合の計画の数", () => {
    const points = [1, 2, 1].map((value, i) => ({ time: i * 1000, value }));
    expect(countUntil(points, 1000)).toBe(3);
    expect([-1, 0, 7_499, 7_500, 15_000].map((t) => planCount(0, 7.5, t))).toEqual([0, 1, 1, 2, 3]);
  });

  it("長い名前は、かっこ書きを外してから省く", () => {
    expect([shortName("地点A（ATOM02）", 8), shortName("プレス", 8), shortName("第一ライン検査装置", 4)]).toEqual(["地点A", "プレス", "第一ラ…"]);
  });

  it("同じ判定が続く間は1つの区間にし、停止をはさむと分ける", () => {
    const cycles = [7.5, 7.6, 17, 7.5].map((value, i) => ({ value, time: [10_000, 17_600, 34_600, 200_000][i] }));
    expect(cycleRuns(cycles, 7.5, 40).map((r) => [r.kind, r.from, r.to, r.joined])).toEqual([
      ["ok", 2_500, 17_600, false],
      ["verySlow", 17_600, 34_600, true],
      ["ok", 192_500, 200_000, false],
    ]);
  });

  it("停止の範囲は、通過の間が空いた所。期間の始めと終わりの空きも含める", () => {
    expect(stopRanges([60_000, 0, 5_000], 0, 70_000, 40)).toEqual([{ from: 5_000, to: 60_000 }]);
    expect(stopRanges([50_000], 0, 100_000, 40)).toEqual([{ from: 0, to: 50_000 }, { from: 50_000, to: 100_000 }]);
    expect(stopRanges([], 0, 41_000, 40)).toEqual([{ from: 0, to: 41_000 }]);
  });

  it("遅れで失った時間は、遅い分だけの、基準との差の合計", () => {
    const points = [7.5, 9.5, 16.5, 5].map((value, time) => ({ time, value }));
    expect(lostSeconds(points, 7.5)).toEqual({ seconds: 11, times: 2 });
  });
});
