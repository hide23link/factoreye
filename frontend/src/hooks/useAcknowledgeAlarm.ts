/**
 * アラームを「確認済み」にする操作。済んだら、アラームの一覧を取り直す。
 *
 * 【誰が使うか】アラームの記録（AlarmRecordsPanel）と、全体監視（OverviewPage）。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { acknowledgeAlarm } from "../lib/api";
import { describeActionError } from "../lib/errors";

export function useAcknowledgeAlarm() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    // まとめて確認は 1 件ずつ送る（まとめて送る API が無い）
    mutationFn: async (alarmIds: string[]) => {
      for (const id of alarmIds) await acknowledgeAlarm(id, "admin");
    },
    // 途中で失敗しても、済んだ分は画面に反映する
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["alarms"] }),
  });
  return {
    acknowledge: (alarmIds: string[]) => mutation.mutate(alarmIds),
    pending: mutation.isPending,
    error: mutation.isError ? describeActionError(mutation.error, "アラームの確認") : null,
  };
}
