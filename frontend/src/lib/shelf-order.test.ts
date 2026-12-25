import { describe, expect, it } from "vitest";

import type { Sensor, Widget } from "../types";
import { sortForShelf } from "./shelf-order";

const sensor = (name: string, unit: string, day: number): Sensor => ({
  id: name,
  name,
  ingestKey: name,
  unit,
  thresholdMinWarning: null,
  thresholdMinCritical: null,
  thresholdMaxWarning: null,
  thresholdMaxCritical: null,
  thresholdDeadBand: 0,
  enabled: true,
  createdAt: `2026-12-${String(day).padStart(2, "0")}T00:00:00Z`,
  updatedAt: "",
});
const widget = (type: string) => ({ type }) as Widget;
const sensors = [sensor("温度", "°C", 1), sensor("生産数", "個", 2), sensor("間隔", "秒", 3), sensor("稼働", "0/1", 4), sensor("湿度", "%", 5)];
const names = (type?: string) => sortForShelf(sensors, type ? widget(type) : undefined).map((s) => s.name);

describe("sortForShelf（下の棚の並び）", () => {
  it("部品を選んでいなければ、新しく登録した順", () => {
    expect(names()).toEqual(["湿度", "稼働", "間隔", "生産数", "温度"]);
  });
  it.each(["LineMonitor", "LineMonitorDetail"])("%s は、間隔 → 個数 → ほか（新しい順）", (type) => {
    expect(names(type)).toEqual(["間隔", "生産数", "湿度", "稼働", "温度"]);
  });
  it("稼働ステータス・生産管理・グラフは、向く種類を先に、その中では新しい順", () => {
    expect(names("ProductionStatus")[0]).toBe("稼働");
    expect(names("ProductionPlan")[0]).toBe("生産数");
    expect(names("SensorGraph")).toEqual(["湿度", "間隔", "温度", "稼働", "生産数"]);
  });
  it("元の並びは変えない。登録日時が読めないものは後ろ", () => {
    const list = [{ ...sensor("不明", "°C", 1), createdAt: "" }, sensor("温度", "°C", 1)];
    expect(sortForShelf(list, undefined).map((s) => s.name)).toEqual(["温度", "不明"]);
    expect(list[0].name).toBe("不明");
  });
});
