/**
 * 壁掛け表示で、前後のダッシュボードへ移る（端まで行くと反対の端へ）。
 *
 * 【誰が使うか】KioskBar（前・次）と DashboardView（横に払う）。
 */
import { useUiStore } from "../store/useUiStore";
import { useDashboards } from "./queries";

/** 前後のダッシュボードへ移る（壁掛け表示は続ける） */
export function useDashboardStep(dashboardId: string): (step: 1 | -1) => void {
  const switchDashboard = useUiStore((s) => s.switchDashboard);
  const { data } = useDashboards();
  return (step) => {
    const list = data ?? [];
    if (list.length < 2) return;
    const index = list.findIndex((d) => d.id === dashboardId);
    switchDashboard(list[(Math.max(index, 0) + step + list.length) % list.length].id);
  };
}
