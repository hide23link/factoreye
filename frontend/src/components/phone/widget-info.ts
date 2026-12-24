/**
 * スマホの画面に出す、部品の呼び名と大きさ。
 *
 * 【誰が使うか】HomeScreen・WidgetTile と、部品の画面。
 */
import { graphSensorIds } from "../../lib/graph-config";
import { narrowStyleHeight } from "../../lib/narrow-layout";
import { isLinePart, widgetLabel } from "../../lib/widget-catalog";
import type { Line, Sensor, Widget, WidgetType } from "../../types";

/** 画面の半分の幅で足りる部品（ほかは横いっぱい） */
const HALF: ReadonlySet<WidgetType> = new Set(["StatValue", "TapeGauge", "Gauge", "ProductionStatus"]);

export const isHalfWidth = (type: WidgetType) => HALF.has(type);

export function tileHeight(widget: Widget): number | "auto" {
  if (HALF.has(widget.type)) return 200;
  // グラフは、線が増えると凡例が増えるので、その分だけ高くする（線を描く場所を残す）
  if (widget.type === "SensorGraph" || widget.type === "MultiSensorComparison") {
    return 280 + 40 * Math.min(5, Math.max(0, sensorIdsOfWidget(widget).length - 1));
  }
  // 達成ストリップは、センサー 1 つが約 55px。ほかに説明・目盛り・凡例
  if (widget.type === "TargetStrip") return 140 + 56 * Math.max(1, sensorIdsOfWidget(widget).length);
  return narrowStyleHeight(widget);
}

/** この部品に出ているセンサーの ID（ラインモニターは、間隔と通過数の両方） */
export function sensorIdsOfWidget(widget: Widget): string[] {
  if (isLinePart(widget.type)) return [];
  if (widget.type === "LineMonitor" || widget.type === "LineMonitorDetail") {
    return [...(widget.config.sensorIds ?? []), ...(widget.config.countSensorIds ?? [])];
  }
  return graphSensorIds(widget);
}

/** 部品の呼び名: 付けた名前 → センサーやラインの名前 → 種類の名前 */
export function widgetName(widget: Widget, sensors: readonly Sensor[] | undefined, lines: readonly Line[] | undefined): string {
  const title = widget.config.title?.trim();
  if (title) return title;
  if (isLinePart(widget.type)) {
    const line = lines?.find((l) => l.id === widget.config.lineId);
    return line ? `${line.name} ${widgetLabel(widget.type)}` : widgetLabel(widget.type);
  }
  const names = sensorIdsOfWidget(widget).map((id) => sensors?.find((s) => s.id === id)?.name ?? "").filter(Boolean);
  if (names.length === 0) return widgetLabel(widget.type);
  return names.length > 1 ? `${names[0]} ほか${names.length - 1}` : names[0];
}
