/**
 * Discord 通知の設定パネル。
 * 「知らせない・知らせる」の切り替えと、重故障・軽故障の 2 つの枠。枠へ棚の「Discord」を置くと URL の欄が開き、
 * 重故障の枠へ「繰り返し知らせる」を置くと、再通知の間隔のつまみが付く。
 * 編集した内容は「保存」を押すまでサーバーには送らない（入力の途中で通知先が変わらないように）。
 *
 * 【誰が使うか】SettingsPage.tsx が、選んだタブのときだけ出す。引数（props）はない。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { useNotificationSettings } from "../../hooks/queries";
import { updateNotificationSettings } from "../../lib/api";
import { describeNotificationError } from "../../lib/errors";
import { useDropTarget } from "../../lib/grab/use-drop-target";
import type { Point } from "../../lib/grab/pointer";
import type { NotificationSettings } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { Chip } from "../grab/Chip";
import { Dial } from "../grab/Dial";
import { SlideSwitch } from "../grab/SlideSwitch";
import { useTextPopup } from "../grab/TextPopup";
import { Tray, TrayRow } from "../grab/Tray";

const DISCORD_KIND = "discord";
const REPEAT_KIND = "repeatNotice";

type Level = "critical" | "warning";

const LEVELS: Record<Level, { title: string; color: string }> = {
  critical: { title: "■ 重故障のとき", color: "text-red-600" },
  warning: { title: "▲ 軽故障のとき", color: "text-amber-600" },
};

/** 重さごとの枠。Discord の札を受け取り、付いた札を押すと URL を直せる */
function LevelBox({
  level,
  url,
  onChange,
  repeat,
}: {
  level: Level;
  url: string;
  onChange: (url: string) => void;
  /** 繰り返しの通知（重故障の枠だけ）。無ければ受け取らない */
  repeat?: { enabled: boolean; minutes: number; setEnabled: (enabled: boolean) => void; setMinutes: (minutes: number) => void };
}) {
  const { title, color } = LEVELS[level];
  const { ask, popup } = useTextPopup();
  const editUrl = (point: Point) => ask({ label: `${title.slice(2)}の Discord Webhook URL`, value: url, point, onDone: onChange });
  const drop = useDropTarget({
    accepts: (payload) => {
      if (payload.kind === DISCORD_KIND) return true;
      if (payload.kind !== REPEAT_KIND) return false;
      return repeat ? true : "繰り返しは、重故障だけに付きます";
    },
    onDrop: (payload, { point }) => {
      if (payload.kind === REPEAT_KIND) repeat?.setEnabled(true);
      else editUrl(point);
    },
  });
  const centerOf = (element: EventTarget) => {
    const box = (element as Element).getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top };
  };

  return (
    <section {...drop.props} aria-label={title.slice(2)} className={`flex flex-col gap-2 rounded-xl border border-gray-200 p-3 ${drop.className}`}>
      <h3 className={`text-sm font-bold ${color}`}>{title}</h3>
      <div data-grab-own className="flex min-h-14 flex-wrap items-center gap-2 rounded-xl border-2 border-dashed border-gray-300 p-2 text-sm text-gray-500">
        {url ? (
          <Chip
            attached
            payload={{ kind: "discordUrl", id: level, label: `Discord: ${url}` }}
            onTap={(event) => editUrl(centerOf(event.currentTarget))}
            onDragOut={() => onChange("")}
            onRemove={() => onChange("")}
          />
        ) : (
          "Discord の札をここへ"
        )}
      </div>
      {repeat?.enabled && (
        <div data-grab-own className="flex flex-wrap items-center gap-2">
          <Chip
            attached
            payload={{ kind: "repeatOn", id: level, label: "繰り返し知らせる" }}
            onDragOut={() => repeat.setEnabled(false)}
            onRemove={() => repeat.setEnabled(false)}
          />
          <Dial label="再通知の間隔" unit="分" min={1} value={repeat.minutes} onChange={(minutes) => repeat.setMinutes(minutes ?? repeat.minutes)} />
        </div>
      )}
      {popup}
    </section>
  );
}

/** 読み込んだ設定を直して、まとめて保存する */
function NotificationForm({ data }: { data: NotificationSettings | undefined }) {
  const queryClient = useQueryClient();
  const [webhookUrlCritical, setWebhookUrlCritical] = useState("");
  const [webhookUrlWarning, setWebhookUrlWarning] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [repeatEnabled, setRepeatEnabled] = useState(false);
  const [repeatIntervalMinutes, setRepeatIntervalMinutes] = useState(30);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // サーバーから取得できたら初期値として反映する（以後はこの画面の編集を優先）
  useEffect(() => {
    if (!data) return;
    setWebhookUrlCritical(data.discordWebhookUrlCritical);
    setWebhookUrlWarning(data.discordWebhookUrlWarning);
    setEnabled(data.enabled);
    setRepeatEnabled(data.criticalRepeatEnabled);
    setRepeatIntervalMinutes(data.criticalRepeatIntervalMinutes);
  }, [data]);

  // 保存: まとめてサーバーへ送る。成功したら「保存しました」を2秒出す
  const saveMutation = useMutation({
    mutationFn: () =>
      updateNotificationSettings({
        discordWebhookUrlCritical: webhookUrlCritical,
        discordWebhookUrlWarning: webhookUrlWarning,
        enabled,
        criticalRepeatEnabled: repeatEnabled,
        criticalRepeatIntervalMinutes: repeatIntervalMinutes,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notification-settings"] });
      setError(null);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    },
    onError: (e: Error) => setError(describeNotificationError(e)),
  });

  return (
    <div className="flex flex-col gap-3">
      <SlideSwitch
        label="通知"
        value={enabled}
        options={[
          { value: false, label: "知らせない" },
          { value: true, label: "知らせる" },
        ]}
        onChange={setEnabled}
      />
      <div className={`grid grid-cols-1 gap-3 md:grid-cols-2 ${enabled ? "" : "opacity-60"}`}>
        <LevelBox
          level="critical"
          url={webhookUrlCritical}
          onChange={setWebhookUrlCritical}
          repeat={{ enabled: repeatEnabled, minutes: repeatIntervalMinutes, setEnabled: setRepeatEnabled, setMinutes: setRepeatIntervalMinutes }}
        />
        <LevelBox level="warning" url={webhookUrlWarning} onChange={setWebhookUrlWarning} />
      </div>
      <p className="text-xs text-gray-500">
        Discordサーバーの「連携サービス」→「ウェブフック」で作成したURLを指定します。同じチャンネルに送る場合は両方に同じURLを指定してください。
      </p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => saveMutation.mutate()}
          disabled={saveMutation.isPending}
          className="min-h-11 rounded bg-blue-600 px-5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          保存
        </button>
        {saved && <span className="text-xs text-green-600">保存しました</span>}
      </div>
      <Tray>
        <TrayRow title="棚">
          <Chip payload={{ kind: DISCORD_KIND, id: DISCORD_KIND, label: "Discord" }} />
          <Chip payload={{ kind: REPEAT_KIND, id: REPEAT_KIND, label: "繰り返し知らせる" }} sub="重故障が続くとき" />
        </TrayRow>
      </Tray>
    </div>
  );
}

/** 通知設定パネル */
export function NotificationSettingsPanel() {
  const { data, isLoading, isError, refetch } = useNotificationSettings();

  return (
    <div>
      <h2 className="mb-3 text-lg font-bold text-gray-900">通知</h2>
      <p className="mb-4 text-sm text-gray-500">
        アラーム発生時にDiscordへ通知します。重故障と軽故障を別々のチャンネル（Webhook URL）に送り分けられます。重故障は通常送信（通知音・プッシュあり）、軽故障はサイレント送信（チャンネルには表示されるが通知音・プッシュ無し）になります。
      </p>
      {isLoading && <p className="text-sm text-gray-500">読み込み中...</p>}
      {!isLoading && !data && isError && <ErrorNotice message="通知設定を取得できませんでした。" onRetry={() => void refetch()} />}
      {!isLoading && !(isError && !data) && <NotificationForm data={data} />}
    </div>
  );
}
