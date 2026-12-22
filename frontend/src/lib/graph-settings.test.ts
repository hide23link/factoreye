import { describe, expect, it } from "vitest";

import type { Widget, WidgetConfig } from "../types";
import { GRAPH_KINDS, buildSettingsPatch, draftProblem, isEmptyRange, kindOf, kindPatch, makeDraft, parseAxisValue, visibleSensorIds } from "./graph-settings";

function widget(config: WidgetConfig = {}, sensorIds = ["s1"]): Widget {
  return {
    id: "w1",
    dashboardId: "d1",
    sensorId: sensorIds[0] ?? null,
    type: sensorIds.length > 1 ? "MultiSensorComparison" : "SensorGraph",
    gridColumn: 1,
    gridRow: 1,
    gridWidth: 6,
    gridHeight: 6,
    config: { sensorIds, ...config },
    createdAt: "",
    updatedAt: "",
  };
}

const SENSORS = [
  { id: "s1", name: "温度", unit: "°C" },
  { id: "s2", name: "湿度", unit: "%" },
  { id: "s3", name: "気圧", unit: "hPa" },
];
const NAMES = { s1: "温度", s2: "湿度", s3: "気圧" };

describe("グラフの種類（graphType・lineShape・stack を 1 つにまとめる）", () => {
  it("今の設定から、種類を読む。何も指定していなければ「折れ線」（直線）", () => {
    expect(kindOf({})).toBe("line");
    expect(kindOf({ lineShape: "smooth" })).toBe("smooth");
    expect(kindOf({ lineShape: "step" })).toBe("step");
    expect(kindOf({ graphType: "area" })).toBe("area");
    expect(kindOf({ graphType: "bar" })).toBe("bar");
    expect(kindOf({ graphType: "area", stack: "normal" })).toBe("areaStack");
    expect(kindOf({ graphType: "area", stack: "percent" })).toBe("areaPercent");
    expect(kindOf({ graphType: "bar", stack: "normal" })).toBe("barStack");
    expect(kindOf({ graphType: "bar", stack: "percent" })).toBe("barPercent");
  });

  it("どの種類も、選ぶと、同じ種類として読み戻せる（往復）", () => {
    for (const { value } of GRAPH_KINDS) {
      const config = { ...kindPatch(value) } as WidgetConfig;
      expect(kindOf(config)).toBe(value);
    }
  });

  it("積み上げのない種類を選ぶと、積み上げの設定を消す（undefined）。折れ線は graphType も消す", () => {
    expect(kindPatch("line")).toMatchObject({ graphType: undefined, stack: undefined, lineShape: "linear" });
    expect(kindPatch("bar")).toMatchObject({ graphType: "bar", stack: undefined });
  });

  it("選択肢は 9 つ。積み上げの 4 つだけ、stacked", () => {
    expect(GRAPH_KINDS).toHaveLength(9);
    expect(GRAPH_KINDS.filter((k) => k.stacked).map((k) => k.value)).toEqual(["areaStack", "areaPercent", "barStack", "barPercent"]);
  });
});

describe("visibleSensorIds（非表示にしたセンサーを除く）", () => {
  it("非表示のセンサーを除く。順番は保つ", () => {
    expect(visibleSensorIds(widget({ hiddenSensorIds: ["s2"] }, ["s1", "s2", "s3"]))).toEqual(["s1", "s3"]);
  });
  it("全部を隠しても、先頭の 1 つは残す（グラフを空にしない）", () => {
    expect(visibleSensorIds(widget({ hiddenSensorIds: ["s1", "s2"] }, ["s1", "s2"]))).toEqual(["s1"]);
  });
  it("指定が無ければ、全部", () => {
    expect(visibleSensorIds(widget({}, ["s1", "s2"]))).toEqual(["s1", "s2"]);
  });
});

describe("makeDraft（今の設定から、ダイアログの下書き）", () => {
  it("何も指定していない設定は、既定の値（線の太さ 2・目盛りの線あり・凡例は下・平均・30 秒）", () => {
    const draft = makeDraft(widget(), SENSORS);
    expect(draft).toMatchObject({
      title: "",
      kind: "line",
      rangeHours: 0,
      aggregation: "avg",
      refreshSeconds: 30,
      lineWidth: 2,
      fillPercent: 20,
      showPoints: false,
      showGrid: true,
      showTooltip: true,
      legendPosition: "bottom",
      showLegendTable: true,
      thresholdMode: "off",
      yMin: "",
      yMax: "",
    });
    expect(draft.series).toHaveLength(1);
    expect(draft.series[0]).toMatchObject({ id: "s1", name: "", visible: true, side: "left" });
  });

  it("保存してある値を読む（縦軸・名前・色・非表示・軸の左右）", () => {
    const draft = makeDraft(
      widget(
        {
          title: "居間",
          yAxisMin: 10,
          yAxisMax: 40,
          seriesNames: { s2: "湿度（居間）" },
          colors: ["#111111", "#222222"],
          hiddenSensorIds: ["s2"],
          axisSides: { s1: "right" },
          lineWidth: 3,
        },
        ["s1", "s2"],
      ),
      SENSORS,
    );
    expect(draft).toMatchObject({ title: "居間", yMin: "10", yMax: "40", lineWidth: 3 });
    expect(draft.series.map((s) => [s.id, s.name, s.visible, s.side, s.color])).toEqual([
      ["s1", "", true, "right", "#111111"],
      ["s2", "湿度（居間）", false, "right", "#222222"],
    ]);
  });
});

describe("buildSettingsPatch（変えた項目だけの差分）", () => {
  const w = widget({}, ["s1", "s2"]);
  const base = makeDraft(w, SENSORS);

  it("何も変えなければ、差分は空（保存しない）", () => {
    expect(buildSettingsPatch(base, structuredClone(base), NAMES)).toEqual({});
  });

  it("変えた項目だけが差分に入る。変えていない既定の値は、設定に書き込まない", () => {
    const patch = buildSettingsPatch(base, { ...base, title: "  居間の温度  ", showGrid: false, lineWidth: 3 }, NAMES);
    expect(patch).toEqual({ title: "居間の温度", showGrid: false, lineWidth: 3 });
  });

  it("グラフ名を空にすると、タイトルを消す（undefined）", () => {
    const named = makeDraft(widget({ title: "居間" }), SENSORS);
    expect(buildSettingsPatch(named, { ...named, title: "" }, NAMES)).toEqual({ title: undefined });
  });

  it("グラフの種類を変えると、graphType・lineShape・stack がそろって変わる", () => {
    expect(buildSettingsPatch(base, { ...base, kind: "areaStack" }, NAMES)).toEqual({ graphType: "area", lineShape: "linear", stack: "normal" });
    expect(buildSettingsPatch(base, { ...base, kind: "smooth" }, NAMES)).toEqual({ graphType: undefined, lineShape: "smooth", stack: undefined });
  });

  it("種類を変えていなければ、保存してある面＋なめらか などの組み合わせを、そのまま残す", () => {
    const odd = makeDraft(widget({ graphType: "area", lineShape: "smooth" }), SENSORS);
    expect(buildSettingsPatch(odd, { ...odd, showGrid: false }, NAMES)).toEqual({ showGrid: false });
  });

  it("センサーの「表示」を外すと、hiddenSensorIds。戻すと消える（undefined）。全部は隠せない（全部外しても保存しない）", () => {
    const hide = { ...base, series: base.series.map((s) => (s.id === "s2" ? { ...s, visible: false } : s)) };
    expect(buildSettingsPatch(base, hide, NAMES)).toEqual({ hiddenSensorIds: ["s2"] });
    const hiddenBase = makeDraft(widget({ hiddenSensorIds: ["s2"] }, ["s1", "s2"]), SENSORS);
    const show = { ...hiddenBase, series: hiddenBase.series.map((s) => ({ ...s, visible: true })) };
    expect(buildSettingsPatch(hiddenBase, show, NAMES)).toEqual({ hiddenSensorIds: undefined });
    const none = { ...base, series: base.series.map((s) => ({ ...s, visible: false })) };
    expect(buildSettingsPatch(base, none, NAMES)).toEqual({ hiddenSensorIds: undefined });
  });

  it("縦軸の左右・色は、全センサーぶんの形で保存する", () => {
    const next = { ...base, series: base.series.map((s) => (s.id === "s1" ? { ...s, side: "right" as const, color: "#abcdef" } : s)) };
    const patch = buildSettingsPatch(base, next, NAMES);
    expect(patch.axisSides).toEqual({ s1: "right", s2: base.series[1].side });
    expect(patch.colors).toEqual(["#abcdef", base.series[1].color]);
  });

  it("凡例の名前: センサーの名前と同じ・空欄は設定に書かない。全部消えたら seriesNames ごと消す", () => {
    const rename = { ...base, series: base.series.map((s) => (s.id === "s1" ? { ...s, name: "居間の温度" } : { ...s, name: "湿度" })) };
    expect(buildSettingsPatch(base, rename, NAMES).seriesNames).toEqual({ s1: "居間の温度" });
    const named = makeDraft(widget({ seriesNames: { s1: "居間の温度" } }, ["s1", "s2"]), SENSORS);
    const cleared = { ...named, series: named.series.map((s) => ({ ...s, name: "" })) };
    expect(buildSettingsPatch(named, cleared, NAMES)).toEqual({ seriesNames: undefined });
  });

  it("縦軸の範囲: 数にして保存、空欄は自動（undefined）に戻す、数でない文字は無視する", () => {
    expect(buildSettingsPatch(base, { ...base, yMin: "10", yMax: "40.5" }, NAMES)).toEqual({ yAxisMin: 10, yAxisMax: 40.5 });
    const fixed = makeDraft(widget({ yAxisMin: 10, yAxisMax: 40 }), SENSORS);
    expect(buildSettingsPatch(fixed, { ...fixed, yMin: "" }, NAMES)).toEqual({ yAxisMin: undefined });
    expect(buildSettingsPatch(base, { ...base, yMin: "abc" }, NAMES)).toEqual({});
  });

  it("軸の単位: 左右どちらかを入れると axisUnits。両方空なら消す", () => {
    expect(buildSettingsPatch(base, { ...base, axisUnitLeft: "度" }, NAMES)).toEqual({ axisUnits: { left: "度", right: undefined } });
    const withUnits = makeDraft(widget({ axisUnits: { left: "度" } }, ["s1", "s2"]), SENSORS);
    expect(buildSettingsPatch(withUnits, { ...withUnits, axisUnitLeft: "" }, NAMES)).toEqual({ axisUnits: undefined });
  });

  it("面の塗りの濃さは、% から 0〜1 に直す。しきい値の表示を変えると、古い showThresholds を消す", () => {
    expect(buildSettingsPatch(base, { ...base, fillPercent: 50 }, NAMES)).toEqual({ fillOpacity: 0.5 });
    expect(buildSettingsPatch(base, { ...base, thresholdMode: "both" }, NAMES)).toEqual({ thresholdMode: "both", showThresholds: undefined });
  });

  it("更新間隔は、選択肢にある値だけ保存する。期間の既定は 0 で全体に戻す", () => {
    expect(buildSettingsPatch(base, { ...base, refreshSeconds: 60 }, NAMES)).toEqual({ refreshSeconds: 60 });
    expect(buildSettingsPatch(base, { ...base, refreshSeconds: 7 }, NAMES)).toEqual({});
    const ranged = makeDraft(widget({ rangeHours: 6 }), SENSORS);
    expect(buildSettingsPatch(ranged, { ...ranged, rangeHours: 0 }, NAMES)).toEqual({ rangeHours: undefined });
  });
});

describe("入力の確認（縦軸の範囲）", () => {
  it("空欄は自動、数は数、数でない文字は無効", () => {
    expect(parseAxisValue("")).toBeUndefined();
    expect(parseAxisValue(" 12.5 ")).toBe(12.5);
    expect(parseAxisValue("abc")).toBeNull();
  });
  it("最小が最大以上は、範囲として成り立たない（どちらかが自動なら問題なし）", () => {
    expect(isEmptyRange("10", "10")).toBe(true);
    expect(isEmptyRange("20", "10")).toBe(true);
    expect(isEmptyRange("10", "20")).toBe(false);
    expect(isEmptyRange("", "10")).toBe(false);
  });
  it("draftProblem: 問題がなければ null。数でない・最小が最大以上なら、その場所を言う文", () => {
    const base = makeDraft(widget({}, ["s1", "s2"]), SENSORS);
    expect(draftProblem(base)).toBeNull();
    expect(draftProblem({ ...base, yMin: "x" })).toContain("左の縦軸の最小");
    expect(draftProblem({ ...base, yMin: "5", yMax: "5" })).toContain("左の縦軸");
    expect(draftProblem({ ...base, yRightMin: "9", yRightMax: "1" })).toContain("右の縦軸");
  });
});
