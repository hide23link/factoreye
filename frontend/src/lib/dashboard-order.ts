/**
 * ダッシュボードの並び順。順番は、各ダッシュボードの layoutConfig.order（0 始まり）に覚える
 * （サーバーに順番の項目は無いので、自由に使える layoutConfig に入れる。API は変えない）。
 *
 * 【誰が使うか】hooks/queries.ts（一覧を出すすべての画面の順番）と、設定の「ダッシュボードの管理」（並べ替え）。
 */
import type { Dashboard } from "../types";

function orderOf(dashboard: Dashboard): number {
  const order = dashboard.layoutConfig?.order;
  return typeof order === "number" ? order : Number.MAX_SAFE_INTEGER;
}

/** 覚えた順に並べる。順番の無いもの（新しく作ったもの）は、後ろにサーバーの順のまま */
export function sortDashboards(dashboards: Dashboard[]): Dashboard[] {
  return [...dashboards].sort((a, b) => orderOf(a) - orderOf(b));
}

/**
 * id のダッシュボードを toIndex 番目（自分を除いた並びで数える）へ移したときに、書き換えるものだけを返す。
 */
export function moveDashboard(dashboards: Dashboard[], id: string, toIndex: number): Pick<Dashboard, "id" | "layoutConfig">[] {
  const moving = dashboards.find((dashboard) => dashboard.id === id);
  if (!moving) return [];
  const next = dashboards.filter((dashboard) => dashboard.id !== id);
  next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, moving);
  if (next.every((dashboard, index) => dashboard === dashboards[index])) return [];
  return next
    .map((dashboard, index) => ({ id: dashboard.id, layoutConfig: { ...dashboard.layoutConfig, order: index }, changed: dashboard.layoutConfig?.order !== index }))
    .filter((update) => update.changed)
    .map(({ id: updatedId, layoutConfig }) => ({ id: updatedId, layoutConfig }));
}
