/**
 * 発生中のアラームを一覧にして、確認（既読）できるウィジェット。
 * 発生中（active）と、確認済み（acknowledged）を並べて出す。解決すると自然に一覧から消える。
 *
 * 上に見出し「警報・注意」と「すべて確認」ボタン（未確認のものをまとめて確認）。
 * 未確認の行は、横に払うか「確認」ボタンで確認する（行にフォーカスして左右の矢印キーでも）。スマホの画面は、ボタンだけ。
 *
 * 【誰が使うか】WidgetCard.tsx が、ウィジェットの種類が "AlarmAlert" のときに出す。引数（props）はない。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type CSSProperties, type ReactNode } from "react";

import { useAlarms, useSensors } from "../../hooks/queries";
import { useNarrowScreen } from "../../hooks/useNarrowScreen";
import { acknowledgeAlarm } from "../../lib/api";
import { useSwipe } from "../../lib/grab/use-swipe";
import { describeActionError } from "../../lib/errors";
import { ConfirmDialog } from "../ConfirmDialog";
import { formatSensorValue } from "../../lib/overview";
import { ErrorNotice } from "../ErrorNotice";

/** 一覧に出す件数の上限（状態ごと）。新しい順に取る。全件は取らない（応答が大きくなり、サーバーの負荷になるため）。 */
const ALERT_LIMIT = 100;
// 解消済みに出す件数の上限
const RESOLVED_LIMIT = 6;

/** アラーム 1 件の行。onAck があれば、横に払うと確認する */
function AlarmRow({ label, onAck, style, children }: { label: string; onAck?: () => void; style: CSSProperties; children: ReactNode }) {
  // スマホは、画面の切り替えやスクロールの指が当たって確認してしまうので、払えなくする（ボタンだけ）
  const phone = useNarrowScreen();
  const swipeable = Boolean(onAck) && !phone;
  const swipe = useSwipe({ onLeft: onAck, onRight: onAck, disabled: !swipeable });
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- 払う操作は近道で、同じことは行の中の「確認」ボタンでできる
    <div
      role="group"
      aria-label={label}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 左右の矢印キーで確認できるように、フォーカスできる
      tabIndex={swipeable ? 0 : undefined}
      // 壁掛けの「横に払って次の画面」と重ならないように、行の払いはこの行のもの
      data-swipe-own={swipeable ? true : undefined}
      onPointerDown={swipe.onPointerDown}
      onKeyDown={swipe.onKeyDown}
      className="flex items-start gap-2.5 border-b px-2.5 py-2"
      style={{ ...style, ...swipe.style }}
    >
      {children}
    </div>
  );
}

/** アラームの一覧ウィジェット。センサーの設定は必要ない（全体のアラームを出す）。 */
export function AlarmAlertWidget() {
  // 確認済み（acknowledged）は「対応中」なだけで解決はしていないため、active と
  // 合わせて表示する。しきい値内に戻って status=resolved になったら自然に消える
  const {
    data: activeData,
    isLoading: activeLoading,
    isError: activeError,
    refetch: refetchActive,
  } = useAlarms("active", ALERT_LIMIT);
  const {
    data: ackedData,
    isLoading: ackedLoading,
    isError: ackedError,
    refetch: refetchAcked,
  } = useAlarms("acknowledged", ALERT_LIMIT);
  // 解消済みは参考の表示なので、取れなくても気にしない（isError は見ない）
  const { data: resolvedData } = useAlarms("resolved", RESOLVED_LIMIT);
  const { data: sensors } = useSensors();
  const queryClient = useQueryClient();

  const ackMutation = useMutation({
    mutationFn: (alarmId: string) => acknowledgeAlarm(alarmId, "admin"),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["alarms"] });
    },
  });

  // すべて確認: 未確認（発生中）のアラームを、まとめて確認済みにする
  const ackAllMutation = useMutation({
    mutationFn: (alarmIds: string[]) => Promise.all(alarmIds.map((alarmId) => acknowledgeAlarm(alarmId, "admin"))),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["alarms"] });
    },
  });

  const [confirmingAll, setConfirmingAll] = useState(false);

  const ackError = ackMutation.isError
    ? describeActionError(ackMutation.error, "アラームの確認")
    : ackAllMutation.isError
      ? describeActionError(ackAllMutation.error, "アラームの確認")
      : null;

  if ((!activeData && activeError) || (!ackedData && ackedError)) {
    return (
      <ErrorNotice
        message="アラームを取得できませんでした。"
        onRetry={() => {
          void refetchActive();
          void refetchAcked();
        }}
      />
    );
  }
  if (activeLoading || ackedLoading || !activeData || !ackedData) {
    return <p className="text-sm text-gray-500">読み込み中...</p>;
  }

  // 発生中を先に、確認済みを後に並べる
  const alarms = [...activeData.alarms, ...ackedData.alarms];
  // 解消済み（直近 24 時間）。取れなくても、発生中の一覧は出す（失敗は黙って省く）
  const resolved = (resolvedData?.alarms ?? []).filter((alarm) => alarm.status === "resolved" && isWithinDay(alarm.resolvedAt ?? alarm.triggeredAt));
  const unacknowledgedIds = activeData.alarms.map((alarm) => alarm.id);

  return (
    <div className="flex h-full min-h-0 flex-col text-[13px]">
      {/* 上: 見出し・一覧（足りなければここだけスクロール）。下の「カーソルの時刻の値」と色の意味は、いつも見える */}
      <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex items-center gap-2 border-b px-2.5 py-1.5" style={{ borderColor: "var(--fe-line)" }}>
        <span className="flex-1 text-[11px] font-bold tracking-wider text-gray-500">警報・注意</span>
        <button
          type="button"
          onClick={() => setConfirmingAll(true)}
          disabled={unacknowledgedIds.length === 0 || ackAllMutation.isPending}
          className="rounded border border-gray-300 px-2 py-0.5 text-xs font-bold disabled:opacity-40"
        >
          すべて確認
        </button>
      </div>
      {confirmingAll && (
        <ConfirmDialog
          title="すべて確認"
          message={`発生中のアラーム ${unacknowledgedIds.length} 件を、全部「確認済み」にします。`}
          confirmLabel={`${unacknowledgedIds.length} 件を確認する`}
          confirmTone="primary"
          onConfirm={() => {
            setConfirmingAll(false);
            ackAllMutation.mutate(unacknowledgedIds);
          }}
          onCancel={() => setConfirmingAll(false)}
        />
      )}
      {ackError && (
        <p role="alert" className="px-2 py-1 text-xs text-red-600">
          {ackError}
        </p>
      )}
      {alarms.length === 0 && <p className="px-2 py-2 text-sm" style={{ color: "var(--fe-ok)" }}>現在アラームはありません</p>}
      {alarms.map((alarm) => {
        const sensor = sensors?.find((s) => s.id === alarm.sensorId);
        const isCritical = alarm.severity === "critical";
        const isAcknowledged = alarm.status === "acknowledged";
        const color = isCritical ? "var(--fe-red)" : "var(--fe-amb)";
        return (
          <AlarmRow
            key={alarm.id}
            label={`${sensor?.name ?? "センサー"} のアラーム`}
            onAck={isAcknowledged ? undefined : () => ackMutation.mutate(alarm.id)}
            style={{ borderColor: "var(--fe-line)", background: isCritical && !isAcknowledged ? "var(--fe-red-bg)" : undefined }}
          >
            {/* 印は色だけに頼らない: ▲＝重故障、●＝軽故障 */}
            <span className="font-num font-bold" style={{ color }} aria-hidden="true">
              {isCritical ? "▲" : "●"}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold" style={{ color }}>
                {sensor?.name ?? "センサー"}
              </p>
              <p className="font-num text-[11px] text-gray-500">
                {formatAlarmTime(alarm.triggeredAt)}&emsp;値: {formatSensorValue(alarm.value, sensor?.unit ?? "")} ({alarm.thresholdBreached === "max" ? "上限超え" : "下限割れ"})
                {isAcknowledged && "・確認済み（対応中）"}
              </p>
            </div>
            {isAcknowledged ? (
              <span className="rounded border border-gray-300 px-2 py-0.5 text-xs text-gray-500">確認済み</span>
            ) : (
              <button
                type="button"
                onClick={() => ackMutation.mutate(alarm.id)}
                disabled={ackMutation.isPending}
                className="rounded border px-2 py-1 text-xs font-bold disabled:opacity-50"
                style={{ borderColor: color, color }}
              >
                確認
              </button>
            )}
          </AlarmRow>
        );
      })}
      {resolved.length > 0 && (
        <>
          <p className="border-b px-2.5 py-1.5 text-[11px] font-bold tracking-wider text-gray-500" style={{ borderColor: "var(--fe-line)" }}>
            解消済み（24 時間）
          </p>
          {resolved.slice(0, RESOLVED_LIMIT).map((alarm) => {
            const sensor = sensors?.find((s) => s.id === alarm.sensorId);
            return (
              <div key={alarm.id} className="flex items-start gap-2.5 border-b px-2.5 py-1.5 text-gray-500" style={{ borderColor: "var(--fe-line)" }}>
                <span className="font-num" aria-hidden="true">
                  –
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate">
                    {sensor?.name ?? "センサー"} {alarm.thresholdBreached === "max" ? "上限超え" : "下限割れ"}
                  </p>
                  <p className="font-num text-[11px]">
                    {formatAlarmTime(alarm.triggeredAt)} — {formatAlarmTime(alarm.resolvedAt ?? alarm.triggeredAt)}
                  </p>
                </div>
              </div>
            );
          })}
        </>
      )}
      </div>
    </div>
  );
}

/** 24 時間以内か */
function isWithinDay(iso: string): boolean {
  return Date.now() - new Date(iso).getTime() <= 24 * 3_600_000;
}

/** 時刻の文字（今日なら時:分、それ以外は月/日 時:分。日本時間） */
function formatAlarmTime(iso: string): string {
  const date = new Date(iso);
  const hhmm = date.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", hour12: false });
  const sameDay = new Date().toDateString() === date.toDateString();
  return sameDay ? hhmm : `${date.getMonth() + 1}/${date.getDate()} ${hhmm}`;
}
