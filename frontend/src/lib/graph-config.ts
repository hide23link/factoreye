/**
 * グラフ系ウィジェット（センサーグラフ・複数センサー比較）の設定の読み書き。
 *
 * センサーの持ち方が2通りある:
 * - センサーグラフ: 先頭のセンサーを widget.sensorId に、全員を config.sensorIds に入れる
 *   （センサー1つだけの古いデータは sensorId のみ。そのまま読める）
 * - 複数センサー比較: config.sensorIds のみ（sensorId は null）
 *
 * 【誰が使うか】SensorGraphWidget、MultiSensorComparisonWidget、GraphSettings、widget-sensors。
 */
import type { Sensor, Widget, WidgetConfig } from "../types";
import { resolveRange, type ResolvedRange, type TimeRange } from "./timeRange";

/**
 * 色の選択肢（クリックで順に切り替える）。先頭の青は、センサーグラフの従来の既定色の系統。
 * 隣どうしの色相を大きく離し（青・桃・緑・黄緑・紫・青緑・茶・灰）、暗い背景でも明るい背景でも見分けられる中間の明るさにした。
 * 橙・赤は、しきい値の警告・超過の色と紛らわしいので入れない。
 */
export const GRAPH_COLORS = ["#2f80ed", "#d6409f", "#2fa84f", "#8a9a00", "#8b5cf6", "#0fb5a8", "#b5651d", "#8b95a5"];

/** 旧パレットで保存された色 → 新しい色（保存済みのウィジェットも、データを書き換えずに新しい色で見せる） */
const LEGACY_TO_NEW: Record<string, string> = {
  "#2563eb": "#2f80ed",
  "#ea580c": "#d6409f",
  "#16a34a": "#2fa84f",
  "#9333ea": "#8b5cf6",
  "#0d9488": "#0fb5a8",
  "#db2777": "#b5651d",
  "#dc2626": "#8a9a00",
  "#6b7280": "#8b95a5",
};

/** 保存された色を、今のパレットの色に直す（旧パレットの色は対応する新しい色に。それ以外はそのまま） */
export function currentGraphColor(color: string): string {
  return LEGACY_TO_NEW[color.toLowerCase()] ?? color;
}

/** グラフに載せるセンサーの ID（表示順） */
export function graphSensorIds(widget: Pick<Widget, "type" | "sensorId" | "config">): string[] {
  const listed = widget.config.sensorIds ?? [];
  if (widget.type === "MultiSensorComparison") return listed;
  if (listed.length > 0) return listed;
  return widget.sensorId ? [widget.sensorId] : [];
}

/** i 番目の線の色。選んだ色 → 従来の単色（color）→ 既定の並び、の順 */
export function graphColor(widget: Pick<Widget, "type" | "config">, index: number): string {
  const chosen = widget.config.colors?.[index];
  if (chosen) return currentGraphColor(chosen);
  if (widget.type === "MultiSensorComparison") return GRAPH_COLORS[index % GRAPH_COLORS.length];
  if (index === 0 && widget.config.color) return currentGraphColor(widget.config.color);
  return GRAPH_COLORS[index % GRAPH_COLORS.length];
}

/** 次の色（クリックで切り替える） */
export function nextGraphColor(current: string): string {
  const i = GRAPH_COLORS.indexOf(currentGraphColor(current));
  return GRAPH_COLORS[(i + 1) % GRAPH_COLORS.length];
}

/**
 * センサーの並びを変えたときの設定の変更分（センサーの ID・色・先頭センサー）。
 * 色は「いま見えている色」を全員分書き出す（並びが変わっても、残ったセンサーの色が入れ替わらないように）。
 */
export function graphSensorPatch(
  widget: Pick<Widget, "type" | "config">,
  nextIds: string[],
  keepColorsOf: number[],
): { sensorId: string | null; config: WidgetConfig } {
  const colors = nextIds.map((_, i) => {
    const from = keepColorsOf[i];
    return from === undefined ? GRAPH_COLORS[i % GRAPH_COLORS.length] : graphColor(widget, from);
  });
  return {
    sensorId: widget.type === "MultiSensorComparison" ? null : (nextIds[0] ?? null),
    config: { ...widget.config, sensorIds: nextIds, colors },
  };
}

/**
 * センサーを 1 つ前（delta=-1）または後ろ（delta=+1）へ動かしたときの設定の変更分。
 * 色はセンサーに付いて動く。動かせない（端・範囲外）ときは null。
 */
export function graphSensorMovePatch(
  widget: Pick<Widget, "type" | "config" | "sensorId">,
  index: number,
  delta: -1 | 1,
): { sensorId: string | null; config: WidgetConfig } | null {
  const ids = graphSensorIds(widget);
  const target = index + delta;
  if (index < 0 || index >= ids.length || target < 0 || target >= ids.length) return null;
  const order = ids.map((_, i) => i);
  [order[index], order[target]] = [order[target], order[index]];
  return graphSensorPatch(
    widget,
    order.map((i) => ids[i]),
    order,
  );
}

/** このウィジェットが使う表示範囲。ウィジェット固有の期間があればそれ、無ければダッシュボード全体 */
export function effectiveRange(widget: Pick<Widget, "config">, dashboardRange: TimeRange): TimeRange {
  const hours = widget.config.rangeHours;
  if (hours !== undefined && hours > 0) return { mode: "relative", durationMs: hours * 60 * 60 * 1000 };
  return dashboardRange;
}

export function effectiveBounds(widget: Pick<Widget, "config">, dashboardRange: TimeRange, now: number): ResolvedRange {
  return resolveRange(effectiveRange(widget, dashboardRange), now);
}

/** グラフに重ねるしきい値の線 */
export interface ThresholdLine {
  value: number;
  severity: "warning" | "critical";
  label: string;
}

/** センサーの軽故障・重故障のしきい値（設定されているものだけ）。上限・下限の両方を返す */
export function thresholdLines(
  sensor: Pick<Sensor, "thresholdMaxWarning" | "thresholdMaxCritical" | "thresholdMinWarning" | "thresholdMinCritical">,
): ThresholdLine[] {
  const candidates: Array<[number | null, ThresholdLine["severity"], string]> = [
    [sensor.thresholdMaxWarning, "warning", "軽故障 上限"],
    [sensor.thresholdMaxCritical, "critical", "重故障 上限"],
    [sensor.thresholdMinWarning, "warning", "軽故障 下限"],
    [sensor.thresholdMinCritical, "critical", "重故障 下限"],
  ];
  return candidates.flatMap(([value, severity, label]) => (value === null ? [] : [{ value, severity, label }]));
}

type AxisBound = number | "auto" | ((dataValue: number) => number);

/** 自動の縦軸の区間の数。4〜6 区間に収める（4 未満なら 4 区間に広げる） */
const AUTO_AXIS_MIN_INTERVALS = 4;
const AUTO_AXIS_MAX_INTERVALS = 6;

/** 値に幅があるとき: 最小〜最大の外に、幅の 1 割の余白をとる（0 以上のデータは 0 より下へ、0 以下のデータは 0 より上へ伸ばさない） */
function marginAxisTargets(min: number, max: number): { lowTarget: number; highTarget: number } | undefined {
  const margin = (max - min) * 0.1;
  if (!Number.isFinite(margin)) return undefined;
  return {
    lowTarget: min >= 0 && max > 0 ? Math.max(0, min - margin) : min - margin,
    highTarget: max <= 0 && min < 0 ? Math.min(0, max + margin) : max + margin,
  };
}

/**
 * 値が全部同じとき: 値の前後に「値の 1%、ただし 1 以上」ずつ広げる（例: 1 → 0〜2、1028.4 → 約 1018〜1039）。
 * 以前は値の 1% だけ広げていたため、回数のような小さい整数で 0.998〜1.002 の細かすぎる目盛りになった（2026-12-22）。
 * 0 以上の値は 0 より下へ広げない。
 * 1 未満の小数（0.05 V など）は、1 広げると 0〜1.2 になって線が底に貼りつくため、値に比例して広げる（QA 指摘 2026-12-22）。
 * 0 と整数は、回数なので 1 広げる。
 */
function flatAxisTargets(value: number): { lowTarget: number; highTarget: number } {
  const smallFraction = Math.abs(value) < 1 && !Number.isInteger(value);
  const halfWidth = smallFraction ? Math.abs(value) * 0.5 : Math.max(Math.abs(value) * 0.01, 1);
  return { lowTarget: value >= 0 ? Math.max(0, value - halfWidth) : value - halfWidth, highTarget: value + halfWidth };
}

/**
 * 自動の縦軸の範囲。データ（としきい値）の最小〜最大の外に、幅の 1 割の余白をとり、目盛りが切りのよい数になるように決める。
 * 余白がないと、最小の値がちょうど縦軸の下端になり、棒グラフの棒の高さが 0 に、折れ線が横軸の線に重なって、消えたように見える
 * （値の幅が狭い気圧 1028.3〜1028.5 hPa で起きた。2026-11-07）。
 * 0 以上のデータ（湿度・個数など）は、余白で負の側へ伸ばさない（0 で止める）。0 以下のデータも同じく、正の側へ伸ばさない。
 * 値が無い・極端な値で決められないときは undefined（recharts の自動に任せる）。
 */
export function autoAxisRange(values: number[]): { low: number; high: number } | undefined {
  const finite = values.filter(Number.isFinite);
  if (finite.length === 0) return undefined;
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const targets = min === max ? flatAxisTargets(min) : marginAxisTargets(min, max);
  if (!targets) return undefined;
  const { lowTarget, highTarget } = targets;
  const span = highTarget - lowTarget;
  // 目盛りの間隔を 1・2・2.5・5 × 10 の累乗から、細かい順に試し、範囲が 6 区間以内に収まる最初のものにする
  let power = 10 ** Math.floor(Math.log10(span / AUTO_AXIS_MAX_INTERVALS));
  for (let tries = 0; tries < 20; tries++, power *= 10) {
    for (const factor of [1, 2, 2.5, 5]) {
      const step = power * factor;
      let start = Math.floor(lowTarget / step);
      const end = Math.ceil(highTarget / step);
      if (end - start > AUTO_AXIS_MAX_INTERVALS) continue;
      // 4 区間に満たなければ、上下に広げる。ただし 0 以上のデータは 0 より下へ、0 以下のデータは 0 より上へは広げない
      const intervals = Math.max(end - start, AUTO_AXIS_MIN_INTERVALS);
      start -= Math.ceil((intervals - (end - start)) / 2);
      if (lowTarget >= 0 && start < 0) start = 0;
      if (highTarget <= 0 && start + intervals > 0) start = -intervals;
      // 小数の誤差は、間隔の桁で丸める（例: 1028.2000000001 → 1028.2）
      const digits = Math.min(20, Math.max(0, -Math.floor(Math.log10(step)) + 2));
      const round = (v: number) => Number(v.toFixed(digits));
      return { low: round(start * step), high: round((start + intervals) * step) };
    }
  }
  return undefined;
}

/**
 * 縦軸の目盛り（等間隔の切りのよい数）。範囲の両端が数のときだけ返す（"auto" などのときは undefined で、recharts に任せる）。
 * recharts に任せると、範囲の上端の半端な値が混ざって、間隔がそろわない（例: -40 / -45 / -60 / -75 / -90。2026-12-22）。
 * 間隔は 1・2・2.5・5 × 10 の累乗から、6 区間以内になる最も細かいもの。手動の範囲（0〜37 など）では、範囲内の倍数だけ並べる。
 * 例: axisTicks([-90, -40]) → [-90, -80, -70, -60, -50, -40]
 */
export function axisTicks(domain: readonly [AxisBound, AxisBound]): number[] | undefined {
  const [low, high] = domain;
  if (typeof low !== "number" || typeof high !== "number" || !(high > low)) return undefined;
  const span = high - low;
  if (!Number.isFinite(span)) return undefined;
  let power = 10 ** Math.floor(Math.log10(span / AUTO_AXIS_MAX_INTERVALS));
  for (let tries = 0; tries < 20; tries++, power *= 10) {
    for (const factor of [1, 2, 2.5, 5]) {
      const step = power * factor;
      const first = Math.ceil(low / step - 1e-9);
      const last = Math.floor(high / step + 1e-9);
      if (last - first > AUTO_AXIS_MAX_INTERVALS) continue;
      const digits = Math.min(20, Math.max(0, -Math.floor(Math.log10(step)) + 2));
      return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toFixed(digits)));
    }
  }
  return undefined;
}

/**
 * 縦軸の範囲。手動で決めた値を優先する。自動のときは、データとしきい値の線が、余白をとって見えるようにする
 * （しきい値の線が範囲の外にあると描かれず、データの最小が下端にあると消えたように見えるため。autoAxisRange）。
 * dataValues を渡さない（積み上げなど、実際の値と軸の値が違う）ときは、しきい値が入るように広げるだけにする。
 */
export function graphYDomain(config: WidgetConfig, thresholdValues: number[], dataValues?: number[]): [AxisBound, AxisBound] {
  const range = dataValues && dataValues.length > 0 ? autoAxisRange([...dataValues, ...thresholdValues]) : undefined;
  if (range) return [config.yAxisMin ?? range.low, config.yAxisMax ?? range.high];
  const low = Math.min(...thresholdValues);
  const high = Math.max(...thresholdValues);
  const hasThresholds = thresholdValues.length > 0;
  // 表示する範囲にデータが 1 つも無い（データの先頭より前へ送った）ときは、モックと同じ 0〜1 の目盛りを残す
  // （しきい値がある軸は、しきい値が入る範囲にする。目盛りが出るよう、数で返す）
  if (dataValues && dataValues.length === 0) {
    const range = hasThresholds ? autoAxisRange(thresholdValues) : { low: 0, high: 1 };
    if (range) return [config.yAxisMin ?? range.low, config.yAxisMax ?? range.high];
  }
  return [
    config.yAxisMin ?? (hasThresholds ? (dataMin: number) => Math.min(dataMin, low) : "auto"),
    config.yAxisMax ?? (hasThresholds ? (dataMax: number) => Math.max(dataMax, high) : "auto"),
  ];
}

/** 線の形の選択肢。値は widget.config.lineShape に保存し、描くときに recharts の曲線の種類へ変える */
export type LineShape = NonNullable<WidgetConfig["lineShape"]>;
export type ThresholdMode = NonNullable<WidgetConfig["thresholdMode"]>;
export type LegendPosition = NonNullable<WidgetConfig["legendPosition"]>;

const CURVE_TYPE: Record<LineShape, "monotone" | "linear" | "stepAfter"> = {
  smooth: "monotone",
  linear: "linear",
  step: "stepAfter",
};
const LINE_SHAPES = Object.keys(CURVE_TYPE) as LineShape[];
const THRESHOLD_MODES: ThresholdMode[] = ["off", "line", "area", "both"];
const LEGEND_POSITIONS: LegendPosition[] = ["bottom", "right", "off"];

/** 見た目の項目が未指定のときの値（従来の見た目と同じ） */
export const DEFAULT_LINE_WIDTH = 2;
export const DEFAULT_FILL_OPACITY = 0.2;
export const MAX_LINE_WIDTH = 6;

/** 範囲外・数値でない値は、既定値にする（保存された設定が壊れていても、グラフを描けるように） */
function finiteWithin(value: number | undefined, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export interface GraphStyle {
  /** recharts の Line・Area の type */
  curveType: (typeof CURVE_TYPE)[LineShape];
  lineWidth: number;
  fillOpacity: number;
  showPoints: boolean;
  showGrid: boolean;
  showTooltip: boolean;
  legendPosition: LegendPosition;
}

/**
 * 線の形を選んでいないときの形。線グラフも面グラフも直線（点と点をまっすぐ結ぶ）。
 * 線グラフは以前「なめらか」だったが、1 分ごとの値をなめらかにつなぐと、実際には無い山・谷を描くため、直線に変えた（2026-12-22 承認）。
 * 「なめらか」を選んで保存したグラフは、そのまま。
 */
export const DEFAULT_LINE_SHAPE: LineShape = "linear";

/** グラフの見た目を、設定から読む。未指定・不正な値は従来の見た目にする */
export function graphStyle(config: WidgetConfig): GraphStyle {
  const lineShape = LINE_SHAPES.includes(config.lineShape as LineShape) ? (config.lineShape as LineShape) : DEFAULT_LINE_SHAPE;
  return {
    curveType: CURVE_TYPE[lineShape],
    lineWidth: finiteWithin(config.lineWidth, 0.5, MAX_LINE_WIDTH, DEFAULT_LINE_WIDTH),
    fillOpacity: finiteWithin(config.fillOpacity, 0, 1, DEFAULT_FILL_OPACITY),
    showPoints: config.showPoints === true,
    showGrid: config.showGrid !== false,
    showTooltip: config.showTooltip !== false,
    legendPosition: LEGEND_POSITIONS.includes(config.legendPosition as LegendPosition)
      ? (config.legendPosition as LegendPosition)
      : "bottom",
  };
}

/** しきい値の表示。thresholdMode があればそれ、無ければ従来の showThresholds（true は「線」） */
export function thresholdMode(config: WidgetConfig): ThresholdMode {
  if (THRESHOLD_MODES.includes(config.thresholdMode as ThresholdMode)) return config.thresholdMode as ThresholdMode;
  return config.showThresholds ? "line" : "off";
}

/** 色の帯（しきい値を超えた範囲）。端のない側は null（描くとき、bandEnds で求めたグラフの端にする） */
export interface ThresholdBand {
  from: number | null;
  to: number | null;
  severity: ThresholdLine["severity"];
}

/**
 * センサーの軽故障・重故障の範囲を、色の帯にする。
 * 上側は 軽故障上限〜重故障上限（軽故障）と 重故障上限〜（重故障）、下側は同じく下へ向かって。
 * 片方だけ設定されているときは、その種類の帯だけを作る。
 */
export function thresholdBands(
  sensor: Pick<Sensor, "thresholdMaxWarning" | "thresholdMaxCritical" | "thresholdMinWarning" | "thresholdMinCritical">,
): ThresholdBand[] {
  const bands: ThresholdBand[] = [];
  const { thresholdMaxWarning: maxWarn, thresholdMaxCritical: maxCrit, thresholdMinWarning: minWarn, thresholdMinCritical: minCrit } = sensor;
  if (maxWarn !== null) bands.push({ from: maxWarn, to: maxCrit, severity: "warning" });
  if (maxCrit !== null) bands.push({ from: maxCrit, to: null, severity: "critical" });
  if (minWarn !== null) bands.push({ from: minCrit, to: minWarn, severity: "warning" });
  if (minCrit !== null) bands.push({ from: null, to: minCrit, severity: "critical" });
  return bands;
}

/** しきい値をグラフに重ねるための材料（縦軸の範囲に入れる値・線・帯） */
export interface ThresholdOverlay {
  /** 縦軸の範囲を広げる値。表示がオンなら、帯だけで線を出さないときも、しきい値が見えるように含める */
  axisValues: number[];
  lines: ThresholdLine[];
  bands: ThresholdBand[];
}

/** 表示の設定（thresholdMode）とセンサーから、重ねるものを決める。センサーが無い（複数など）ときは何も重ねない */
export function thresholdOverlay(config: WidgetConfig, sensor: Parameters<typeof thresholdLines>[0] | undefined): ThresholdOverlay {
  const mode = thresholdMode(config);
  if (mode === "off" || !sensor) return { axisValues: [], lines: [], bands: [] };
  const all = thresholdLines(sensor);
  return {
    axisValues: all.map((l) => l.value),
    lines: mode === "line" || mode === "both" ? all : [],
    bands: mode === "area" || mode === "both" ? thresholdBands(sensor) : [],
  };
}

export type Aggregation = NonNullable<WidgetConfig["aggregation"]>;
export type AxisMode = NonNullable<WidgetConfig["axisMode"]>;
export type StackMode = NonNullable<WidgetConfig["stack"]>;

const AGGREGATIONS: Aggregation[] = ["avg", "max", "min"];
const STACK_MODES: StackMode[] = ["none", "normal", "percent"];
/** 自動で取り直す間隔の選択肢（秒）。既定は従来の 30 秒 */
export const REFRESH_SECONDS_OPTIONS = [10, 30, 60, 300] as const;
export const DEFAULT_REFRESH_SECONDS = 30;

export interface GraphDataOptions {
  aggregation: Aggregation;
  refreshMs: number;
  axisMode: AxisMode;
  /** 積み上げ。実際に効くのは、センサー2つ以上の面・棒で、縦軸が実際の値のときだけ（そうでなければ "none"） */
  stack: StackMode;
  /** 積み上げを選べる状態か（設定の画面が、積み上げの欄を出すかの判断に使う） */
  stackable: boolean;
}

/** データの出し方（区間の値・更新間隔・縦軸のモード・積み上げ）を、設定から読む。未指定・不正な値は従来どおりにする */
export function graphDataOptions(config: WidgetConfig, sensorCount: number): GraphDataOptions {
  const seconds = (REFRESH_SECONDS_OPTIONS as readonly number[]).includes(config.refreshSeconds ?? NaN)
    ? (config.refreshSeconds as number)
    : DEFAULT_REFRESH_SECONDS;
  const multiple = sensorCount > 1;
  const axisMode: AxisMode = multiple && config.axisMode === "normalized" ? "normalized" : "shared";
  const stackable = multiple && axisMode === "shared" && (config.graphType === "area" || config.graphType === "bar");
  const stack = STACK_MODES.includes(config.stack as StackMode) ? (config.stack as StackMode) : "none";
  return {
    aggregation: AGGREGATIONS.includes(config.aggregation as Aggregation) ? (config.aggregation as Aggregation) : "avg",
    refreshMs: seconds * 1000,
    axisMode,
    stack: stackable ? stack : "none",
    stackable,
  };
}

export type AxisSide = "left" | "right";

/** 縦軸の左右の割り当て。sides = センサーID → 左か右、leftUnit・rightUnit = その軸に載る単位（混ざるときは空）、dual = 右の軸を使うか */
export interface GraphAxisSides {
  sides: Record<string, AxisSide>;
  leftUnit: string;
  rightUnit: string;
  dual: boolean;
}

/**
 * センサーを、縦軸の左右に割り当てる。
 * 既定: 同じ単位のセンサーは同じ軸にまとめる。最初の単位を左、2 番目の単位を右にする。3 種類目以降の単位は左。
 * 設定（config.axisSides）で個別に選んだ左右は、既定より優先する（不正な値は無視する）。
 */
export function graphAxisSides(
  config: WidgetConfig,
  sensorIds: string[],
  unitOf: (sensorId: string) => string | undefined,
): GraphAxisSides {
  const units = [...new Set(sensorIds.map((id) => unitOf(id) ?? ""))];
  const defaultSide = (id: string): AxisSide => (units.indexOf(unitOf(id) ?? "") === 1 ? "right" : "left");
  const sides: Record<string, AxisSide> = {};
  for (const id of sensorIds) {
    const chosen = config.axisSides?.[id];
    sides[id] = chosen === "left" || chosen === "right" ? chosen : defaultSide(id);
  }
  const unitsOn = (side: AxisSide) =>
    [...new Set(sensorIds.filter((id) => sides[id] === side).map((id) => unitOf(id) ?? ""))].filter((u) => u !== "");
  // 単位の文字は、設定で入力したものを優先する（空欄は自動に戻る）
  // 単位が混ざるとき（例: dBm と %）は、軸の名前に単位を付けない（空にする）。1 種類のときだけ、その単位
  const unitOn = (side: AxisSide) => {
    const units = unitsOn(side);
    return units.length === 1 ? units[0] : "";
  };
  const custom = (value: string | undefined) => (value?.trim() ? value.trim() : undefined);
  return {
    sides,
    leftUnit: custom(config.axisUnits?.left) ?? unitOn("left"),
    rightUnit: custom(config.axisUnits?.right) ?? unitOn("right"),
    dual: sensorIds.some((id) => sides[id] === "right"),
  };
}

/** 縦軸の決め方。values = 実際の値（手動の範囲・しきい値込みの自動）、percent = 0〜100% にそろえた、percentStack = 100% 積み上げ（recharts が 0〜1 に換算する） */
export interface GraphYAxisPlan {
  domain: [AxisBound, AxisBound];
  scale: "values" | "percent" | "percentStack";
}

export function graphYAxisPlan(
  config: WidgetConfig,
  options: GraphDataOptions,
  thresholdValues: number[],
  dataValues?: number[],
): GraphYAxisPlan {
  if (options.axisMode === "normalized") return { domain: [0, 100], scale: "percent" };
  if (options.stack === "percent") return { domain: [0, 1], scale: "percentStack" };
  // 積み上げは、軸の値が合計になるので、個々の値から範囲を決めない（recharts の自動に任せる）
  return { domain: graphYDomain(config, thresholdValues, options.stack === "none" ? dataValues : undefined), scale: "values" };
}

/**
 * 端のない色の帯を、どこまで塗るか（グラフの縦軸の下端・上端）。
 * recharts の ReferenceArea は、片側を省くと「反対の端まで」塗ってしまい、上へ向かう帯が下へ伸びる（実機で確認）。
 * そのため、端は値で渡す。縦軸の範囲は、手動の範囲があればそれ、無ければ データとしきい値の最小〜最大 になるので、同じ値を使い、少し外へ余らせる。
 */
export function bandEnds(config: WidgetConfig, dataValues: number[], thresholdValues: number[]): { low: number; high: number } {
  const all = [...dataValues, ...thresholdValues];
  if (all.length === 0) return { low: 0, high: 1 };
  // 自動の縦軸は autoAxisRange の範囲になる（graphYDomain）ので、その端から少し外へ余らせる
  const range = dataValues.length > 0 ? autoAxisRange(all) : undefined;
  const low = config.yAxisMin ?? range?.low ?? Math.min(...all);
  const high = config.yAxisMax ?? range?.high ?? Math.max(...all);
  const margin = (high - low) * 0.02 || 1;
  return { low: low - margin, high: high + margin };
}

/**
 * 計器グラフの行（センサー）ごとの縦軸の最小・最大（config.rowAxisRanges）の 1 つを書き換えた、新しい一覧を返す。
 * 空欄（null）にした側は消し、最小・最大の両方が空になった行は一覧から消す（その行は自動に戻る）。
 * 例: setRowAxisRange(undefined, "s1", "min", 1000) → { s1: { min: 1000 } }
 */
export function setRowAxisRange(
  ranges: WidgetConfig["rowAxisRanges"],
  sensorId: string,
  side: "min" | "max",
  value: number | null,
): NonNullable<WidgetConfig["rowAxisRanges"]> {
  const row = { ...ranges?.[sensorId] };
  if (value === null) delete row[side];
  else row[side] = value;
  const next = { ...ranges };
  if (row.min === undefined && row.max === undefined) delete next[sensorId];
  else next[sensorId] = row;
  return next;
}
