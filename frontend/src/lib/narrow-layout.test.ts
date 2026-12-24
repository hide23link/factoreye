import { describe, expect, it } from "vitest";

import type { Widget } from "../types";
import { narrowHeightPx, widgetsInPhoneOrder, widgetsInReadingOrder } from "./narrow-layout";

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

});

describe("widgetsInPhoneOrder", () => {
  const at = (id: string, gridColumn: number, gridRow: number) => ({ id, type: "StatValue", gridColumn, gridRow, gridWidth: 3, gridHeight: 3, config: {} }) as unknown as Widget;
  const widgets = [at("b", 4, 1), at("a", 1, 1), at("c", 1, 4)];
  const ids = (config?: Record<string, unknown>) => widgetsInPhoneOrder(widgets, config).map((w) => w.id);

  it("並べ替えていなければ読み順", () => expect(ids({ order: 1 })).toEqual(["a", "b", "c"]));
  it("並べ替えた順に出し、消えた ID は無視する", () => expect(ids({ phoneOrder: ["c", "消えた", "a", "b"] })).toEqual(["c", "a", "b"]));
  it("順番に無い部品は、読み順で後ろ", () => expect(ids({ phoneOrder: ["c"] })).toEqual(["c", "a", "b"]));
  it("壊れた値（取り込みなどで ID が変わった・形が違う）でも落ちない", () => {
    expect(ids({ phoneOrder: ["x", 1, null] })).toEqual(["a", "b", "c"]);
    expect(ids({ phoneOrder: "abc" })).toEqual(["a", "b", "c"]);
  });
});
