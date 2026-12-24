/**
 * アラームを「発生中」「確認済み」「解決済み」の 3 列に並べ、確認（既読）する。
 *
 * 確認のやり方: 発生中の札を「確認済み」の列へ運ぶ／行を横に払う／「確認」を押す／下の「すべて確認」の札を置く（押すと実行）。
 * 解決済みは、値が戻ると自動で移る。
 *
 * 【誰が使うか】SettingsPage.tsx が、選んだタブのときだけ出す。引数（props）はない。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useAlarms, useSensors } from "../../hooks/queries";
import { acknowledgeAlarm } from "../../lib/api";
import { describeActionError } from "../../lib/errors";
import { useDropTarget } from "../../lib/grab/use-drop-target";
import { useSwipe } from "../../lib/grab/use-swipe";
import type { Alarm, AlarmStatus, Sensor } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { Chip } from "../grab/Chip";
import { Tray, TrayRow } from "../grab/Tray";

// 1 列に出す件数の上限（新しい順）。全件は取らない（長く動かした環境で応答が大きくなり、5 秒ごとの取得が重くなるため）
const ALARM_LIST_LIMIT = 100;

const COLUMNS: { status: "active" | "acknowledged" | "resolved"; label: string }[] = [
  { status: "active", label: "発生中" },
  { status: "acknowledged", label: "確認済み" },
  { status: "resolved", label: "解決済み" },
];

/** 確認する。済んだら、アラーム一覧を取り直して表示を更新する */
function useAcknowledge() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (alarmIds: string[]) => {
      for (const id of alarmIds) await acknowledgeAlarm(id, "admin");
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["alarms"] }),
  });
  return {
    acknowledge: (alarmIds: string[]) => alarmIds.length > 0 && mutation.mutate(alarmIds),
    pending: mutation.isPending,
    error: mutation.isError ? describeActionError(mutation.error, "アラームの確認") : null,
  };
}

export function AlarmSettingsPanel() {
  const { data: sensors } = useSensors();
  const { acknowledge, pending, error } = useAcknowledge();
  const active = useAlarms("active", ALARM_LIST_LIMIT);
  const acknowledged = useAlarms("acknowledged", ALARM_LIST_LIMIT);
  const resolved = useAlarms("resolved", ALARM_LIST_LIMIT);
  const queries = { active, acknowledged, resolved };
  const activeIds = active.data?.alarms.map((alarm) => alarm.id) ?? [];
  const ackAll = () => acknowledge(activeIds);

  return (
    <div>
      <h2 className="mb-3 text-lg font-bold text-gray-900">アラーム</h2>
      {error && (
        <p role="alert" className="mb-2 text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-3">
        {COLUMNS.map((column) => (
          <Column key={column.status} {...column} query={queries[column.status]} sensors={sensors} pending={pending} acknowledge={acknowledge} />
        ))}
      </div>
      <Tray label="アラームの棚">
        <TrayRow title="操作">
          <Chip payload={{ kind: "ack-all", id: "tray", label: "✓ すべて確認" }} onTap={ackAll} disabled={activeIds.length === 0 || pending} />
          <span className="text-xs text-gray-500">発生中の札は「確認済み」の列へ運ぶか、横に払うと確認できます</span>
        </TrayRow>
      </Tray>
    </div>
  );
}

interface ColumnProps {
  status: AlarmStatus;
  label: string;
  query: ReturnType<typeof useAlarms>;
  sensors: Sensor[] | undefined;
  pending: boolean;
  acknowledge: (alarmIds: string[]) => void;
}

function Column({ status, label, query, sensors, pending, acknowledge }: ColumnProps) {
  const { data, isLoading, isError, refetch } = query;
  const drop = useDropTarget({
    accepts: (payload) => {
      if (payload.kind !== "alarm") return false;
      if (status === "resolved") return "解決は、値が戻ると自動で付きます";
      return status === "acknowledged" ? true : "もう発生中です";
    },
    onDrop: (payload) => acknowledge([payload.id]),
  });
  return (
    <section aria-label={label} {...drop.props} className={`flex min-w-0 flex-col gap-2 rounded-xl bg-gray-100 p-2 ${drop.className}`}>
      <h3 className="text-sm font-bold text-gray-900">
        {label} {data && <span className="font-num">{data.total}</span>}
      </h3>
      {isLoading && <p className="text-sm text-gray-500">読み込み中...</p>}
      {!isLoading && !data && isError && <ErrorNotice message="アラームを取得できませんでした。" onRetry={() => void refetch()} />}
      {data && data.total > data.alarms.length && (
        <p className="text-xs text-gray-500">
          新しい順に {data.alarms.length} 件を表示しています（該当は全部で {data.total} 件）。
        </p>
      )}
      {!isLoading && data?.alarms.length === 0 && <p className="text-sm text-gray-500">{status === "active" ? "該当するアラームはありません。" : "まだありません。"}</p>}
      {data?.alarms.map((alarm) => (
        <AlarmCard key={alarm.id} alarm={alarm} name={sensors?.find((s) => s.id === alarm.sensorId)?.name ?? alarm.sensorId} pending={pending} acknowledge={() => acknowledge([alarm.id])} />
      ))}
      {status === "resolved" && <p className="text-xs text-gray-500">値が戻ると、自動でここへ移ります。</p>}
    </section>
  );
}

function AlarmCard({ alarm, name, pending, acknowledge }: { alarm: Alarm; name: string; pending: boolean; acknowledge: () => void }) {
  const open = alarm.status === "active";
  const swipe = useSwipe({ onLeft: acknowledge, onRight: acknowledge, disabled: !open || pending });
  const severity = alarm.severity === "critical" ? <span className="text-sm font-bold text-red-700">🚨 重故障</span> : <span className="text-sm font-bold text-yellow-700">⚠️ 軽故障</span>;
  return (
    <article aria-label={name} {...swipe} className="flex flex-col gap-1 rounded-lg border border-gray-200 bg-white p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {severity}
        {open && <Chip attached payload={{ kind: "alarm", id: alarm.id, label: name }} touchAction="none" />}
        {!open && <span className="text-sm font-semibold text-gray-900">{name}</span>}
      </div>
      <p className="text-sm text-gray-600">
        <span className="font-num">{alarm.value}</span> <span>{alarm.thresholdBreached === "max" ? "上限超過" : "下限未達"}</span>
      </p>
      <p className="text-xs text-gray-500">{new Date(alarm.triggeredAt).toLocaleString("ja-JP")}</p>
      {open && (
        <button type="button" onClick={acknowledge} disabled={pending} className="min-h-10 self-end rounded bg-red-600 px-4 text-sm text-white hover:bg-red-700 disabled:opacity-50">
          確認
        </button>
      )}
    </article>
  );
}
