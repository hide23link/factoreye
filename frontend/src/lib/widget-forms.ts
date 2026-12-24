/**
 * 部品を横に払うと変わる「形」。グラフは線・面・棒、今の値は数値・計器・ゲージ、時間ごとの達成は判定の方法。
 *
 * 【誰が使うか】WidgetCard（払う・左右の矢印キー・点の表示）と、下の棚の「形」の札。
 * 【流れ】widgetForms(widget) で今の形を調べ、change(次の番号) が返す変更を保存する。
 */
import type { Widget, WidgetConfig, WidgetType } from "../types";

/** 設定だけを変えるか、部品の種類を作り替えるか */
export type FormChange = { config: Partial<WidgetConfig> } | { type: WidgetType };

export interface WidgetForms {
  labels: string[];
  index: number;
  change: (index: number) => FormChange;
}

const GRAPH_SHAPES = [
  { value: "line", label: "線" },
  { value: "area", label: "面" },
  { value: "bar", label: "棒" },
] as const;

const VALUE_TYPES: ReadonlyArray<{ value: WidgetType; label: string }> = [
  { value: "StatValue", label: "数値" },
  { value: "TapeGauge", label: "計器" },
  { value: "Gauge", label: "ゲージ" },
];

const JUDGES = [
  { value: "interval", label: "受信の間隔で判定" },
  { value: "count", label: "件数で判定" },
] as const;

function formsFrom<Value>(
  options: ReadonlyArray<{ value: Value; label: string }>,
  current: Value,
  toChange: (value: Value) => FormChange,
): WidgetForms {
  return {
    labels: options.map((option) => option.label),
    index: Math.max(0, options.findIndex((option) => option.value === current)),
    change: (index) => toChange(options[index].value),
  };
}

export function widgetForms(widget: Widget): WidgetForms | null {
  switch (widget.type) {
    case "SensorGraph":
    case "MultiSensorComparison":
      return formsFrom(GRAPH_SHAPES, widget.config.graphType ?? "line", (graphType) => ({ config: { graphType } }));
    case "StatValue":
    case "TapeGauge":
    case "Gauge":
      return formsFrom(VALUE_TYPES, widget.type, (type) => ({ type }));
    case "TargetStrip":
      return formsFrom(JUDGES, widget.config.stripJudge ?? "count", (stripJudge) => ({ config: { stripJudge } }));
    default:
      return null;
  }
}

/** 隣の形の番号（端は反対側へ回る） */
export const nextFormIndex = (forms: WidgetForms, step: 1 | -1) => (forms.index + step + forms.labels.length) % forms.labels.length;
