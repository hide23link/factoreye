/**
 * 部品を選ばずに使える道具: 今すぐ更新・すべて確認・リンク。
 *
 * 【誰が使うか】DashboardView（下の棚で押す、画面へ置く）。
 * 【引数】openLink = 「リンクを作る」の窓を開く。
 */
import { useQueryClient } from "@tanstack/react-query";

import { acknowledgeAlarm, fetchAlarms } from "../lib/api";
import { describeActionError } from "../lib/errors";
import { isWidgetQueryKey } from "../lib/refresh-interval";
import type { ToolId } from "../lib/tray-payload";
import { useEditorStore } from "../store/useEditorStore";
import { useRefreshStore } from "../store/useRefreshStore";

export function useDashboardTools(openLink: () => void): (tool: ToolId) => void {
  const queryClient = useQueryClient();
  const notify = (message: string) => useEditorStore.getState().showToast(message);

  const refresh = () => {
    useRefreshStore.getState().markManualRefresh();
    void queryClient.invalidateQueries({ predicate: (query) => isWidgetQueryKey(query.queryKey) });
    notify("今すぐ更新しました");
  };
  const acknowledgeAll = async () => {
    try {
      const { alarms } = await fetchAlarms("active");
      await Promise.all(alarms.map((alarm) => acknowledgeAlarm(alarm.id, "admin")));
      notify(alarms.length > 0 ? `アラーム ${alarms.length} 件を確認しました` : "確認していないアラームはありません");
    } catch (error) {
      notify(describeActionError(error, "アラームの確認"));
    }
    void queryClient.invalidateQueries({ queryKey: ["alarms"] });
  };

  return (tool) => {
    if (tool === "link") openLink();
    else if (tool === "refresh") refresh();
    else if (tool === "acknowledge") void acknowledgeAll();
  };
}
