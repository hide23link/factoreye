/**
 * ダッシュボードの名前の変更・並べ替え・削除。
 *
 * 【誰が使うか】設定の「ダッシュボードの管理」と、スマホの画面。
 * 【引数】dashboards = 今の一覧（同じ名前の確認と、並べ替えに使う）。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { deleteDashboard, fetchDashboards, updateDashboard } from "../lib/api";
import { moveDashboard } from "../lib/dashboard-order";
import { describeActionError } from "../lib/errors";
import { useUiStore } from "../store/useUiStore";
import type { Dashboard } from "../types";

export function useDashboardActions(dashboards: Dashboard[]) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["dashboards"] });
  const failed = (action: string) => (err: Error) => setError(describeActionError(err, action));

  const rename = useMutation({
    mutationFn: (v: { id: string; name: string }) => updateDashboard(v.id, { name: v.name }),
    onSuccess: (_data, v) => {
      setError(null);
      void refresh();
      void queryClient.invalidateQueries({ queryKey: ["dashboard", v.id] });
    },
    onError: failed("名前の変更"),
  });
  const reorder = useMutation({
    scope: { id: "dashboard-order" },
    mutationFn: async (updates: Pick<Dashboard, "id" | "layoutConfig">[]) => {
      const fresh = await fetchDashboards();
      for (const update of updates) {
        const layoutConfig = { ...fresh.find((d) => d.id === update.id)?.layoutConfig, order: update.layoutConfig.order };
        await updateDashboard(update.id, { layoutConfig });
      }
    },
    onMutate: (updates) => {
      queryClient.setQueryData<Dashboard[]>(["dashboards"], (list) =>
        list?.map((d) => ({ ...d, layoutConfig: updates.find((u) => u.id === d.id)?.layoutConfig ?? d.layoutConfig })),
      );
    },
    onSuccess: () => setError(null),
    onError: failed("並べ替え"),
    onSettled: () => void refresh(),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteDashboard(id),
    // 一覧を取り直し終えてから、選びを外す（古い一覧のまま、消したダッシュボードを開き直さないため）
    onSuccess: async (_data, id) => {
      setError(null);
      await refresh();
      // selectDashboard は画面が切り替わるので使わない（設定の画面に残る）
      if (useUiStore.getState().selectedDashboardId === id) useUiStore.setState({ selectedDashboardId: null });
    },
    onError: failed("ダッシュボードの削除"),
  });

  return {
    error,
    remove,
    /** 保存できた（変える必要が無かった）ら true */
    renameTo: (dashboard: Dashboard, name: string): Promise<boolean> => {
      if (!name || name === dashboard.name) return Promise.resolve(true);
      if (dashboards.some((other) => other.name === name)) {
        setError("同じ名前のダッシュボードがあります。別の名前にしてください。");
        return Promise.resolve(false);
      }
      return rename.mutateAsync({ id: dashboard.id, name }).then(
        () => true,
        () => false,
      );
    },
    moveTo: (id: string, index: number) => {
      const updates = moveDashboard(dashboards, id, index);
      if (updates.length > 0) reorder.mutate(updates);
    },
  };
}
