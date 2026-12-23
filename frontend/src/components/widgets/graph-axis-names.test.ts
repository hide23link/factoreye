import { describe, expect, it } from "vitest";

import { buildSettingsPatch, makeDraft } from "../../lib/graph-settings";
import type { Sensor, Widget } from "../../types";
import { graphAxisTitles } from "./graph-parts";

const sensors = [
  { id: "t", name: "炉の温度", unit: "°C" },
  { id: "p", name: "気圧計", unit: "hPa" },
] as Pick<Sensor, "id" | "name" | "unit">[];

const widget = (config: Widget["config"]) => ({ id: "w", type: "SensorGraph", sensorId: "t", config }) as Widget;

describe("縦軸の名前", () => {
  it("入力が無ければ自動の名前。入力があれば、単位を足さずにそのまま出す", () => {
    expect(graphAxisTitles(widget({}), sensors).left).toBe("温度 (℃)");
    expect(graphAxisTitles(widget({ axisNames: { left: "炉内" } }), sensors).left).toBe("炉内");
    expect(graphAxisTitles(widget({ axisNames: { left: "  " } }), sensors).left).toBe("温度 (℃)");
  });

  it("センサーが 1 つの複数グラフの自動の名前は、凡例の名前と軸の単位を使う", () => {
    const one = { id: "w", type: "MultiSensorComparison", sensorId: null, config: { sensorIds: ["t"], seriesNames: { t: "炉内" }, axisUnits: { left: "度" } } } as unknown as Widget;
    expect(graphAxisTitles(one, sensors).left).toBe("温度 (度)");
    const noUnit = [{ id: "t", name: "炉の温度", unit: "" }] as Pick<Sensor, "id" | "name" | "unit">[];
    expect(graphAxisTitles({ ...one, config: { sensorIds: ["t"], seriesNames: { t: "炉内" } } } as Widget, noUnit).left).toBe("炉内");
  });

  it("左右 2 軸では、左と右を別々に変えられる", () => {
    const two = widget({ sensorIds: ["t", "p"], axisNames: { right: "大気圧" } });
    expect(graphAxisTitles(two, sensors)).toMatchObject({ left: "温度 (℃)", right: "大気圧", autoRight: "気圧 (hPa)" });
  });

  it("0〜100% にそろえたグラフでも、入力した名前を使う", () => {
    const config = { sensorIds: ["t", "p"], axisMode: "normalized" as const, axisNames: { left: "くらべる" } };
    expect(graphAxisTitles(widget(config), sensors)).toMatchObject({ left: "くらべる", right: "" });
  });

  it("設定ダイアログの入力は axisNames に保存し、空欄に戻すと消す", () => {
    const base = makeDraft(widget({ axisNames: { left: "炉内" } }), sensors);
    expect(buildSettingsPatch(base, { ...base, axisNameLeft: "" }, {})).toEqual({ axisNames: undefined });
    expect(buildSettingsPatch(base, { ...base, axisNameLeft: " 庫内 " }, {})).toEqual({ axisNames: { left: "庫内", right: undefined } });
  });
});
