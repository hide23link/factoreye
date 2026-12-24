/**
 * センサーの新規登録の入力（名前・Ingest Key・単位）。
 *
 * 【誰が使うか】SensorSettingsPanel。「＋センサーを追加」か、棚の「新しい○○」の札で開く。
 * 【引数（props）】startUnit = 単位の初期値（札の種類による）、onCreated = 登録できたとき。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { createSensor } from "../../lib/api";
import { describeSensorError } from "../../lib/errors";
import { FREE_TIER_LIMIT_MESSAGE, isFreeTierLimitError } from "../../lib/freeTier";
import { UNSAFE_KEY_MESSAGE, hasUnsafeKeyLetters, validateSensorBasics } from "../../lib/sensor-validation";
import type { Sensor } from "../../types";
import { UnitSelect } from "../UnitSelect";

/** 取り込みキーの仮の値（sensor-＋現在時刻の36進）。重複しにくいように時刻を使う。 */
function generateIngestKey(): string {
  return `sensor-${Date.now().toString(36)}`;
}

export function SensorAddForm({ startUnit, onCreated }: { startUnit: string; onCreated: (sensor: Sensor) => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [ingestKey, setIngestKey] = useState(generateIngestKey);
  const [unit, setUnit] = useState(startUnit);
  const [error, setError] = useState<string | null>(null);

  // 新規登録。上限（Free Tier）に達した場合は、案内の文言を出す
  const createMutation = useMutation({
    mutationFn: () => createSensor({ name: name.trim(), ingestKey: ingestKey.trim(), unit: unit.trim() }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["sensors"] });
      setName("");
      // 空欄に戻すと次の入力がまた手探りになるため、次回分の仮キーを提案し直す
      setIngestKey(generateIngestKey());
      setUnit("°C");
      setError(null);
      onCreated(created);
    },
    onError: (e: Error) => setError(isFreeTierLimitError(e) ? FREE_TIER_LIMIT_MESSAGE : describeSensorError(e, "センサーの登録")),
  });

  const input = "mt-1 block min-h-10 w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm";
  return (
    <>
      <form
        className="mb-2 flex flex-wrap items-end gap-2 rounded-lg border border-gray-200 bg-gray-50 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          // 空欄があるときは、黙って何もしないのではなく、理由を出す
          const problem = validateSensorBasics({ name, unit, ingestKey });
          setError(problem);
          if (!problem) createMutation.mutate();
        }}
      >
        <label className="text-sm">
          名前
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="圧力計A-1" className={input} />
        </label>
        <label className="text-sm">
          Ingest Key
          <input value={ingestKey} onChange={(event) => setIngestKey(event.target.value)} className={input} />
        </label>
        <label className="text-sm">
          <span className="block">単位</span>
          <UnitSelect value={unit} onChange={setUnit} className="mt-1 flex" />
        </label>
        <button type="submit" disabled={createMutation.isPending} className="min-h-10 rounded bg-blue-600 px-4 text-sm text-white hover:bg-blue-700 disabled:opacity-50">
          追加
        </button>
      </form>
      <p className="mb-3 text-xs text-gray-500">しきい値（軽故障・重故障・不感帯）は、登録したあとに、センサーごとに設定します。</p>
      {hasUnsafeKeyLetters(ingestKey) && <p className="mb-3 text-xs text-amber-700">{UNSAFE_KEY_MESSAGE}</p>}
      {error && (
        <p role="alert" className="mb-3 text-sm text-red-600">
          {error}
        </p>
      )}
    </>
  );
}
