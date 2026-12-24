/**
 * 部品が持つセンサーの「差し込み口」。外す・並べ替える・色や左右を変える、の保存内容を作る。
 *
 * 部品ごとの持ち方:
 * - グラフ・状態の帯・時間ごとの達成: 並びのある一覧（sensors）
 * - ラインモニター: 間隔（cycle）と通過数（count）の 2 つの一覧
 * - 数値・計器・ゲージ・稼働ステータス・生産管理: 1 つだけ（single）
 *
 * 【誰が使うか】選んだ部品に付いている札と、下の棚の数字の行。
 */
import type { WidgetPatch } from "../hooks/useWidgetActions";
import type { Widget, WidgetType } from "../types";
import { graphColor, graphSensorIds, graphSensorPatch } from "./graph-config";

export type SlotName = "sensors" | "cycle" | "count" | "single";

export interface Slot {
  name: SlotName;
  title: string;
  sensorIds: string[];
}

const SINGLE_TYPES: ReadonlySet<WidgetType> = new Set(["StatValue", "TapeGauge", "Gauge", "ProductionStatus", "ProductionPlan"]);
const LIST_TYPES: ReadonlySet<WidgetType> = new Set(["SensorGraph", "MultiSensorComparison", "StateTimeline", "TargetStrip"]);

export const isGraphType = (type: WidgetType) => type === "SensorGraph" || type === "MultiSensorComparison";

export function sensorSlots(widget: Widget): Slot[] {
  if (SINGLE_TYPES.has(widget.type)) return [{ name: "single", title: "センサー", sensorIds: widget.sensorId ? [widget.sensorId] : [] }];
  if (LIST_TYPES.has(widget.type)) return [{ name: "sensors", title: "センサー", sensorIds: graphSensorIds(widget) }];
  if (widget.type === "LineMonitor" || widget.type === "LineMonitorDetail") {
    return [
      { name: "cycle", title: "間隔", sensorIds: widget.config.sensorIds ?? [] },
      { name: "count", title: "通過数", sensorIds: widget.config.countSensorIds ?? [] },
    ];
  }
  return [];
}

/** この部品に出ているセンサー全部（重複なし） */
export const widgetSensorList = (widget: Widget) => [...new Set(sensorSlots(widget).flatMap((slot) => slot.sensorIds))];

/** 並びを order（今の番号の並び）に作り直す。色と「停止とみなす値」はセンサーに付いて動く */
function reorder(widget: Widget, name: SlotName, order: number[]): WidgetPatch {
  if (name === "single") return { sensorId: null };
  if (name === "cycle" || name === "count") {
    const key = name === "cycle" ? "sensorIds" : "countSensorIds";
    const ids = widget.config[key] ?? [];
    return { config: { ...widget.config, [key]: order.map((i) => ids[i]) } };
  }
  const ids = graphSensorIds(widget);
  const nextIds = order.map((i) => ids[i]);
  const patch = graphSensorPatch(widget, nextIds, order);
  if (widget.type !== "StateTimeline") return patch;
  const stops = Object.fromEntries(Object.entries(widget.config.stateStopValues ?? {}).filter(([id]) => nextIds.includes(id)));
  return { ...patch, config: { ...patch.config, stateStopValues: stops } };
}

const orderOf = (widget: Widget, name: SlotName) => (sensorSlots(widget).find((slot) => slot.name === name)?.sensorIds ?? []).map((_, i) => i);

export function removeSensorPatch(widget: Widget, name: SlotName, index: number): WidgetPatch {
  return reorder(widget, name, orderOf(widget, name).filter((i) => i !== index));
}

/** from 番目を to 番目へ。動かせないときは null */
export function moveSensorPatch(widget: Widget, name: SlotName, from: number, to: number): WidgetPatch | null {
  const order = orderOf(widget, name);
  if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return null;
  order.splice(to, 0, ...order.splice(from, 1));
  return reorder(widget, name, order);
}

/** ラインモニターのセンサーを、「間隔」と「通過数」の間で移す。移す先が 2 つ埋まっていれば null */
export function switchSlotPatch(widget: Widget, sensorId: string): WidgetPatch | null {
  const cycle = widget.config.sensorIds ?? [];
  const count = widget.config.countSensorIds ?? [];
  const toCount = cycle.includes(sensorId);
  const [from, to] = toCount ? [cycle, count] : [count, cycle];
  if (!from.includes(sensorId) || (to.length >= 2 && !to.includes(sensorId))) return null;
  const rest = from.filter((id) => id !== sensorId);
  const next = to.includes(sensorId) ? to : [...to, sensorId];
  const [sensorIds, countSensorIds] = toCount ? [rest, next] : [next, rest];
  return { sensorId: sensorIds[0] ?? null, config: { ...widget.config, sensorIds, countSensorIds } };
}

export function recolorPatch(widget: Widget, index: number, color: string): WidgetPatch {
  const colors = graphSensorIds(widget).map((_, i) => graphColor(widget, i));
  colors[index] = color;
  return { config: { ...widget.config, colors } };
}

/** 線を隠す・戻す。全部は隠せない（null） */
export function toggleHiddenPatch(widget: Widget, sensorId: string): WidgetPatch | null {
  const hidden = widget.config.hiddenSensorIds ?? [];
  const next = hidden.includes(sensorId) ? hidden.filter((id) => id !== sensorId) : [...hidden, sensorId];
  if (graphSensorIds(widget).every((id) => next.includes(id))) return null;
  return { config: { ...widget.config, hiddenSensorIds: next.length > 0 ? next : undefined } };
}
