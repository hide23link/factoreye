/**
 * ダッシュボードの名前・説明の保存。
 *
 * 【誰が使うか】components/editor/DashboardNameFields と、スマホの画面の「名前と説明」。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { updateDashboard } from "../lib/api";

export function useSaveDashboard(dashboardId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (change: { name?: string; description?: string }) => updateDashboard(dashboardId, change),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["dashboard", dashboardId] });
      void queryClient.invalidateQueries({ queryKey: ["dashboards"] });
    },
  });
}
