/**
 * センサー 1 件の保存と削除。つまみや札を動かすたびに、直した項目だけを保存する。
 * 流れ: 入力を確かめる → 画面を先に書き換える → 保存 → 失敗したら元に戻して理由を出す。
 *
 * 【誰が使うか】SensorCard.tsx。【引数】sensor = 直すセンサー、onDeleted = 削除したあとの後片付け。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { deleteSensor, updateSensor } from "../../lib/api";
import { describeActionError, describeSensorError, errorStatus } from "../../lib/errors";
import { validateSensorBasics, validateThresholds } from "../../lib/sensor-validation";
import type { Sensor } from "../../types";

export type SensorChange = Parameters<typeof updateSensor>[1];

/** 保存の前に、直した項目だけを確かめる（直していない項目が理由で、ほかの項目を保存できなくならないように） */
function problemOf(sensor: Sensor, change: SensorChange): string | null {
  const changed = (...keys: (keyof SensorChange)[]) => keys.some((key) => change[key] !== undefined && change[key] !== sensor[key]);
  const next = { ...sensor, ...change };
  if (changed("ingestKey") && next.ingestKey.trim() === "") return "受信キーを入力してください。";
  if (changed("thresholdDeadBand") && next.thresholdDeadBand < 0) return "不感帯は 0 以上で入れてください。";
  // 確かめない項目には、通る値を入れて渡す
  const basics = validateSensorBasics({ name: changed("name") ? next.name : "-", unit: changed("unit") ? next.unit : "-" });
  if (basics) return basics;
  if (!changed("thresholdMinCritical", "thresholdMinWarning", "thresholdMaxWarning", "thresholdMaxCritical")) return null;
  return validateThresholds({ minCritical: next.thresholdMinCritical, minWarning: next.thresholdMinWarning, maxWarning: next.thresholdMaxWarning, maxCritical: next.thresholdMaxCritical });
}

/** 保存の失敗の理由。受信キーの重複は、名前の重複と分けて伝える */
function reasonOf(error: Error, change: SensorChange): string {
  if (change.enabled !== undefined) return describeActionError(error, "有効/無効の切り替え");
  if (change.ingestKey !== undefined && errorStatus(error) === 409) return "その受信キーは、すでにほかのセンサーが使っています。";
  return describeSensorError(error, "センサーの保存");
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
    // 圏外では、待たずに失敗を伝える（待たせると、あきらめて画面を離れたあと、つながったときに勝手に保存される）
    networkMode: "always",
    // 返事を待たずに画面を書き換える（矢印キーを続けて押したとき、前の値から数え直さないように）
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: ["sensors"] });
      const before = queryClient.getQueryData<Sensor[]>(["sensors"]);
      // 受信キーは、保存できてから書き換える（先に替えると、キーで絞り込んだ一覧から札が消え、失敗の理由も書きかけも失われる）
      if (change.ingestKey !== undefined) return { before };
      queryClient.setQueryData<Sensor[]>(["sensors"], (list) => list?.map((other) => (other.id === sensor.id ? { ...other, ...change } : other)));
      return { before };
    },
    onSuccess: (_saved, { ingestKey }) => {
      if (ingestKey === undefined) return;
      queryClient.setQueryData<Sensor[]>(["sensors"], (list) => list?.map((other) => (other.id === sensor.id ? { ...other, ingestKey } : other)));
    },
    onError: (e: Error, change, context) => {
      // 後から送った変更は残し、失敗した項目だけを戻す
      const old = context?.before?.find((other) => other.id === sensor.id);
      if (old) {
        const restore = Object.fromEntries(Object.keys(change).map((key) => [key, old[key as keyof Sensor]]));
        queryClient.setQueryData<Sensor[]>(["sensors"], (list) => list?.map((other) => (other.id === sensor.id ? { ...other, ...restore } : other)));
      }
      setError(reasonOf(e, change));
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

  return { save, remove: () => remove.mutate(), removing: remove.isPending, error, clearError: () => setError(null) };
}
