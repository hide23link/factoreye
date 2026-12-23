import { describe, expect, it } from "vitest";

import { countUntil, cycleKind, cycleRuns, excludeRanges, gapRanges, lineStatus, lostSeconds, median, planCount, sendsWhileIdle, shortName, slowPoints } from "./line-monitor";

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
    expect(gapRanges([60_000, 0, 5_000], 0, 70_000, 40)).toEqual([{ from: 5_000, to: 60_000 }]);
    expect(gapRanges([50_000], 0, 100_000, 40)).toEqual([{ from: 0, to: 50_000 }, { from: 50_000, to: 100_000 }]);
    expect(gapRanges([], 0, 41_000, 40)).toEqual([{ from: 0, to: 41_000 }]);
  });

  it("遅れで失った時間は、遅い分だけの、基準との差の合計", () => {
    const points = [7.5, 9.5, 16.5, 5].map((value, time) => ({ time, value }));
    expect(lostSeconds(points, 7.5)).toEqual({ seconds: 11, times: 2 });
  });

  it("停止していた時間は全部を合計に入れ、停止をまたいだ間隔は遅れに数えない", () => {
    const points = [
      { time: 10_000, value: 9.5 },
      { time: 70_000, value: 60 },
    ];
    expect(lostSeconds(points, 7.5, [{ from: 10_000, to: 70_000 }])).toEqual({ seconds: 62, times: 2 });
  });

  it("停止や通信なしをまたいだ長い間隔は、表示期間より長くても遅れに数えない", () => {
    // 期間の始まり（0）から 100 秒で再開し、間隔は 600 秒
    expect(lostSeconds([{ time: 100_000, value: 600 }], 7.5, [{ from: 0, to: 100_000 }])).toEqual({ seconds: 100, times: 1 });
    expect(lostSeconds([{ time: 100_000, value: 60 }], 7.5, [], [{ from: 40_000, to: 100_000 }])).toEqual({ seconds: 0, times: 0 });
    // 停止の直前の遅い間隔は、遅れのまま
    expect(slowPoints([{ time: 10_000, value: 9.5 }], 7.5, [{ from: 10_000, to: 70_000 }])).toHaveLength(1);
  });

  it("通信なしは停止より先に決める。停止は、機器が生きていた時刻までに通過がないときだけ", () => {
    expect(lineStatus(0, 7.5, 7.5, 40_000, 25, { lost: true, confirmedAt: 0 })).toEqual({ state: "offline", idleSeconds: 40 });
    expect(lineStatus(null, null, 7.5, 40_000, 25, { lost: true, confirmedAt: 0 }).state).toBe("offline");
    expect(lineStatus(0, 7.5, 7.5, 28_000, 25, { lost: false, confirmedAt: 0 }).state).toBe("ok");
    expect(lineStatus(0, 7.5, 7.5, 28_000, 25, { lost: false, confirmedAt: 26_000 }).state).toBe("stop");
  });

  it("通過数の0が短い間隔で届く機器だけを、物が通らない間も送る機器とみなす", () => {
    const at = (values: number[], step: number) => values.map((value, i) => ({ time: i * step, value }));
    expect(sendsWhileIdle(at([1, 0, 1], 5_000), 30)).toBe(true);
    expect(sendsWhileIdle(at([1, 1, 1], 5_000), 30)).toBe(false);
    expect(sendsWhileIdle(at([1, 0], 60_000), 30)).toBe(false);
    // 通信なしの秒数と同じくらいの間隔は、少しの遅れで通信なしになるので含めない
    expect(sendsWhileIdle(at([1, 0], 29_000), 30)).toBe(false);
  });

  it("停止の範囲から、通信なしの時間を除く", () => {
    expect(excludeRanges([{ from: 0, to: 100 }], [{ from: 20, to: 50 }, { from: 90, to: 200 }])).toEqual([
      { from: 0, to: 20 },
      { from: 50, to: 90 },
    ]);
  });
});
