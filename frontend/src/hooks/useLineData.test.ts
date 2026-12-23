import { describe, expect, it } from "vitest";

import { isSettled, untilNextFetch } from "./useLineData";

describe("区切りの取り直し", () => {
  it("区切りが過ぎる前に取った結果は、時間が経っても取り直す", () => {
    const chunk = { from: 0, to: 1_000_000 };
    expect(isSettled(chunk, 900_000)).toBe(false);
    expect(isSettled(chunk, 1_061_000)).toBe(true);
  });

  it("受け取った時刻が少しずれても、同じ 5 秒の区切りで取り直す", () => {
    expect(10_100 + untilNextFetch(10_100, 10_100)).toBe(15_000);
    expect(12_000 + untilNextFetch(10_900, 12_000)).toBe(15_000);
    // 取り直しの最中は、次の間隔まで待つ
    expect(untilNextFetch(10_100, 15_001)).toBe(5_000);
  });
});
