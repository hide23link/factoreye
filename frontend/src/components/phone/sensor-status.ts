/**
 * センサーの今の状態を、色つきの言葉にする（■危険・▲注意・●正常・受信なし・休み中）。
 *
 * 【誰が使うか】スマホのセンサーを選ぶ・見る画面。
 */
import { formatLiveValue, type SensorLive } from "../../lib/sensor-list";
import { displayUnit } from "../../lib/units";
import type { Sensor } from "../../types";

export function statusOf(sensor: Sensor, live: SensorLive): { label: string; color: string } {
  if (!sensor.enabled) return { label: "休み中", color: "text-gray-500" };
  if (live.state !== "receiving") return { label: "受信なし", color: "text-gray-500" };
  if (live.level === "critical") return { label: "■危険", color: "text-red-600" };
  if (live.level === "warning") return { label: "▲注意", color: "text-amber-600" };
  return { label: "●正常", color: "text-green-600" };
}

export const valueText = (sensor: Sensor, live: SensorLive) => `${live.latest ? formatLiveValue(live.latest.value) : "---"}${sensor.unit.trim() === "0/1" ? "" : ` ${displayUnit(sensor.unit)}`}`;
