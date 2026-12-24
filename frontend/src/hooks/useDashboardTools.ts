/**
 * 部品を選ばずに使える道具: 今すぐ更新・すべて確認・リンク。
 *
 * 【誰が使うか】DashboardView（下の棚で押す、画面へ置く）。
 * 【引数】openLink = 「リンクを作る」の窓を開く。
 * 【戻り値】run = 道具を使う。pending = 確認待ちのアラーム（null なら窓を出さない）、confirm・cancel = 窓の答え。
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { acknowledgeAlarm, fetchAlarms } from "../lib/api";
import { describeActionError } from "../lib/errors";
import { isWidgetQueryKey } from "../lib/refresh-interval";
import type { ToolId } from "../lib/tray-payload";
import { useEditorStore } from "../store/useEditorStore";
import { useRefreshStore } from "../store/useRefreshStore";
import type { Alarm } from "../types";

export function useDashboardTools(openLink: () => void) {
  const queryClient = useQueryClient();
  const notify = (message: string) => useEditorStore.getState().showToast(message);

  const refresh = () => {
    useRefreshStore.getState().markManualRefresh();
    void queryClient.invalidateQueries({ predicate: (query) => isWidgetQueryKey(query.queryKey) });
    notify("今すぐ更新しました");
  };
  // 全部のアラームに効くので、件数を見せて確かめてから実行する
  const [pending, setPending] = useState<Alarm[] | null>(null);
  const fail = (error: unknown) => notify(describeActionError(error, "アラームの確認"));
  const askAcknowledge = async () => {
    try {
      const { alarms } = await fetchAlarms("active");
      if (alarms.length === 0) notify("確認していないアラームはありません");
      else setPending(alarms);
    } catch (error) {
      fail(error);
    }
  };
  const confirm = async () => {
    const alarms = pending ?? [];
    setPending(null);
    try {
      await Promise.all(alarms.map((alarm) => acknowledgeAlarm(alarm.id, "admin")));
      notify(`アラーム ${alarms.length} 件を確認しました`);
    } catch (error) {
      fail(error);
    }
    void queryClient.invalidateQueries({ queryKey: ["alarms"] });
  };

  const run = (tool: ToolId) => {
    if (tool === "link") openLink();
    else if (tool === "refresh") refresh();
    else if (tool === "acknowledge") void askAcknowledge();
  };
  return { run, pending, confirm, cancel: () => setPending(null) };
}
