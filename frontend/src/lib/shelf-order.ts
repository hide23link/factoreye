/**
 * 下の棚に並べるセンサーの順。棚は先頭の一部しか出さないので、今ほしいものほど前に出す。
 * - 1 番目: 選んだ部品に向くもの（ラインモニターは「間隔」→「通過数」の順）
 * - 2 番目: 新しく登録したもの（登録してすぐ画面に置くことが多いため）
 *
 * 【誰が使うか】components/editor/tray/SensorChips.tsx。
 */
import type { Sensor, Widget } from "../types";
import { guessSensorKind } from "./sensor-kind";
import { isCycleSensor } from "./widget-sensors";

/** 選んだ部品への向き具合（大きいほど前）。部品を選んでいなければ、どれも同じ */
function fitness(sensor: Sensor, widget: Widget | undefined): number {
  if (!widget) return 0;
  const kind = guessSensorKind(sensor);
  if (widget.type === "LineMonitor" || widget.type === "LineMonitorDetail") return isCycleSensor(sensor) ? 2 : Number(kind === "count");
  const wanted = widget.type === "ProductionStatus" ? "state" : widget.type === "ProductionPlan" ? "count" : "measure";
  return Number(kind === wanted);
}

export function sortForShelf(sensors: ReadonlyArray<Sensor>, widget: Widget | undefined): Sensor[] {
  return [...sensors].sort((a, b) => fitness(b, widget) - fitness(a, widget) || (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
}
