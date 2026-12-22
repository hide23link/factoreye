import { describe, expect, it } from "vitest";

import { pickHoveredPoint, placeLabel } from "./point-label";

const OPTIONS = { maxDx: 40, maxDy: 28 };

describe("pickHoveredPoint（マウスにいちばん近い点を 1 つ選ぶ）", () => {
  it("マウスの横にいちばん近い点で、縦が近い線を選ぶ", () => {
    const lines = [[{ x: 98, y: 52 }], [{ x: 99, y: 90 }]];
    expect(pickHoveredPoint({ x: 100, y: 50 }, lines, OPTIONS)).toEqual({ line: 0, index: 0 });
    expect(pickHoveredPoint({ x: 100, y: 88 }, lines, OPTIONS)).toEqual({ line: 1, index: 0 });
  });

  it("1 本の線の中では、横がいちばん近い点を選ぶ", () => {
    const line = [{ x: 0, y: 10 }, { x: 50, y: 12 }, { x: 100, y: 14 }];
    expect(pickHoveredPoint({ x: 60, y: 12 }, [line], OPTIONS)).toEqual({ line: 0, index: 1 });
  });

  it("縦に離れすぎ（28px 超え）・横に離れすぎ（40px 超え）なら、出さない", () => {
    const line = [{ x: 100, y: 100 }];
    expect(pickHoveredPoint({ x: 100, y: 140 }, [line], OPTIONS)).toBeNull();
    expect(pickHoveredPoint({ x: 150, y: 100 }, [line], OPTIONS)).toBeNull();
    expect(pickHoveredPoint({ x: 120, y: 110 }, [line], OPTIONS)).toEqual({ line: 0, index: 0 });
  });

  it("点が無い線・線が無いときは null", () => {
    expect(pickHoveredPoint({ x: 1, y: 1 }, [[]], OPTIONS)).toBeNull();
    expect(pickHoveredPoint({ x: 1, y: 1 }, [], OPTIONS)).toBeNull();
  });

  it("棒グラフ（ignoreY）は、縦が離れていても、横がいちばん近い点を選ぶ", () => {
    const line = [{ x: 100, y: 20 }];
    expect(pickHoveredPoint({ x: 105, y: 150 }, [line], { ...OPTIONS, ignoreY: true })).toEqual({ line: 0, index: 0 });
  });
});

describe("placeLabel（札を置く位置）", () => {
  const plot = { x: 50, y: 10, width: 300, height: 200 };
  const size = { width: 90, height: 30 };

  it("ふつうは点の右に置く", () => {
    expect(placeLabel({ x: 100, y: 80 }, size, plot)).toEqual({ x: 110, y: 65 });
  });

  it("右にはみ出すときは、点の左に置く", () => {
    expect(placeLabel({ x: 300, y: 80 }, size, plot).x).toBe(300 - 10 - 90);
  });

  it("上下は、グラフの中に収める", () => {
    expect(placeLabel({ x: 100, y: 12 }, size, plot).y).toBe(10);
    expect(placeLabel({ x: 100, y: 205 }, size, plot).y).toBe(10 + 200 - 30);
  });
});
