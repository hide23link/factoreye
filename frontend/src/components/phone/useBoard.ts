/**
 * 今の画面（ダッシュボード）と、部品の操作・センサーやラインの一覧。
 *
 * 【誰が使うか】スマホの部品の画面・足す画面・並び替え。
 */
import { useDashboard, useLineConfig, useSensors } from "../../hooks/queries";
import { useWidgetActions } from "../../hooks/useWidgetActions";
import { useUiStore } from "../../store/useUiStore";
import type { DashboardDetail } from "../../types";

// 画面が無い間に actions を作るための空の画面（操作は呼ばれない）
const NONE: DashboardDetail = { id: "", name: "", description: null, layoutConfig: {}, widgets: [], createdAt: "", updatedAt: "" };

export function useBoard() {
  const dashboardId = useUiStore((s) => s.selectedDashboardId);
  const { data: dashboard } = useDashboard(dashboardId);
  const actions = useWidgetActions(dashboard ?? NONE);
  const { data: sensors } = useSensors();
  const { data: lineConfig } = useLineConfig();
  return { dashboard, actions, sensors, lines: lineConfig?.definition.lines };
}
