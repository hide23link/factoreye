import { describe, expect, it } from "vitest";

import type { Widget } from "../types";
import { groupNarrowWidgets, narrowHeightPx, reorderedLayout, widgetsInReadingOrder } from "./narrow-layout";

describe("スマホの縦 1 列の並び", () => {
  const w = (id: string, row: number, column: number, type: Widget["type"] = "StatValue", config: Widget["config"] = {}): Widget => ({
    id,
    dashboardId: "d1",
    sensorId: null,
    type,
    gridColumn: column,
    gridRow: row,
    gridWidth: 3,
    gridHeight: 4,
    config,
    createdAt: "",
    updatedAt: "",
  });

  it("置いた位置の順（上の段から、同じ段なら左から）に並べる", () => {
    const order = widgetsInReadingOrder([w("c", 6, 1), w("b", 1, 10), w("a", 1, 1)]).map((x) => x.id);
    expect(order).toEqual(["a", "b", "c"]);
  });

  it("計器は低く、グラフは既定の高さにする", () => {
    expect(narrowHeightPx(w("t", 1, 1, "TapeGauge"))).toBe(168);
    expect(narrowHeightPx(w("s", 1, 1))).toBe(320);
  });

  it("系統図は 1 列の短い高さ（機器は横に並べて、横にスクロールするため）", () => {
    expect(narrowHeightPx(w("d", 1, 1, "DeviceTree"))).toBe(200);
  });

  it("計器が 2 つ続くところは 2 列に並べ、奇数個の最後や、計器でないものは 1 列のまま", () => {
    const groups = groupNarrowWidgets([
      w("t1", 1, 1, "TapeGauge"),
      w("t2", 1, 4, "TapeGauge"),
      w("t3", 1, 7, "TapeGauge"),
      w("g", 2, 1, "SensorGraph"),
      w("t4", 3, 1, "TapeGauge"),
    ]);
    expect(groups.map((g) => ({ pair: g.pair, ids: g.widgets.map((x) => x.id) }))).toEqual([
      { pair: true, ids: ["t1", "t2"] },
      { pair: false, ids: ["t3"] },
      { pair: false, ids: ["g"] },
      { pair: false, ids: ["t4"] },
    ]);
  });
});

describe("reorderedLayout", () => {
  const at = (id: string, gridColumn: number, gridRow: number, gridWidth: number, gridHeight: number) =>
    ({ id, type: "StatValue", gridColumn, gridRow, gridWidth, gridHeight, config: {} }) as unknown as Widget;
  const widgets = [at("a", 1, 1, 6, 4), at("b", 7, 1, 6, 4), at("c", 1, 5, 12, 6), at("d", 1, 11, 3, 3)];
  const read = (boxes: { i: string; x: number; y: number }[]) => [...boxes].sort((p, q) => p.y - q.y || p.x - q.x).map((box) => box.i);
  const overlaps = (boxes: { x: number; y: number; w: number; h: number }[]) =>
    boxes.some((p, i) => boxes.slice(i + 1).some((q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h));

  it("順番を変えなければ、位置は変わらない", () => {
    expect(reorderedLayout(widgets, ["a", "b", "c", "d"]).map((box) => [box.x, box.y])).toEqual([[0, 0], [6, 0], [0, 4], [0, 10]]);
  });

  it("同じ大きさの隣どうしは、位置がそのまま入れ替わる", () => {
    const boxes = reorderedLayout(widgets, ["b", "a", "c", "d"]);
    expect(boxes.map((box) => [box.i, box.x, box.y])).toEqual([["b", 0, 0], ["a", 6, 0], ["c", 0, 4], ["d", 0, 10]]);
  });

  it.each([["d", "c", "b", "a"], ["c", "a", "b", "d"], ["a", "d", "c", "b"]])("どの順でも、読み順がそのとおりで、重ならず、大きさは変わらない（%s %s %s %s）", (...ids) => {
    const boxes = reorderedLayout(widgets, ids);
    expect(read(boxes)).toEqual(ids);
    expect(overlaps(boxes)).toBe(false);
    for (const box of boxes) {
      const widget = widgets.find((w) => w.id === box.i);
      expect([box.w, box.h]).toEqual([widget?.gridWidth, widget?.gridHeight]);
      expect(box.x + box.w).toBeLessThanOrEqual(12);
    }
  });
});
