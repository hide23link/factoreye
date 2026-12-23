/**
 * グラフの設定ダイアログ（⚙。Ambient の「チャート設定」のような 1 つのダイアログ）の、下書きと保存する設定の変換。画面に描かない部分。
 *
 * - 今の設定（widget.config）から、ダイアログの下書き（SettingsDraft）を作る（makeDraft）
 * - 「設定を変更」を押したとき、下書きから、変わった項目だけの設定の差分（Partial<WidgetConfig>）を作る（buildSettingsPatch）。
 *   変えていない項目は差分に入れない（既定の値が、設定に書き込まれて固定されないように）
 * - 「グラフの種類」は、今の graphType（線・面・棒）・lineShape（なめらか・直線・階段）・stack（積み上げ）を 1 つにまとめた選択肢
 * - 各センサーの「表示」は hiddenSensorIds（非表示にしたセンサーの ID）。全部は隠せない（1 つは残す）
 *
 * 【誰が使うか】components/widgets/GraphSettingsDialog.tsx。
 */
import type { Sensor, Widget, WidgetConfig } from "../types";
import {
  DEFAULT_LINE_SHAPE,
  graphAxisSides,
  graphColor,
  graphDataOptions,
  graphSensorIds,
  graphStyle,
  thresholdMode,
  type Aggregation,
  type AxisMode,
  type LegendPosition,
  type ThresholdMode,
  REFRESH_SECONDS_OPTIONS,
} from "./graph-config";

/** グラフの種類（graphType・lineShape・stack を 1 つにまとめた選択肢） */
export type GraphKind = "line" | "smooth" | "step" | "area" | "bar" | "areaStack" | "areaPercent" | "barStack" | "barPercent";

export const GRAPH_KINDS: ReadonlyArray<{ value: GraphKind; label: string; stacked: boolean }> = [
  { value: "line", label: "折れ線", stacked: false },
  { value: "smooth", label: "なめらかな折れ線", stacked: false },
  { value: "step", label: "階段", stacked: false },
  { value: "area", label: "面", stacked: false },
  { value: "bar", label: "棒", stacked: false },
  { value: "areaStack", label: "面（積み上げ）", stacked: true },
  { value: "areaPercent", label: "面（100% 積み上げ）", stacked: true },
  { value: "barStack", label: "棒（積み上げ）", stacked: true },
  { value: "barPercent", label: "棒（100% 積み上げ）", stacked: true },
];

/** いまの設定が、どの「グラフの種類」か。例: { graphType: "area", stack: "normal" } → "areaStack" */
export function kindOf(config: WidgetConfig): GraphKind {
  const graphType = config.graphType ?? "line";
  const stack = config.stack === "normal" || config.stack === "percent" ? config.stack : "none";
  if (graphType === "bar") return stack === "normal" ? "barStack" : stack === "percent" ? "barPercent" : "bar";
  if (graphType === "area") return stack === "normal" ? "areaStack" : stack === "percent" ? "areaPercent" : "area";
  const shape = config.lineShape ?? DEFAULT_LINE_SHAPE;
  return shape === "smooth" ? "smooth" : shape === "step" ? "step" : "line";
}

/**
 * 「グラフの種類」を選んだときに保存する設定。積み上げの無い種類は stack を消す（積み上げ前の状態に戻す）。
 * 面・棒は、線の形（lineShape）を持たない（棒は使わない。面は直線）。
 */
export function kindPatch(kind: GraphKind): Partial<WidgetConfig> {
  switch (kind) {
    case "line":
      return { graphType: undefined, lineShape: "linear", stack: undefined };
    case "smooth":
      return { graphType: undefined, lineShape: "smooth", stack: undefined };
    case "step":
      return { graphType: undefined, lineShape: "step", stack: undefined };
    case "area":
      return { graphType: "area", lineShape: "linear", stack: undefined };
    case "bar":
      return { graphType: "bar", stack: undefined };
    case "areaStack":
      return { graphType: "area", lineShape: "linear", stack: "normal" };
    case "areaPercent":
      return { graphType: "area", lineShape: "linear", stack: "percent" };
    case "barStack":
      return { graphType: "bar", stack: "normal" };
    case "barPercent":
      return { graphType: "bar", stack: "percent" };
  }
}

/** 非表示にしたセンサーを除いた、表示するセンサーの ID（表示順）。全部が非表示なら、先頭の 1 つを残す */
export function visibleSensorIds(widget: Pick<Widget, "type" | "sensorId" | "config">): string[] {
  const ids = graphSensorIds(widget);
  const hidden = new Set(widget.config.hiddenSensorIds ?? []);
  const visible = ids.filter((id) => !hidden.has(id));
  return visible.length > 0 ? visible : ids.slice(0, 1);
}

/** ダイアログの、センサー（データ）1 行ぶんの下書き */
export interface SeriesDraft {
  id: string;
  /** 凡例などに出す名前（利用者が付けた名前。空欄ならセンサーの名前） */
  name: string;
  visible: boolean;
  side: "left" | "right";
  color: string;
}

/** ダイアログの下書き。数は、入力欄に合わせて文字（空欄は自動）にしてある */
export interface SettingsDraft {
  title: string;
  kind: GraphKind;
  /** そのグラフの既定の期間（時間）。0 は全体に合わせる */
  rangeHours: number;
  /** 時間を他のグラフと同期しない */
  independentTime: boolean;
  aggregation: Aggregation;
  sumMinutes: number;
  refreshSeconds: number;
  series: SeriesDraft[];
  yMin: string;
  yMax: string;
  yRightMin: string;
  yRightMax: string;
  axisMode: AxisMode;
  axisUnitLeft: string;
  axisUnitRight: string;
  /** 縦軸の名前（空欄は自動） */
  axisNameLeft: string;
  axisNameRight: string;
  lineWidth: number;
  /** 面の塗りの濃さ（%） */
  fillPercent: number;
  showPoints: boolean;
  showGrid: boolean;
  /** 縦軸を上下逆にする */
  yReverse: boolean;
  showTooltip: boolean;
  legendPosition: LegendPosition;
  showLegendTable: boolean;
  thresholdMode: ThresholdMode;
}

const text = (value: number | undefined) => (value === undefined ? "" : String(value));

/**
 * 今の設定から、ダイアログの下書きを作る。
 * sensors = センサー一覧（名前・単位を引く）。センサーが見つからないときは、IDを名前にする。
 */
export function makeDraft(widget: Widget, sensors: ReadonlyArray<Pick<Sensor, "id" | "name" | "unit">>): SettingsDraft {
  const config = widget.config;
  const ids = graphSensorIds(widget);
  const sensorOf = (id: string) => sensors.find((s) => s.id === id);
  const options = graphDataOptions(config, ids.length);
  const style = graphStyle(config);
  const axis = graphAxisSides(config, ids, (id) => sensorOf(id)?.unit);
  const hidden = new Set(config.hiddenSensorIds ?? []);
  return {
    title: config.title ?? "",
    kind: kindOf(config),
    rangeHours: config.rangeHours !== undefined && config.rangeHours > 0 ? config.rangeHours : 0,
    independentTime: config.independentTime === true,
    aggregation: options.aggregation,
    sumMinutes: options.sumMinutes,
    refreshSeconds: options.refreshMs / 1000,
    series: ids.map((id, i) => ({
      id,
      name: config.seriesNames?.[id] ?? "",
      visible: !hidden.has(id) || ids.every((other) => hidden.has(other)),
      side: axis.sides[id],
      color: graphColor(widget, i),
    })),
    yMin: text(config.yAxisMin),
    yMax: text(config.yAxisMax),
    yRightMin: text(config.yAxisRightMin),
    yRightMax: text(config.yAxisRightMax),
    axisMode: options.axisMode,
    axisUnitLeft: config.axisUnits?.left ?? "",
    axisUnitRight: config.axisUnits?.right ?? "",
    axisNameLeft: config.axisNames?.left ?? "",
    axisNameRight: config.axisNames?.right ?? "",
    lineWidth: style.lineWidth,
    fillPercent: Math.round(style.fillOpacity * 100),
    showPoints: style.showPoints,
    showGrid: style.showGrid,
    yReverse: config.yReverse === true,
    showTooltip: style.showTooltip,
    legendPosition: style.legendPosition,
    showLegendTable: config.showLegendTable !== false,
    thresholdMode: thresholdMode(config),
  };
}

/** 入力欄の文字を数にする。空欄は undefined（自動）、数でない文字は null（無効） */
export function parseAxisValue(value: string): number | undefined | null {
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : null;
}

/** 縦軸の最小・最大が、どちらも数で、最小が最大以上のとき true（範囲として成り立たない） */
export function isEmptyRange(min: string, max: string): boolean {
  const low = parseAxisValue(min);
  const high = parseAxisValue(max);
  return typeof low === "number" && typeof high === "number" && low >= high;
}

/** 下書きの内容に、保存できない入力（数でない縦軸の値・最小が最大以上）があるか。あれば、その理由の文（無ければ null） */
export function draftProblem(draft: SettingsDraft): string | null {
  for (const [label, value] of [
    ["左の縦軸の最小", draft.yMin],
    ["左の縦軸の最大", draft.yMax],
    ["右の縦軸の最小", draft.yRightMin],
    ["右の縦軸の最大", draft.yRightMax],
  ] as const) {
    if (parseAxisValue(value) === null) return `${label}は、数を入れてください（空欄なら自動です）`;
  }
  if (isEmptyRange(draft.yMin, draft.yMax)) return "左の縦軸は、最小を最大より小さくしてください";
  if (isEmptyRange(draft.yRightMin, draft.yRightMax)) return "右の縦軸は、最小を最大より小さくしてください";
  return null;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * 下書き（draft）のうち、元の下書き（base。makeDraft の結果）から変わった項目だけを、保存する設定の差分にする。
 * undefined の項目は、設定から消す（未指定に戻す）。差分が空なら、保存しない。
 * names = センサーの名前（凡例の名前が、センサーの名前と同じなら、名前を設定に書かない）。
 */
export function buildSettingsPatch(
  base: SettingsDraft,
  draft: SettingsDraft,
  sensorNames: Record<string, string>,
): Partial<WidgetConfig> {
  const patch: Partial<WidgetConfig> = {};
  if (draft.title !== base.title) patch.title = draft.title.trim() || undefined;
  if (draft.kind !== base.kind) Object.assign(patch, kindPatch(draft.kind));
  if (draft.rangeHours !== base.rangeHours) patch.rangeHours = draft.rangeHours > 0 ? draft.rangeHours : undefined;
  if (draft.independentTime !== base.independentTime) patch.independentTime = draft.independentTime || undefined;
  if (draft.aggregation !== base.aggregation) patch.aggregation = draft.aggregation;
  if (draft.sumMinutes !== base.sumMinutes) patch.sumMinutes = draft.sumMinutes;
  if (draft.refreshSeconds !== base.refreshSeconds && (REFRESH_SECONDS_OPTIONS as readonly number[]).includes(draft.refreshSeconds)) {
    patch.refreshSeconds = draft.refreshSeconds;
  }

  // データ（センサーごとの 表示・名前・縦軸・色）
  const ids = draft.series.map((s) => s.id);
  if (!sameJson(draft.series.map((s) => s.visible), base.series.map((s) => s.visible))) {
    const hidden = draft.series.filter((s) => !s.visible).map((s) => s.id);
    patch.hiddenSensorIds = hidden.length > 0 && hidden.length < ids.length ? hidden : undefined;
  }
  if (!sameJson(draft.series.map((s) => s.side), base.series.map((s) => s.side))) {
    patch.axisSides = Object.fromEntries(draft.series.map((s) => [s.id, s.side]));
  }
  if (!sameJson(draft.series.map((s) => s.color), base.series.map((s) => s.color))) {
    patch.colors = draft.series.map((s) => s.color);
  }
  if (!sameJson(draft.series.map((s) => s.name), base.series.map((s) => s.name))) {
    const names: Record<string, string> = {};
    for (const s of draft.series) {
      const name = s.name.trim();
      if (name && name !== sensorNames[s.id]) names[s.id] = name;
    }
    patch.seriesNames = Object.keys(names).length > 0 ? names : undefined;
  }

  // 縦軸（空欄は自動）
  for (const [key, field] of [
    ["yAxisMin", "yMin"],
    ["yAxisMax", "yMax"],
    ["yAxisRightMin", "yRightMin"],
    ["yAxisRightMax", "yRightMax"],
  ] as const) {
    if (draft[field] === base[field]) continue;
    const value = parseAxisValue(draft[field]);
    if (value !== null) patch[key] = value;
  }
  if (draft.axisMode !== base.axisMode) patch.axisMode = draft.axisMode;
  if (draft.axisUnitLeft !== base.axisUnitLeft || draft.axisUnitRight !== base.axisUnitRight) {
    const left = draft.axisUnitLeft.trim() || undefined;
    const right = draft.axisUnitRight.trim() || undefined;
    patch.axisUnits = left || right ? { left, right } : undefined;
  }
  if (draft.axisNameLeft !== base.axisNameLeft || draft.axisNameRight !== base.axisNameRight) {
    const left = draft.axisNameLeft.trim() || undefined;
    const right = draft.axisNameRight.trim() || undefined;
    patch.axisNames = left || right ? { left, right } : undefined;
  }

  // 見た目
  if (draft.lineWidth !== base.lineWidth) patch.lineWidth = draft.lineWidth;
  if (draft.fillPercent !== base.fillPercent) patch.fillOpacity = draft.fillPercent / 100;
  if (draft.showPoints !== base.showPoints) patch.showPoints = draft.showPoints;
  if (draft.showGrid !== base.showGrid) patch.showGrid = draft.showGrid;
  if (draft.yReverse !== base.yReverse) patch.yReverse = draft.yReverse || undefined;
  if (draft.showTooltip !== base.showTooltip) patch.showTooltip = draft.showTooltip;
  if (draft.legendPosition !== base.legendPosition) patch.legendPosition = draft.legendPosition;
  if (draft.showLegendTable !== base.showLegendTable) patch.showLegendTable = draft.showLegendTable;
  if (draft.thresholdMode !== base.thresholdMode) {
    // 古い設定の showThresholds は、thresholdMode に置き換わるので消す
    patch.thresholdMode = draft.thresholdMode;
    patch.showThresholds = undefined;
  }
  return patch;
}
