/**
 * 外部連携（Webhook）の送り先の追加・送る／止める・削除。
 *
 * 【誰が使うか】設定の「外部連携」（PC とスマホ）。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { createWebhookSubscription, deleteWebhookSubscription, updateWebhookSubscription } from "../lib/api";
import { describeActionError, describeWebhookError } from "../lib/errors";
import type { WebhookEventType, WebhookSubscription } from "../types";

/** 送り先を足す操作。欄からの追加と、きっかけの札を箱へ運ぶ追加の両方で使う */
export function useCreateWebhook(onDone: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { eventType: WebhookEventType; url: string }) => createWebhookSubscription(data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["webhook-subscriptions"] });
      onDone();
    },
  });
}

/** 1 件の送る／止める・削除・URL の直し */
export function useWebhookActions(webhook: WebhookSubscription) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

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
  const changeUrl = useMutation({
    mutationFn: (url: string) => updateWebhookSubscription(webhook.id, { url }),
    onSuccess: done,
    onError: (e: Error) => setError(describeWebhookError(e, "送り先の URL の保存")),
  });
  return { toggle, remove, changeUrl, error, setError };
}
