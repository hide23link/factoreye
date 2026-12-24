/**
 * アラームの記録: 発生中・確認済み・解決済み。内容を見て「確認した」を押す（確認は元に戻せない）。
 *
 * 【誰が使うか】PageView。
 */
import { useState } from "react";

import { useAlarms, useSensors } from "../../hooks/queries";
import { useAcknowledgeAlarm } from "../../hooks/useAcknowledgeAlarm";
import { formatSensorValue } from "../../lib/overview";
import type { Alarm, AlarmStatus, Sensor } from "../../types";
import { ConfirmDialog } from "../ConfirmDialog";
import { ErrorNotice } from "../ErrorNotice";
import { go } from "./nav";
import { Button, ErrorText, Loading, Say, Screen, Stack } from "./ui";

// 新しい順に出す件数の上限（PC の画面と同じ）
const LIMIT = 100;

const TABS: { status: AlarmStatus; label: string }[] = [
  { status: "active", label: "発生中" },
  { status: "acknowledged", label: "確認済み" },
  { status: "resolved", label: "解決済み" },
];

export function AlarmsPage() {
  const [tab, setTab] = useState<AlarmStatus>("active");
  const queries = { active: useAlarms("active", LIMIT), acknowledged: useAlarms("acknowledged", LIMIT), resolved: useAlarms("resolved", LIMIT) };
  const { data: sensors } = useSensors();
  const { acknowledge, pending, error } = useAcknowledgeAlarm();
  const [confirmingAll, setConfirmingAll] = useState(false);
  const query = queries[tab];
  const list = query.data?.alarms ?? [];
  const activeList = queries.active.data?.alarms ?? [];
  return (
    <Screen title="アラームの記録">
      <div className="mb-2 grid grid-cols-3 gap-2">
        {TABS.map(({ status, label }) => (
          <Button key={status} tone={tab === status ? "on" : "plain"} pressed={tab === status} onClick={() => setTab(status)} className="px-1">
            {label} {queries[status].data?.total ?? ""}
          </Button>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
      {query.isLoading && <Loading />}
      {query.isError && <ErrorNotice message="アラームを取得できませんでした。" onRetry={() => void query.refetch()} />}
      {query.data && !query.isError && list.length === 0 && <Say>{tab === "active" ? "未確認のアラームはありません。" : "記録はありません。"}</Say>}
      {tab === "active" && list.length > 0 && <Say>内容を見たら「確認した」を押してください。</Say>}
      {tab === "resolved" && <Say>値が戻ると、自動でここへ移ります。</Say>}
      <Stack>
        {list.map((alarm) => (
          <AlarmCard key={alarm.id} alarm={alarm} sensor={sensors?.find((s) => s.id === alarm.sensorId)} pending={pending} onAcknowledge={() => acknowledge([alarm.id])} />
        ))}
      </Stack>
      {query.data && query.data.total > list.length && (
        <Say>
          新しい順に {list.length} 件を表示しています（全部で {query.data.total} 件）。
        </Say>
      )}
      {tab === "active" && list.length > 1 && (
        <Stack>
          <Button disabled={pending} onClick={() => setConfirmingAll(true)}>
            すべて確認した
          </Button>
        </Stack>
      )}
      {confirmingAll && (
        <ConfirmDialog
          title="すべて確認"
          message={`発生中のアラーム ${activeList.length} 件を、全部「確認済み」にします。`}
          confirmLabel={`${activeList.length} 件を確認する`}
          confirmTone="primary"
          onConfirm={() => {
            setConfirmingAll(false);
            acknowledge(activeList.map((alarm) => alarm.id));
          }}
          onCancel={() => setConfirmingAll(false)}
        />
      )}
    </Screen>
  );
}

function AlarmCard({ alarm, sensor, pending, onAcknowledge }: { alarm: Alarm; sensor: Sensor | undefined; pending: boolean; onAcknowledge: () => void }) {
  const critical = alarm.severity === "critical";
  const name = sensor?.name ?? "削除されたセンサー";
  return (
    <article aria-label={`${name}のアラーム`} className="rounded-xl border border-gray-300 bg-white p-2.5">
      <b className={critical ? "text-red-600" : "text-amber-600"}>{critical ? "■ 危険（重故障）" : "▲ 注意（軽故障）"}</b>
      <p className="[overflow-wrap:anywhere]">
        {name}{"\u3000"}{new Date(alarm.triggeredAt).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
      </p>
      <p>
        {formatSensorValue(alarm.value, sensor?.unit ?? "")} が{alarm.thresholdBreached === "max" ? "上限を超えました" : "下限を下回りました"}
      </p>
      <div className={`mt-2 grid gap-2 ${alarm.status === "active" ? "grid-cols-2" : "grid-cols-1"}`}>
        <Button disabled={!sensor} onClick={() => sensor && go({ name: "sensor", id: sensor.id })}>
          グラフを見る
        </Button>
        {alarm.status === "active" && (
          <Button tone="primary" disabled={pending} onClick={onAcknowledge}>
            ✓ 確認した
          </Button>
        )}
      </div>
    </article>
  );
}
