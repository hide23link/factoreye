/**
 * 通知（Discord）の設定の下書きと保存。保存を押すまで送らない（入力の途中で通知先が変わらないように）。
 *
 * 【誰が使うか】設定の「通知」（PC とスマホ）。【引数】data = サーバーの今の設定。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { updateNotificationSettings } from "../lib/api";
import { describeNotificationError } from "../lib/errors";
import type { NotificationSettings } from "../types";

export function useNotificationForm(data: NotificationSettings | undefined) {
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

  return {
    webhookUrlCritical, setWebhookUrlCritical, webhookUrlWarning, setWebhookUrlWarning, enabled, setEnabled,
    repeatEnabled, setRepeatEnabled, repeatIntervalMinutes, setRepeatIntervalMinutes, error, saved, saveMutation,
  };
}
