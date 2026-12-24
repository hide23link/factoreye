/**
 * アラームの記録（設定 › アラームの記録）。「発生中・確認済み・解決済み」の 3 列に札を並べる。
 *
 * 確認のしかたは 4 つ: 札を横に払う／帯をつかんで「確認済み」の列へ運ぶ／「確認」を押す／「すべて確認」。
 * 解決済みは、値が戻るとサーバーが付ける（手では移せない）。
 *
 * 【誰が使うか】SettingsPage.tsx が、選んだタブのときだけ出す。引数（props）はない。
 */

import { useState } from "react";

import { useAlarms, useSensors } from "../../hooks/queries";
import { useAcknowledgeAlarm } from "../../hooks/useAcknowledgeAlarm";
import { useDropTarget } from "../../lib/grab/use-drop-target";
import { useGrabSource } from "../../lib/grab/use-grab-source";
import { useSwipe } from "../../lib/grab/use-swipe";
import { formatSensorValue } from "../../lib/overview";
import type { Alarm, AlarmStatus, Sensor } from "../../types";
import { ConfirmDialog } from "../ConfirmDialog";
import { ErrorNotice } from "../ErrorNotice";

// 列ごとに出す件数の上限（新しい順）。全件は取らない（長く動かした環境で応答が大きくなり、5 秒ごとの取得が重くなるため）
const ALARM_LIST_LIMIT = 100;

const DRAG_KIND = "alarm";

export function AlarmRecordsPanel() {
  const { data: sensors } = useSensors();
  const active = useAlarms("active", ALARM_LIST_LIMIT);
  const acknowledged = useAlarms("acknowledged", ALARM_LIST_LIMIT);
  const resolved = useAlarms("resolved", ALARM_LIST_LIMIT);
  const { acknowledge, pending, error } = useAcknowledgeAlarm();
  const activeAlarms = active.data?.alarms ?? [];
  const [confirmingAll, setConfirmingAll] = useState(false);
  const columns: { status: AlarmStatus; title: string; query: typeof active }[] = [
    { status: "active", title: "発生中", query: active },
    { status: "acknowledged", title: "確認済み", query: acknowledged },
    { status: "resolved", title: "解決済み", query: resolved },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-gray-900">アラームの記録</h2>
        <button
          type="button"
          disabled={activeAlarms.length === 0 || pending}
          onClick={() => setConfirmingAll(true)}
          className="min-h-11 rounded-xl border border-gray-300 px-4 text-sm font-semibold hover:bg-gray-50 disabled:opacity-40"
        >
          すべて確認
        </button>
      </div>
      {confirmingAll && (
        <ConfirmDialog
          title="すべて確認"
          message={`発生中のアラーム ${activeAlarms.length} 件を、全部「確認済み」にします。`}
          confirmLabel={`${activeAlarms.length} 件を確認する`}
          confirmTone="primary"
          onConfirm={() => {
            setConfirmingAll(false);
            acknowledge(activeAlarms.map((alarm) => alarm.id));
          }}
          onCancel={() => setConfirmingAll(false)}
        />
      )}
      <p className="text-sm text-gray-500">発生中の札は、横に払うか「確認済み」へ運ぶと確認できます。</p>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-3">
        {columns.map((column) => (
          <AlarmColumn
            key={column.status}
            {...column}
            sensors={sensors ?? []}
            pending={pending}
            onAcknowledge={(id) => acknowledge([id])}
          />
        ))}
      </div>
    </div>
  );
}

function AlarmColumn({
  status,
  title,
  query,
  sensors,
  pending,
  onAcknowledge,
}: {
  status: AlarmStatus;
  title: string;
  query: ReturnType<typeof useAlarms>;
  sensors: Sensor[];
  pending: boolean;
  onAcknowledge: (id: string) => void;
}) {
  const { data, isLoading, isError, refetch } = query;
  const drop = useDropTarget({
    accepts: (payload) => {
      if (payload.kind !== DRAG_KIND) return false;
      if (status === "acknowledged") return true;
      return status === "resolved" ? "解決は、値が戻ると自動で付きます" : "もう発生中です";
    },
    onDrop: (payload) => onAcknowledge(payload.id),
  });

  return (
    <section {...drop.props} aria-label={title} className={`flex min-h-40 flex-col gap-2 rounded-xl bg-gray-100 p-2.5 ${drop.className}`}>
      <h3 className="text-sm font-bold text-gray-900">
        {title} {data && <span className="font-num">{data.total}</span>}
      </h3>
      {isLoading && <p className="text-sm text-gray-500">読み込み中...</p>}
      {!data && isError && <ErrorNotice message="アラームを取得できませんでした。" onRetry={() => void refetch()} />}
      {data && data.total > data.alarms.length && (
        <p className="text-xs text-gray-500">
          新しい順に {data.alarms.length} 件を表示しています（全部で {data.total} 件）。
        </p>
      )}
      {data?.alarms.length === 0 && <p className="text-sm text-gray-500">ありません。</p>}
      <ul className="flex flex-col gap-2">
        {data?.alarms.map((alarm) => (
          <li key={alarm.id}>
            <AlarmCard
              alarm={alarm}
              name={sensors.find((sensor) => sensor.id === alarm.sensorId)?.name ?? "削除したセンサー"}
              unit={sensors.find((sensor) => sensor.id === alarm.sensorId)?.unit ?? ""}
              pending={pending}
              onAcknowledge={() => onAcknowledge(alarm.id)}
            />
          </li>
        ))}
      </ul>
      {status === "resolved" && <p className="text-xs text-gray-500">値が戻ると、自動でここへ移ります。</p>}
    </section>
  );
}

/** 1 件の札。発生中だけ、つかむ・払う・「確認」ができる */
function AlarmCard({ alarm, name, unit, pending, onAcknowledge }: { alarm: Alarm; name: string; unit: string; pending: boolean; onAcknowledge: () => void }) {
  const isActive = alarm.status === "active";
  const isCritical = alarm.severity === "critical";
  const grab = useGrabSource({ payload: { kind: DRAG_KIND, id: alarm.id, label: name }, disabled: !isActive });
  const swipe = useSwipe({ onLeft: onAcknowledge, onRight: onAcknowledge, disabled: !isActive || pending });
  const severity = (
    <span className={`font-bold ${isCritical ? "text-red-600" : "text-amber-600"}`}>{isCritical ? "■ 重故障" : "▲ 軽故障"}</span>
  );

  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      {isActive ? (
        <div {...grab.props} aria-label={`${name}のアラームをつかむ`} className={`min-h-10 cursor-grab border-b border-gray-200 px-3 py-2 text-sm ${grab.isArmed ? "outline outline-4 outline-blue-600" : ""}`}>
          ⠿ {severity}
        </div>
      ) : (
        <div className="border-b border-gray-200 px-3 py-2 text-sm">{severity}</div>
      )}
      <div {...swipe} className={`flex flex-col gap-0.5 px-3 py-2 ${isActive ? "cursor-grab select-none" : ""}`}>
        <span className="text-sm font-bold text-gray-900">{name}</span>
        <span className="text-xs text-gray-500">
          {formatSensorValue(alarm.value, unit)} {alarm.thresholdBreached === "max" ? "上限超え" : "下限割れ"} ・ {new Date(alarm.triggeredAt).toLocaleString("ja-JP")}
        </span>
        {isActive && (
          <button
            type="button"
            disabled={pending}
            onClick={onAcknowledge}
            className="mt-1 min-h-10 self-start rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            確認
          </button>
        )}
      </div>
    </div>
  );
}
