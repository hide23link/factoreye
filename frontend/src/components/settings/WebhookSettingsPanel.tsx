/**
 * 外部連携（Webhook）の設定パネル。送り先 1 件ずつの箱に、きっかけ（イベント）と「止める・送る」を出す。
 *
 * 操作: 棚の「新しい送り先」を置く（押すだけでも可）と URL の欄が開く。「きっかけ」を送り先の箱へ運ぶと、
 * 同じ URL にそのきっかけを足す。箱の帯を下の片付けへ運ぶ（または「削除」）と、確認してから消す。
 * サーバーは「きっかけ 1 つ × URL 1 つ」を 1 件として持つので、箱も 1 件ずつになる。
 * 送信先の URL は、バックエンドで安全性（https・公開アドレス）を検査される。
 *
 * 【誰が使うか】SettingsPage.tsx が、選んだタブのときだけ出す。引数（props）はない。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useWebhookSubscriptions } from "../../hooks/queries";
import { createWebhookSubscription, deleteWebhookSubscription, updateWebhookSubscription } from "../../lib/api";
import { describeActionError, describeWebhookError } from "../../lib/errors";
import { useDropTarget } from "../../lib/grab/use-drop-target";
import { useGrabSource } from "../../lib/grab/use-grab-source";
import type { WebhookEventType, WebhookSubscription } from "../../types";
import { ConfirmDialog } from "../ConfirmDialog";
import { ErrorNotice } from "../ErrorNotice";
import { Chip } from "../grab/Chip";
import { SlideSwitch } from "../grab/SlideSwitch";
import { Tray, TrayRow } from "../grab/Tray";

// きっかけ（イベントの種類）ごとの、画面に出す説明
const EVENT_LABELS: Record<WebhookEventType, string> = {
  "reading.received": "センサー値を受信するたび",
  "alarm.triggered": "アラームが発生するたび",
};
const EVENT_TYPES = Object.keys(EVENT_LABELS) as WebhookEventType[];

const EVENT_KIND = "hookEvent";
const NEW_KIND = "newHook";

/** 送り先を足す操作。欄からの追加と、きっかけの札を箱へ運ぶ追加の両方で使う */
function useCreateWebhook(onDone: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { eventType: WebhookEventType; url: string }) => createWebhookSubscription(data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["webhook-subscriptions"] });
      onDone();
    },
  });
}

/** 送り先 1 件の箱 */
function WebhookBox({ webhook, all }: { webhook: WebhookSubscription; all: WebhookSubscription[] }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [isConfirmingDelete, setConfirmingDelete] = useState(false);

  const done = () => {
    void queryClient.invalidateQueries({ queryKey: ["webhook-subscriptions"] });
    setError(null);
  };
  const toggle = useMutation({
    mutationFn: () => updateWebhookSubscription(webhook.id, { enabled: !webhook.enabled }),
    onSuccess: done,
    onError: (e: Error) => setError(describeWebhookError(e, "Webhook の切り替え")),
  });
  const remove = useMutation({
    mutationFn: () => deleteWebhookSubscription(webhook.id),
    onSuccess: done,
    onError: (e: Error) => setError(describeActionError(e, "Webhookの削除")),
  });
  const add = useCreateWebhook(() => setError(null));

  const drop = useDropTarget({
    accepts: (payload) => {
      if (payload.kind !== EVENT_KIND) return false;
      const exists = all.some((other) => other.url === webhook.url && other.eventType === payload.id);
      return exists ? "この送り先には、もうそのきっかけがあります" : true;
    },
    onDrop: (payload) =>
      add.mutate(
        { eventType: payload.id as WebhookEventType, url: webhook.url },
        { onError: (e: Error) => setError(describeWebhookError(e, "Webhook の追加")) },
      ),
  });
  const grab = useGrabSource({
    payload: { kind: "webhook", id: webhook.id, label: webhook.url },
    onRemove: () => setConfirmingDelete(true),
  });

  return (
    <li {...drop.props} className={`overflow-hidden rounded-xl border border-gray-200 bg-white ${drop.className}`}>
      <div {...grab.props} className="flex min-h-10 cursor-grab items-center gap-2 border-b border-gray-200 px-3 text-sm font-semibold text-gray-900">
        <span aria-hidden="true">⠿</span>
        <span className="truncate" title={webhook.url}>
          {webhook.url}
        </span>
      </div>
      <div className="flex flex-col items-start gap-2 px-3 py-2">
        <span className="text-xs text-gray-500">次のときに送る</span>
        <span className="rounded-xl border-2 border-blue-600 bg-blue-50 px-3 py-1.5 text-sm font-semibold">{EVENT_LABELS[webhook.eventType]}</span>
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <SlideSwitch
            label={`${webhook.url} へ送るか`}
            value={webhook.enabled}
            options={[
              { value: false, label: "止める" },
              { value: true, label: "送る" },
            ]}
            disabled={toggle.isPending}
            onChange={() => toggle.mutate()}
          />
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            disabled={remove.isPending}
            className="min-h-10 rounded px-2 text-sm text-gray-500 hover:text-red-600"
          >
            削除
          </button>
        </div>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>
      {isConfirmingDelete && (
        <ConfirmDialog
          title="Webhookを削除"
          message={`このWebhook（${webhook.url}）を削除しますか？再登録にはURLの入力が必要です。`}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={() => {
            setConfirmingDelete(false);
            remove.mutate();
          }}
        />
      )}
    </li>
  );
}

/** 送り先を足す欄（きっかけと URL） */
function AddWebhookForm({ initialEvent, onClose }: { initialEvent: WebhookEventType; onClose: () => void }) {
  const [eventType, setEventType] = useState(initialEvent);
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const create = useCreateWebhook(onClose);

  return (
    <form
      aria-label="新しい送り先"
      className="flex flex-col items-start gap-2 rounded-xl border-2 border-dashed border-blue-600 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!url.trim()) {
          setError("URLを入力してください");
          return;
        }
        create.mutate({ eventType, url }, { onError: (err: Error) => setError(describeWebhookError(err, "Webhook の追加")) });
      }}
    >
      <SlideSwitch label="きっかけ" value={eventType} options={EVENT_TYPES.map((value) => ({ value, label: EVENT_LABELS[value] }))} onChange={setEventType} />
      <label className="w-full text-sm">
        Webhook URL
        <input
          type="url"
          value={url}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- 利用者が札を置いて開いた欄なので、続けて入力できるようにする
          autoFocus
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://hooks.zapier.com/..."
          className="mt-1 block min-h-11 w-full rounded border border-gray-300 px-2 text-sm"
        />
      </label>
      <div className="flex gap-2">
        <button type="submit" disabled={create.isPending} className="min-h-10 rounded bg-blue-600 px-4 text-sm text-white hover:bg-blue-700 disabled:opacity-50">
          追加
        </button>
        <button type="button" onClick={onClose} className="min-h-10 rounded border border-gray-300 px-3 text-sm">
          やめる
        </button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </form>
  );
}

/** 一覧と棚 */
function WebhookBoard({ webhooks }: { webhooks: WebhookSubscription[] }) {
  // 追加の欄を開いているときは、そのきっかけ。閉じているときは null
  const [adding, setAdding] = useState<WebhookEventType | null>(null);
  const drop = useDropTarget({
    accepts: (payload) => payload.kind === NEW_KIND || payload.kind === EVENT_KIND,
    onDrop: (payload) => setAdding(payload.kind === EVENT_KIND ? (payload.id as WebhookEventType) : "reading.received"),
  });

  return (
    <div className="flex flex-col gap-3">
      <div {...drop.props} className={`flex min-h-32 flex-col gap-3 rounded-xl ${drop.className}`}>
        {webhooks.length === 0 && !adding && <p className="text-sm text-gray-500">送り先がまだありません。棚の「新しい送り先」をここへ置いてください。</p>}
        <ul aria-label="送り先の一覧" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {webhooks.map((webhook) => (
            <WebhookBox key={webhook.id} webhook={webhook} all={webhooks} />
          ))}
        </ul>
        {adding && <AddWebhookForm key={adding} initialEvent={adding} onClose={() => setAdding(null)} />}
      </div>
      <Tray>
        <TrayRow title="きっかけ">
          {EVENT_TYPES.map((value) => (
            <Chip key={value} payload={{ kind: EVENT_KIND, id: value, label: EVENT_LABELS[value] }} />
          ))}
        </TrayRow>
        <TrayRow title="棚">
          <Chip payload={{ kind: NEW_KIND, id: NEW_KIND, label: "新しい送り先" }} onTap={() => setAdding("reading.received")} />
        </TrayRow>
      </Tray>
    </div>
  );
}

/** 外部連携の設定パネル */
export function WebhookSettingsPanel() {
  const { data: webhooks, isLoading, isError, refetch } = useWebhookSubscriptions();

  return (
    <div>
      <h2 className="mb-1 text-lg font-bold text-gray-900">外部連携</h2>
      <p className="mb-4 text-xs text-gray-500">
        Zapier・Make・n8n等のノーコード自動化サービスで受け口（Webhook URL）を作り、ここに貼り付けるだけで連携できます。コードを書く必要はありません。センサー値の受信・アラームの発生をきっかけに、指定したURLへ通知を送ります。
      </p>
      {isLoading && <p className="text-sm text-gray-500">読み込み中...</p>}
      {!isLoading && !webhooks && isError && <ErrorNotice message="Webhookの一覧を取得できませんでした。" onRetry={() => void refetch()} />}
      {!isLoading && !(isError && !webhooks) && <WebhookBoard webhooks={webhooks ?? []} />}
    </div>
  );
}
