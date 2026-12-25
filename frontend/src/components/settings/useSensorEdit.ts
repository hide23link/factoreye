/**
 * センサー 1 件の保存と削除。つまみや札を動かすたびに、直した項目だけを保存する。
 * 流れ: 入力を確かめる → 画面を先に書き換える → 保存 → 失敗したら元に戻して理由を出す。
 *
 * 【誰が使うか】SensorCard.tsx。【引数】sensor = 直すセンサー、onDeleted = 削除したあとの後片付け。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { deleteSensor, updateSensor } from "../../lib/api";
import { describeActionError, describeSensorError } from "../../lib/errors";
import { validateSensorBasics, validateThresholds } from "../../lib/sensor-validation";
import type { Sensor } from "../../types";

export type SensorChange = Parameters<typeof updateSensor>[1];

/** 保存の前に、直したあとの形を確かめる。有効・無効の切り替えは、ほかの項目を確かめない */
function problemOf(sensor: Sensor, change: SensorChange): string | null {
  if (change.enabled !== undefined) return null;
  const next = { ...sensor, ...change };
  if (next.thresholdDeadBand < 0) return "不感帯は 0 以上で入れてください。";
  return (
    validateSensorBasics({ name: next.name, unit: next.unit, ingestKey: next.ingestKey }) ??
    validateThresholds({ minCritical: next.thresholdMinCritical, minWarning: next.thresholdMinWarning, maxWarning: next.thresholdMaxWarning, maxCritical: next.thresholdMaxCritical })
  );
}

export function useSensorEdit(sensor: Sensor, onDeleted: (sensorId: string) => void) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const reload = () => queryClient.invalidateQueries({ queryKey: ["sensors"] });

  const update = useMutation({
    // 同じセンサーの保存は順番に送る（連打で、古い値が後から届かないように）
    scope: { id: `sensor-${sensor.id}` },
    mutationKey: ["sensor-edit", sensor.id],
    mutationFn: (change: SensorChange) => updateSensor(sensor.id, change),
    // 返事を待たずに画面を書き換える（矢印キーを続けて押したとき、前の値から数え直さないように）
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: ["sensors"] });
      const before = queryClient.getQueryData<Sensor[]>(["sensors"]);
      queryClient.setQueryData<Sensor[]>(["sensors"], (list) => list?.map((other) => (other.id === sensor.id ? { ...other, ...change } : other)));
      return { before };
    },
    onError: (e: Error, change, context) => {
      // 後から送った変更は残し、失敗した項目だけを戻す
      const old = context?.before?.find((other) => other.id === sensor.id);
      if (old) {
        const restore = Object.fromEntries(Object.keys(change).map((key) => [key, old[key as keyof Sensor]]));
        queryClient.setQueryData<Sensor[]>(["sensors"], (list) => list?.map((other) => (other.id === sensor.id ? { ...other, ...restore } : other)));
      }
      setError(change.enabled === undefined ? describeSensorError(e, "センサーの保存") : describeActionError(e, "有効/無効の切り替え"));
    },
    onSettled: () => {
      // 次の保存が待っている間に取り直すと、先に出した値が古い値に戻る
      if (queryClient.isMutating({ mutationKey: ["sensor-edit", sensor.id] }) <= 1) void reload();
    },
  });

  const remove = useMutation({
    mutationFn: () => deleteSensor(sensor.id),
    onSuccess: () => {
      void reload();
      onDeleted(sensor.id);
    },
    onError: (e: Error) => setError(describeActionError(e, "センサーの削除")),
  });

  /** 保存できたら true（できなければ理由を error に出す） */
  const save = (change: SensorChange): Promise<boolean> => {
    const problem = problemOf(sensor, change);
    setError(problem);
    if (problem) return Promise.resolve(false);
    return update.mutateAsync(change).then(
      () => true,
      () => false,
    );
  };

  return { save, remove: () => remove.mutate(), removing: remove.isPending, error };
}
