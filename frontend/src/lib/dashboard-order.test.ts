import { describe, expect, it } from "vitest";

import type { Dashboard } from "../types";
import { moveDashboard, sortDashboards } from "./dashboard-order";

const dashboard = (id: string, layoutConfig: Record<string, unknown> = {}) => ({ id, name: id, layoutConfig }) as unknown as Dashboard;

describe("ダッシュボードの並び順", () => {
  it("順番が無ければサーバーの順のまま。順番があれば、その順で、無いものは後ろ", () => {
    expect(sortDashboards([dashboard("a"), dashboard("b")]).map((d) => d.id)).toEqual(["a", "b"]);
    const sorted = sortDashboards([dashboard("new"), dashboard("b", { order: 1 }), dashboard("a", { order: 0 })]);
    expect(sorted.map((d) => d.id)).toEqual(["a", "b", "new"]);
  });

  it("移すと、番号が変わるものだけを返し、ほかの設定は残す", () => {
    const list = [dashboard("a", { order: 0, keep: true }), dashboard("b", { order: 1 }), dashboard("c", { order: 2 })];
    expect(moveDashboard(list, "c", 0)).toEqual([
      { id: "c", layoutConfig: { order: 0 } },
      { id: "a", layoutConfig: { order: 1, keep: true } },
      { id: "b", layoutConfig: { order: 2 } },
    ]);
    expect(moveDashboard(list, "b", 1)).toEqual([]);
  });
});
