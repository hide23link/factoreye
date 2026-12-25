/**
 * センサーをウィジェットに割り当てたときの、ウィジェットの変更内容を決める。
 * ドラッグ＆ドロップ、「＋」ボタン、設定パネルの「センサーを追加」（SensorPicker）が同じ規則を使う。
 *
 * - グラフ: 追加（すでにあれば何もしない）。「入れ替え」を選んだときは、そのセンサーだけにする
 * - 数値・稼働ステータス・生産管理: センサーを入れ替える
 * - アラーム一覧: センサーを持たないので、割り当てできない
 * 生産管理に生産数らしくないセンサーを入れたときは、設定はするが、注意を返す（種類は名前からの推測のため）。
 *
 * 【誰が使うか】useWidgetActions。
 */
import type { Sensor, Widget, WidgetConfig } from "../types";
import { graphSensorIds, graphSensorPatch } from "./graph-config";
import { isLinePart } from "./widget-catalog";
import { guessSensorKind } from "./sensor-kind";

export type AssignMode = "add" | "replace";

export type Assignment =
  | { ok: true; sensorId: string | null; config: WidgetConfig; message: string }
  | { ok: false; message: string };

export function assignSensor(widget: Widget, sensor: Sensor, mode: AssignMode): Assignment {
  switch (widget.type) {
    case "StateTimeline": {
      // 行を足す（すでにあれば何もしない。「入れ替え」はそのセンサーだけにする）。停止とみなす値は、残るセンサーの分だけ残す
      const ids = graphSensorIds(widget);
      if (mode === "add" && ids.includes(sensor.id)) {
        return { ok: false, message: `「${sensor.name}」はすでにこの状態の帯にあります` };
      }
      const next = mode === "add" ? [...ids, sensor.id] : [sensor.id];
      const patch = graphSensorPatch(widget, next, []);
      const stops = Object.fromEntries(Object.entries(widget.config.stateStopValues ?? {}).filter(([id]) => next.includes(id)));
      return {
        ok: true,
        ...patch,
        config: { ...patch.config, stateStopValues: stops },
        message: mode === "add" ? `「${sensor.name}」を状態の帯に追加しました` : `状態の帯を「${sensor.name}」に入れ替えました`,
      };
    }
    case "LineMonitorDetail":
    case "LineMonitor": {
      // 間隔のセンサーと、それ以外（通過数）に分けて入れる（どちらも流れる順に 2 つまで）
      const isCycle = isCycleSensor(sensor);
      const ids = (isCycle ? widget.config.sensorIds : widget.config.countSensorIds) ?? [];
      if (mode === "add" && ids.includes(sensor.id)) {
        return { ok: false, message: `「${sensor.name}」はすでにこのラインモニターにあります` };
      }
      const next = mode === "add" ? [...ids, sensor.id].slice(-2) : [sensor.id];
      return {
        ok: true,
        sensorId: isCycle ? next[0] : widget.sensorId,
        config: { ...widget.config, [isCycle ? "sensorIds" : "countSensorIds"]: next },
        message: `「${sensor.name}」を${isCycle ? "間隔" : "通過数"}のセンサーにしました`,
      };
    }
    case "TargetStrip": {
      // 複数のセンサーを並べる（グラフと同じ。すでにあれば何もしない。「入れ替え」はそのセンサーだけにする）
      const ids = graphSensorIds(widget);
      if (mode === "add" && ids.includes(sensor.id)) {
        return { ok: false, message: `「${sensor.name}」はすでにこのストリップにあります` };
      }
      const next = mode === "add" ? [...ids, sensor.id] : [sensor.id];
      const patch = graphSensorPatch(widget, next, []);
      return { ok: true, ...patch, message: mode === "add" ? `「${sensor.name}」をストリップに追加しました` : `ストリップを「${sensor.name}」に入れ替えました` };
    }
    case "SensorGraph":
    case "MultiSensorComparison": {
      const ids = graphSensorIds(widget);
      if (mode === "add" && ids.includes(sensor.id)) {
        return { ok: false, message: `「${sensor.name}」はすでにこのグラフにあります` };
      }
      const next = mode === "add" ? [...ids, sensor.id] : [sensor.id];
      // 追加は既存の線の色を保つ。入れ替えは新しい 1 本だけ
      const keep = mode === "add" ? ids.map((_, i) => i) : [];
      const patch = graphSensorPatch(widget, next, keep);
      const message =
        mode === "add" ? `「${sensor.name}」をグラフに追加しました` : `グラフを「${sensor.name}」に入れ替えました`;
      return { ok: true, ...patch, message };
    }
    case "StatValue":
      return { ok: true, sensorId: sensor.id, config: widget.config, message: `数値を「${sensor.name}」に切り替えました` };
    case "Gauge":
      return { ok: true, sensorId: sensor.id, config: widget.config, message: `ゲージを「${sensor.name}」に切り替えました` };
    case "TapeGauge":
      return { ok: true, sensorId: sensor.id, config: widget.config, message: `計器を「${sensor.name}」に切り替えました` };
    case "ProductionStatus":
      return { ok: true, sensorId: sensor.id, config: widget.config, message: `稼働ステータスを「${sensor.name}」に切り替えました` };
    case "ProductionPlan": {
      const suited = guessSensorKind(sensor) === "count";
      return {
        ok: true,
        sensorId: sensor.id,
        config: widget.config,
        message: suited
          ? `生産管理を「${sensor.name}」に切り替えました`
          : `生産管理を「${sensor.name}」に切り替えました（生産数のセンサーではなさそうです。確認してください）`,
      };
    }
    default:
      return { ok: false, message: "このウィジェットにはセンサーを設定できません" };
  }
}

/** 物が通る「間隔」のセンサーか（単位が秒）。ラインモニターで使う */
export const isCycleSensor = (sensor: Pick<Sensor, "unit">): boolean => ["秒", "s", "sec"].includes(sensor.unit.trim());

/** このウィジェットにセンサーを割り当てられるか（ドラッグ中の見た目の判定に使う） */
export function acceptsSensor(widget: Pick<Widget, "type">): boolean {
  return widget.type !== "AlarmAlert" && widget.type !== "DeviceTree" && widget.type !== "FloorPlan" && !isLinePart(widget.type);
}
