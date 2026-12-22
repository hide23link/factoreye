import { describe, expect, it } from "vitest";

import type { Widget } from "../types";
import { DEFAULT_RANGE } from "./timeRange";
import {
  setRowAxisRange,
  GRAPH_COLORS,
  effectiveBounds,
  effectiveRange,
  graphAxisSides,
  currentGraphColor,
  graphColor,
  graphSensorIds,
  graphSensorMovePatch,
  graphSensorPatch,
  nextGraphColor,
  bandEnds,
  graphDataOptions,
  graphStyle,
  graphYAxisPlan,
  graphYDomain,
  autoAxisRange,
  axisTicks,
  thresholdBands,
  thresholdLines,
  thresholdMode,
  thresholdOverlay,
} from "./graph-config";

type W = Pick<Widget, "type" | "sensorId" | "config">;
const graph = (sensorId: string | null, config: W["config"] = {}): W => ({ type: "SensorGraph", sensorId, config });

describe("graphSensorIds", () => {
  it("古いセンサーグラフは sensorId だけ", () => {
    expect(graphSensorIds(graph("a"))).toEqual(["a"]);
  });
  it("config.sensorIds があればそれを使う", () => {
    expect(graphSensorIds(graph("a", { sensorIds: ["a", "b"] }))).toEqual(["a", "b"]);
  });
  it("複数センサー比較は sensorId を見ない", () => {
    expect(graphSensorIds({ type: "MultiSensorComparison", sensorId: "x", config: { sensorIds: ["a"] } })).toEqual(["a"]);
  });
  it("センサー無し", () => {
    expect(graphSensorIds(graph(null))).toEqual([]);
  });
});

describe("graphColor", () => {
  it("選んだ色を優先する", () => {
    expect(graphColor(graph("a", { colors: ["#111111"] }), 0)).toBe("#111111");
  });
  it("従来の単色（color）を先頭の線に使う", () => {
    expect(graphColor(graph("a", { color: "#123456" }), 0)).toBe("#123456");
    expect(graphColor(graph("a", { color: "#123456" }), 1)).toBe(GRAPH_COLORS[1]);
  });
  it("複数センサー比較も、色を選んでいなければ新しい既定の並び", () => {
    expect(graphColor({ type: "MultiSensorComparison", config: {} }, 1)).toBe(GRAPH_COLORS[1]);
  });
  it("旧パレットで保存された色は、対応する新しい色で見せる（データは書き換えない）", () => {
    expect(graphColor(graph("a", { colors: ["#2563eb", "#ea580c"] }), 1)).toBe("#d6409f");
    expect(graphColor(graph("a", { color: "#16a34a" }), 0)).toBe("#2fa84f");
    expect(nextGraphColor("#2563eb")).toBe(GRAPH_COLORS[1]);
  });
  it("旧パレット 8 色は、すべて今のパレットの別々の色に置き換わる（2 つが同じ色にならない）", () => {
    const legacy = ["#2563eb", "#ea580c", "#16a34a", "#9333ea", "#0d9488", "#db2777", "#dc2626", "#6b7280"];
    const converted = legacy.map(currentGraphColor);
    expect(new Set(converted).size).toBe(legacy.length);
    for (const color of converted) expect(GRAPH_COLORS).toContain(color);
    // 置き換えた色は、もう一度置き換えない（同じ結果になる）
    expect(converted.map(currentGraphColor)).toEqual(converted);
  });
  it("旧色から色を切り替え続けると、今のパレットを一周して戻る", () => {
    let color = nextGraphColor("#2563eb");
    const seen: string[] = [];
    for (let i = 0; i < GRAPH_COLORS.length; i += 1) {
      seen.push(color);
      color = nextGraphColor(color);
    }
    expect(new Set(seen).size).toBe(GRAPH_COLORS.length);
    expect(color).toBe(seen[0]);
  });
  it("既定の色は、橙・赤（警告・超過の色と紛らわしい）を含まず、どの 2 色も別の色", () => {
    expect(new Set(GRAPH_COLORS).size).toBe(GRAPH_COLORS.length);
    expect(GRAPH_COLORS).not.toContain("#ea580c");
    expect(GRAPH_COLORS).not.toContain("#dc2626");
  });
  it("次の色は一周して戻る", () => {
    expect(nextGraphColor(GRAPH_COLORS[0])).toBe(GRAPH_COLORS[1]);
    expect(nextGraphColor(GRAPH_COLORS[GRAPH_COLORS.length - 1])).toBe(GRAPH_COLORS[0]);
    expect(nextGraphColor("#abcdef")).toBe(GRAPH_COLORS[0]);
  });
});

describe("graphSensorPatch", () => {
  it("センサーを外しても、残った線の色が入れ替わらない", () => {
    const widget = graph("a", { sensorIds: ["a", "b", "c"], colors: ["#111111", "#222222", "#333333"] });
    const patch = graphSensorPatch(widget, ["a", "c"], [0, 2]);
    expect(patch.sensorId).toBe("a");
    expect(patch.config.sensorIds).toEqual(["a", "c"]);
    expect(patch.config.colors).toEqual(["#111111", "#333333"]);
  });
  it("追加したセンサーには既定の色", () => {
    const patch = graphSensorPatch(graph("a"), ["a", "b"], [0]);
    expect(patch.config.colors).toEqual([GRAPH_COLORS[0], GRAPH_COLORS[1]]);
  });
  it("複数センサー比較の sensorId は null のまま", () => {
    const patch = graphSensorPatch({ type: "MultiSensorComparison", config: {} }, ["a"], [0]);
    expect(patch.sensorId).toBeNull();
  });
});

describe("effectiveRange", () => {
  it("固有の期間が無ければダッシュボード全体", () => {
    expect(effectiveRange({ config: {} }, DEFAULT_RANGE)).toBe(DEFAULT_RANGE);
  });
  it("固有の期間があれば、直近 N 時間", () => {
    expect(effectiveBounds({ config: { rangeHours: 6 } }, DEFAULT_RANGE, 7 * 3600_000)).toEqual({
      from: 3600_000,
      to: 7 * 3600_000,
    });
  });
});

describe("thresholdLines / graphYDomain", () => {
  it("データが 1 つも無く、しきい値も無いときは、0〜1 の範囲を残す（目盛りを消さない）。手動の範囲は優先", () => {
    expect(graphYDomain({}, [], [])).toEqual([0, 1]);
    expect(graphYDomain({ yAxisMax: 50 }, [], [])).toEqual([0, 50]);
  });

  const sensor = {
    thresholdMaxWarning: 190,
    thresholdMaxCritical: 195,
    thresholdMinWarning: null,
    thresholdMinCritical: null,
  };

  it("設定されているしきい値だけを線にする", () => {
    expect(thresholdLines(sensor).map((l) => [l.value, l.severity])).toEqual([
      [190, "warning"],
      [195, "critical"],
    ]);
  });

  it("縦軸が自動のとき、しきい値が範囲に入るよう広げる", () => {
    const [min, max] = graphYDomain({}, [190, 195]);
    expect(typeof min).toBe("function");
    expect(typeof max).toBe("function");
    // データが 180〜185 でも、上は 195 まで見える。下はデータのまま
    expect((min as (v: number) => number)(180)).toBe(180);
    expect((max as (v: number) => number)(185)).toBe(195);
    expect((max as (v: number) => number)(200)).toBe(200);
  });

  it("手動で決めた値を優先する。しきい値が無ければ自動", () => {
    expect(graphYDomain({ yAxisMin: 0, yAxisMax: 100 }, [190])).toEqual([0, 100]);
    expect(graphYDomain({}, [])).toEqual(["auto", "auto"]);
  });
});

describe("graphStyle（見た目の読み方）", () => {
  it("何も指定していない設定は、線も面も直線（2026-12-22 に線グラフの既定を、なめらかから直線へ）、太さ2（2026-12-22 に 1 から変更）、塗り0.2、グリッド・ツールチップあり、凡例は下", () => {
    expect(graphStyle({})).toEqual({
      curveType: "linear",
      lineWidth: 2,
      fillOpacity: 0.2,
      showPoints: false,
      showGrid: true,
      showTooltip: true,
      legendPosition: "bottom",
    });
    expect(graphStyle({ graphType: "area" }).curveType).toBe("linear");
  });

  it("線の形を選ぶと、recharts の曲線の種類になる", () => {
    expect(graphStyle({ lineShape: "linear" }).curveType).toBe("linear");
    expect(graphStyle({ lineShape: "step" }).curveType).toBe("stepAfter");
    expect(graphStyle({ lineShape: "smooth", graphType: "area" }).curveType).toBe("monotone");
  });

  it("太さ・塗りは範囲に丸め、数値でない値や未知の文字列は既定に戻す", () => {
    expect(graphStyle({ lineWidth: 99 }).lineWidth).toBe(6);
    expect(graphStyle({ lineWidth: -3 }).lineWidth).toBe(0.5);
    expect(graphStyle({ lineWidth: Number.NaN }).lineWidth).toBe(2);
    expect(graphStyle({ fillOpacity: 5 }).fillOpacity).toBe(1);
    expect(graphStyle({ lineShape: "zigzag" as never }).curveType).toBe("linear");
    expect(graphStyle({ legendPosition: "top" as never }).legendPosition).toBe("bottom");
  });

  it("オフにした項目だけ変わる", () => {
    expect(graphStyle({ showGrid: false, showTooltip: false, showPoints: true, legendPosition: "right" })).toMatchObject({
      showGrid: false,
      showTooltip: false,
      showPoints: true,
      legendPosition: "right",
    });
  });
});

describe("thresholdMode", () => {
  it("thresholdMode が無ければ、従来の showThresholds に従う（true は線）", () => {
    expect(thresholdMode({})).toBe("off");
    expect(thresholdMode({ showThresholds: true })).toBe("line");
  });
  it("thresholdMode があれば、それを優先する（showThresholds が残っていても）", () => {
    expect(thresholdMode({ showThresholds: true, thresholdMode: "off" })).toBe("off");
    expect(thresholdMode({ thresholdMode: "both" })).toBe("both");
  });
  it("未知の値は、showThresholds に戻る", () => {
    expect(thresholdMode({ thresholdMode: "bad" as never, showThresholds: true })).toBe("line");
  });
});

describe("thresholdBands", () => {
  const none = { thresholdMaxWarning: null, thresholdMaxCritical: null, thresholdMinWarning: null, thresholdMinCritical: null };
  it("しきい値が無ければ帯も無い", () => {
    expect(thresholdBands(none)).toEqual([]);
  });
  it("上限: 軽故障は 軽故障〜重故障、重故障は 重故障〜上（端なし）", () => {
    const bands = thresholdBands({ ...none, thresholdMaxWarning: 80, thresholdMaxCritical: 90 });
    expect(bands).toEqual([
      { from: 80, to: 90, severity: "warning" },
      { from: 90, to: null, severity: "critical" },
    ]);
  });
  it("下限も同様に、下へ向かう。重故障だけのときは重故障の帯だけ", () => {
    expect(thresholdBands({ ...none, thresholdMinWarning: 10, thresholdMinCritical: 5 })).toEqual([
      { from: 5, to: 10, severity: "warning" },
      { from: null, to: 5, severity: "critical" },
    ]);
    expect(thresholdBands({ ...none, thresholdMaxCritical: 90 })).toEqual([{ from: 90, to: null, severity: "critical" }]);
  });
  it("軽故障だけのときは、上（端なし）まで軽故障の色", () => {
    expect(thresholdBands({ ...none, thresholdMaxWarning: 80 })).toEqual([{ from: 80, to: null, severity: "warning" }]);
  });
});

describe("thresholdOverlay", () => {
  const sensor = { thresholdMaxWarning: 80, thresholdMaxCritical: 90, thresholdMinWarning: null, thresholdMinCritical: null };
  it("表示しない／センサーが無いときは、何も重ねず、縦軸も広げない", () => {
    expect(thresholdOverlay({}, sensor)).toEqual({ axisValues: [], lines: [], bands: [] });
    expect(thresholdOverlay({ thresholdMode: "line" }, undefined)).toEqual({ axisValues: [], lines: [], bands: [] });
  });
  it("線だけ・帯だけ・両方で、重ねるものが変わる。縦軸はどれでも広げる", () => {
    const line = thresholdOverlay({ thresholdMode: "line" }, sensor);
    expect(line.lines).toHaveLength(2);
    expect(line.bands).toEqual([]);
    expect(line.axisValues).toEqual([80, 90]);

    const area = thresholdOverlay({ thresholdMode: "area" }, sensor);
    expect(area.lines).toEqual([]);
    expect(area.bands).toHaveLength(2);
    expect(area.axisValues).toEqual([80, 90]);

    const both = thresholdOverlay({ thresholdMode: "both" }, sensor);
    expect(both.lines).toHaveLength(2);
    expect(both.bands).toHaveLength(2);
  });
  it("古い showThresholds: true は線", () => {
    expect(thresholdOverlay({ showThresholds: true }, sensor).lines).toHaveLength(2);
  });
});

describe("graphDataOptions", () => {
  it("何も指定していない古い設定は、平均・30秒・実際の値・積み上げなし", () => {
    expect(graphDataOptions({}, 1)).toEqual({ aggregation: "avg", refreshMs: 30_000, axisMode: "shared", stack: "none", stackable: false });
  });
  it("区間の値と更新間隔を選べる。選択肢にない間隔・未知の値は既定に戻す", () => {
    expect(graphDataOptions({ aggregation: "max", refreshSeconds: 10 }, 1)).toMatchObject({ aggregation: "max", refreshMs: 10_000 });
    expect(graphDataOptions({ refreshSeconds: 7 }, 1).refreshMs).toBe(30_000);
    expect(graphDataOptions({ refreshSeconds: 0 }, 1).refreshMs).toBe(30_000);
    expect(graphDataOptions({ aggregation: "median" as never }, 1).aggregation).toBe("avg");
  });
  it("0〜100% と積み上げは、センサー2つ以上のときだけ効く", () => {
    expect(graphDataOptions({ axisMode: "normalized" }, 1).axisMode).toBe("shared");
    expect(graphDataOptions({ axisMode: "normalized" }, 2).axisMode).toBe("normalized");
    expect(graphDataOptions({ graphType: "area", stack: "normal" }, 1).stack).toBe("none");
    expect(graphDataOptions({ graphType: "area", stack: "normal" }, 2).stack).toBe("normal");
  });
  it("積み上げは、面・棒で、縦軸が実際の値のときだけ効く（線グラフ・0〜100% では無効）", () => {
    expect(graphDataOptions({ graphType: "line", stack: "normal" }, 2).stack).toBe("none");
    expect(graphDataOptions({ stack: "normal" }, 2).stack).toBe("none");
    expect(graphDataOptions({ graphType: "bar", stack: "percent" }, 2).stack).toBe("percent");
    expect(graphDataOptions({ graphType: "area", stack: "normal", axisMode: "normalized" }, 2).stack).toBe("none");
  });
});

describe("axisTicks（縦軸の目盛り）", () => {
  it("等間隔の切りのよい数を、範囲の両端まで並べる（上端の半端な値を混ぜない）", () => {
    expect(axisTicks([-90, -40])).toEqual([-90, -80, -70, -60, -50, -40]);
    expect(axisTicks([74500, 76500])).toEqual([74500, 75000, 75500, 76000, 76500]);
    expect(axisTicks([0, 2])).toEqual([0, 0.5, 1, 1.5, 2]);
  });
  it("自動の範囲（autoAxisRange）と同じ間隔になる", () => {
    const range = autoAxisRange([1028.3, 1028.5])!;
    expect(axisTicks([range.low, range.high])).toEqual([1028.25, 1028.3, 1028.35, 1028.4, 1028.45, 1028.5, 1028.55]);
  });
  it("手動の範囲（0〜37 など）では、範囲内の倍数だけ並べる", () => {
    expect(axisTicks([0, 37])).toEqual([0, 10, 20, 30]);
  });
  it("範囲が数で決まっていないときは undefined（recharts に任せる）", () => {
    expect(axisTicks(["auto", "auto"])).toBeUndefined();
    expect(axisTicks([0, (v: number) => v])).toBeUndefined();
    expect(axisTicks([5, 5])).toBeUndefined();
  });
});

describe("autoAxisRange（縦軸が自動のときの範囲）", () => {
  it("最小・最大の外に余白をとる（気圧 1028.3〜1028.5 で、1028.3 が下端にならない）", () => {
    const range = autoAxisRange([1028.4, 1028.3, 1028.5])!;
    expect(range.low).toBeLessThan(1028.3);
    expect(range.high).toBeGreaterThan(1028.5);
    // 4 区間の目盛りが、切りのよい数に並ぶ
    expect(range).toEqual({ low: 1028.25, high: 1028.55 });
  });

  it("全部同じ値でも、値が真ん中あたりに来る", () => {
    const range = autoAxisRange([1028.4, 1028.4])!;
    expect(range.low).toBeLessThan(1028.4);
    expect(range.high).toBeGreaterThan(1028.4);
    expect(autoAxisRange([0, 0])).toEqual({ low: 0, high: 1 });
  });

  it("全部同じ小さい整数（回数など）は、0.998〜1.002 のような細かすぎる範囲にせず、前後に 1 ずつ広げる", () => {
    expect(autoAxisRange([1, 1, 1])).toEqual({ low: 0, high: 2 });
    expect(autoAxisRange([-3, -3])).toEqual({ low: -4, high: -2 });
  });

  it("全部同じ 1 未満の小数（0.05 V など）は、値に比例して広げ、線が底に貼りつかない", () => {
    for (const value of [0.05, 0.003, -0.05]) {
      const range = autoAxisRange([value, value])!;
      const position = (value - range.low) / (range.high - range.low);
      expect(position).toBeGreaterThan(0.2);
      expect(position).toBeLessThan(0.8);
    }
    // 0 と整数は、回数なので 1 広げる（0 は下端の 0 に置く）
    expect(autoAxisRange([0, 0])).toEqual({ low: 0, high: 1 });
  });

  it("ふつうの幅の値", () => {
    expect(autoAxisRange([20.3, 25.1])).toEqual({ low: 18, high: 26 });
    expect(autoAxisRange([-12.5, -3])).toEqual({ low: -14, high: -2 });
  });

  it("0 以上のデータは、負の側へ伸ばさない（湿度・個数など）", () => {
    expect(autoAxisRange([0, 100])).toEqual({ low: 0, high: 120 });
    expect(autoAxisRange([3, 97])).toEqual({ low: 0, high: 120 });
    expect(autoAxisRange([0, 37])).toEqual({ low: 0, high: 50 });
    expect(autoAxisRange([0, 5])).toEqual({ low: 0, high: 6 });
    // 0 以下のデータは、正の側へ伸ばさない
    expect(autoAxisRange([-100, 0])).toEqual({ low: -120, high: 0 });
  });

  it("極端な値でも、例外にならず、終わる（決められなければ undefined）", () => {
    expect(autoAxisRange([-1e308, 1e308])).toBeUndefined();
    expect(() => autoAxisRange([1e-99, 2e-99])).not.toThrow();
    expect(autoAxisRange([1e12, 1e12 + 3])).toBeDefined();
  });

  it("値が無ければ undefined", () => {
    expect(autoAxisRange([])).toBeUndefined();
    expect(autoAxisRange([NaN])).toBeUndefined();
  });

  it("graphYDomain: データがあれば余白つきの数で返す。手動の値は優先", () => {
    expect(graphYDomain({}, [], [1028.3, 1028.5])).toEqual([1028.25, 1028.55]);
    expect(graphYDomain({ yAxisMin: 1020 }, [], [1028.3, 1028.5])).toEqual([1020, 1028.55]);
    // しきい値も範囲に入る
    const [low, high] = graphYDomain({}, [195], [180, 185]) as [number, number];
    expect(low).toBeLessThan(180);
    expect(high).toBeGreaterThan(195);
  });
});

describe("graphYAxisPlan", () => {
  it("実際の値: 手動の範囲、無ければしきい値込みの自動", () => {
    const plan = graphYAxisPlan({ yAxisMin: 0, yAxisMax: 100 }, graphDataOptions({}, 2), []);
    expect(plan).toEqual({ domain: [0, 100], scale: "values" });
  });
  it("0〜100% にそろえるときは 0〜100。手動の縦軸は使わない", () => {
    const plan = graphYAxisPlan({ axisMode: "normalized", yAxisMin: 5, yAxisMax: 6 }, graphDataOptions({ axisMode: "normalized" }, 2), []);
    expect(plan).toEqual({ domain: [0, 100], scale: "percent" });
  });
  it("100% 積み上げは 0〜1（recharts の換算後）", () => {
    const options = graphDataOptions({ graphType: "area", stack: "percent" }, 2);
    expect(graphYAxisPlan({}, options, [])).toEqual({ domain: [0, 1], scale: "percentStack" });
  });
});

describe("graphDataOptions: stackable", () => {
  it("積み上げを選べるのは、センサー2つ以上の面・棒で、実際の値の縦軸のとき", () => {
    expect(graphDataOptions({ graphType: "area" }, 2).stackable).toBe(true);
    expect(graphDataOptions({ graphType: "bar" }, 2).stackable).toBe(true);
    expect(graphDataOptions({ graphType: "line" }, 2).stackable).toBe(false);
    expect(graphDataOptions({ graphType: "area" }, 1).stackable).toBe(false);
    expect(graphDataOptions({ graphType: "area", axisMode: "normalized" }, 2).stackable).toBe(false);
  });
});

describe("bandEnds", () => {
  it("手動の縦軸が無ければ、自動の縦軸の範囲（autoAxisRange）から、少し外へ余らせる", () => {
    // データとしきい値 70〜92 → 縦軸は 65〜95
    const ends = bandEnds({}, [70, 92], [80, 90]);
    expect(ends.low).toBeCloseTo(64.4);
    expect(ends.high).toBeCloseTo(95.6);
  });
  it("データが無ければ、しきい値の最小〜最大から、少し外へ余らせる", () => {
    expect(bandEnds({}, [], [80, 90])).toEqual({ low: 80 - 0.2, high: 90 + 0.2 });
  });
  it("手動の縦軸があれば、その範囲を使う", () => {
    const ends = bandEnds({ yAxisMin: 0, yAxisMax: 100 }, [70, 92], [80, 90]);
    expect(ends.low).toBeCloseTo(-2);
    expect(ends.high).toBeCloseTo(102);
  });
  it("データもしきい値も無いときは、0〜1。値がすべて同じでも幅を持たせる", () => {
    expect(bandEnds({}, [], [])).toEqual({ low: 0, high: 1 });
    expect(bandEnds({}, [], [5])).toEqual({ low: 4, high: 6 });
    const ends = bandEnds({}, [5, 5], [5]);
    expect(ends.low).toBeLessThan(5);
    expect(ends.high).toBeGreaterThan(5);
  });
});

describe("graphAxisSides（縦軸の左右）", () => {
  const units: Record<string, string> = { a: "V", b: "V", c: "A", d: "℃" };
  const unitOf = (id: string) => units[id];

  it("単位が同じセンサーは同じ軸（1種類なら右の軸は使わない）", () => {
    const r = graphAxisSides({}, ["a", "b"], unitOf);
    expect(r.sides).toEqual({ a: "left", b: "left" });
    expect(r.dual).toBe(false);
    expect(r.leftUnit).toBe("V");
  });

  it("単位が2種類なら、最初の単位を左、次の単位を右にする", () => {
    const r = graphAxisSides({}, ["a", "c", "b"], unitOf);
    expect(r.sides).toEqual({ a: "left", c: "right", b: "left" });
    expect(r.dual).toBe(true);
    expect(r.leftUnit).toBe("V");
    expect(r.rightUnit).toBe("A");
  });

  it("3種類目以降の単位は、既定では左", () => {
    const r = graphAxisSides({}, ["c", "a", "d"], unitOf);
    expect(r.sides).toEqual({ c: "left", a: "right", d: "left" });
    expect(r.leftUnit).toBe(""); // 単位が混ざる軸は、単位を付けない
    expect(r.rightUnit).toBe("V");
  });

  it("設定で選んだ左右は既定より優先する（不正な値は無視）", () => {
    const config = { axisSides: { a: "right", c: "left", b: "bogus" } } as unknown as Parameters<typeof graphAxisSides>[0];
    const r = graphAxisSides(config, ["a", "b", "c"], unitOf);
    expect(r.sides).toEqual({ a: "right", b: "left", c: "left" });
    expect(r.dual).toBe(true);
    expect(r.leftUnit).toBe(""); // 単位が混ざる軸は、単位を付けない
    expect(r.rightUnit).toBe("V");
  });

  it("単位が不明のセンサーは空の単位として扱い、軸の単位には出さない", () => {
    const r = graphAxisSides({}, ["x", "a"], () => undefined);
    expect(r.sides).toEqual({ x: "left", a: "left" });
    expect(r.leftUnit).toBe("");
  });
});

describe("graphAxisSides の単位の入力（axisUnits）", () => {
  const units: Record<string, string> = { a: "V", c: "A" };
  const unitOf = (id: string) => units[id];

  it("入力した単位は、自動の単位より優先する。空欄（空白だけ）は自動に戻る", () => {
    const config = { axisUnits: { left: " 電圧[V] ", right: "  " } };
    const r = graphAxisSides(config, ["a", "c"], unitOf);
    expect(r.leftUnit).toBe("電圧[V]");
    expect(r.rightUnit).toBe("A");
  });

  it("一軸のときも、入力した単位を左の軸に使う", () => {
    const r = graphAxisSides({ axisUnits: { left: "kW" } }, ["a"], unitOf);
    expect(r.dual).toBe(false);
    expect(r.leftUnit).toBe("kW");
  });
});

describe("graphSensorMovePatch", () => {
  const widget = graph("a", { sensorIds: ["a", "b", "c"], colors: ["#111111", "#222222", "#333333"] });
  it("後ろへ動かすと、色もセンサーと一緒に動く", () => {
    const patch = graphSensorMovePatch(widget, 0, 1);
    expect(patch?.config.sensorIds).toEqual(["b", "a", "c"]);
    expect(patch?.config.colors).toEqual(["#222222", "#111111", "#333333"]);
    expect(patch?.sensorId).toBe("b");
  });
  it("前へ動かせる", () => {
    const patch = graphSensorMovePatch(widget, 2, -1);
    expect(patch?.config.sensorIds).toEqual(["a", "c", "b"]);
    expect(patch?.config.colors).toEqual(["#111111", "#333333", "#222222"]);
  });
  it("端と範囲外は動かさない（null）", () => {
    expect(graphSensorMovePatch(widget, 0, -1)).toBeNull();
    expect(graphSensorMovePatch(widget, 2, 1)).toBeNull();
    expect(graphSensorMovePatch(widget, 5, -1)).toBeNull();
  });
});

describe("setRowAxisRange（計器グラフの行ごとの縦軸）", () => {
  it("行の最小・最大を足し、ほかの行は残す", () => {
    expect(setRowAxisRange(undefined, "s1", "min", 1000)).toEqual({ s1: { min: 1000 } });
    expect(setRowAxisRange({ s1: { min: 1000 }, s2: { max: 50 } }, "s1", "max", 1025)).toEqual({ s1: { min: 1000, max: 1025 }, s2: { max: 50 } });
  });

  it("空欄にした側は消し、両方空になった行は一覧から消す（自動に戻る）", () => {
    expect(setRowAxisRange({ s1: { min: 1000, max: 1025 } }, "s1", "min", null)).toEqual({ s1: { max: 1025 } });
    expect(setRowAxisRange({ s1: { max: 1025 }, s2: { min: 0 } }, "s1", "max", null)).toEqual({ s2: { min: 0 } });
  });
});
