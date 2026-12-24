/**
 * センサーごとの、未対応（発生中・確認済み）のアラームの重さ。重いほうを残す。
 * 件数を絞らずに取る（limit なし）ので、アラームが多くても印が欠けない。
 *
 * 【誰が使うか】センサーの一覧の窓（EditorShelf）と、下の棚の「要注意だけ」。
 */
import { useMemo } from "react";

import type { AlertLevel } from "../lib/sensor-groups";
import { useAlarms } from "./queries";

export function useAlertLevels(): ReadonlyMap<string, AlertLevel> {
  const { data: active } = useAlarms("active");
  const { data: acknowledged } = useAlarms("acknowledged");
  return useMemo(() => {
    const levels = new Map<string, AlertLevel>();
    for (const alarm of [...(active?.alarms ?? []), ...(acknowledged?.alarms ?? [])]) {
      if (levels.get(alarm.sensorId) !== "critical") levels.set(alarm.sensorId, alarm.severity);
    }
    return levels;
  }, [active, acknowledged]);
}
