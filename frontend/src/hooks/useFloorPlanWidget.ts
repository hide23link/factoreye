import { useQueries } from "@tanstack/react-query";

import { fetchDashboard } from "../lib/api";
import type { Widget } from "../types";
import { useDashboards } from "./queries";

/**
 * 配置図のウィジェット（どれかのダッシュボードに置いたもの）。無ければ null。
 * 配置は、ウィジェットの設定として保存されているので、ここでは、その最初の 1 つを探して出す。
 * ダッシュボードの中身は、すでに開いて取っていれば、その取得を使う（キーが同じ）。ここでは取り直し続けない。
 *
 * 【誰が使うか】全体監視（OverviewPage と phone/WatchPages）。
 */
export function useFloorPlanWidget(): { widget: Widget | null; loading: boolean } {
  const { data: dashboards } = useDashboards();
  const details = useQueries({
    queries: (dashboards ?? []).map((dashboard) => ({
      queryKey: ["dashboard", dashboard.id],
      queryFn: () => fetchDashboard(dashboard.id),
      staleTime: 60_000,
    })),
  });
  // すべての詳細が取れるまで、配置図を選ばない（1 つずつ取れるので、先に取れた後ろの配置図が採用され、のちに入れ替わるのを防ぐ）
  const loading = dashboards === undefined || details.some((detail) => detail.isLoading);
  if (loading) return { widget: null, loading: true };
  for (const detail of details) {
    const found = detail.data?.widgets.find((widget) => widget.type === "FloorPlan");
    if (found) return { widget: found, loading: false };
  }
  return { widget: null, loading: false };
}
