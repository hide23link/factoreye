/**
 * スマホ（狭い画面）の縦 1 列での、ウィジェットの並び順と高さ。
 * スマホの画面は格子をやめて、ウィジェットを読み順に並べる。サーバーが返す順（作った順）ではなく、置いた位置の順に積み、
 * 種類によって高さを変える（計器は低くするなど）。
 *
 * 【誰が使うか】スマホの画面（components/phone）と、ダッシュボード全体のリンクの画面（lib/dashboard-link.ts）。
 */
import type { Widget } from "../types";
import { graphSensorIds } from "./graph-config";

// スマホの縦 1 列で、ウィジェットに与える高さ（px）の基準。種類によっては、中身に合わせて変える（narrowHeightPx）
const NARROW_DEFAULT_HEIGHT = 320;
/** スマホで並べる順。置いた位置の順（上の段から、同じ段なら左から）。サーバーが返す順（作った順）にしない */
export function widgetsInReadingOrder(widgets: readonly Widget[]): Widget[] {
  return [...widgets].sort((a, b) => a.gridRow - b.gridRow || a.gridColumn - b.gridColumn);
}

/** スマホの縦 1 列での、ウィジェットの高さ。計器は低くし、状態の帯は行の数に合わせる */
export function narrowHeightPx(widget: Widget): number {
  if (widget.type === "TapeGauge") return 168;
  if (widget.type === "DeviceTree") return 200;
  // 推移: 選ぶ欄が 2〜3 行に折り返しても、グラフに 2 段（間隔と生産数）が入る高さ
  if (widget.type === "LineChart") return 480;
  // ラインモニター: 中身が縦に長い。低いと部品の中を何度もスクロールすることになる（幅 390px で、中身は約 1,400px）
  if (widget.type === "LineMonitor" || widget.type === "LineMonitorDetail") return 1460;
  // 状態の帯: スマホでは 1 行が「名前・帯・稼働率」の 3 段で約 68px。ほかに目盛り・凡例・注記など約 140px（実機で、4 行 = 約 393px を測った）
  if (widget.type === "StateTimeline") return 140 + 68 * Math.max(1, graphSensorIds(widget).length);
  return NARROW_DEFAULT_HEIGHT;
}


const AUTO_HEIGHT: ReadonlySet<string> = new Set(["LineMonitor", "LineMonitorDetail", "LineKpi", "LineFlow", "LineHistory", "LineMeasure", "LineList"]);

/** 縦 1 列で実際に使う高さ。ラインの部品は中身の行数で高さが変わるので、固定せず中身に合わせる（部品の中でスクロールさせない） */
export function narrowStyleHeight(widget: Widget): number | "auto" {
  return AUTO_HEIGHT.has(widget.type) ? "auto" : narrowHeightPx(widget);
}

/** スマホで並べ替えた順（dashboard.layoutConfig.phoneOrder ＝ 部品の ID の列）。並べ替えていなければ null */
export function phoneOrderOf(layoutConfig: Record<string, unknown> | undefined): string[] | null {
  const order = layoutConfig?.phoneOrder;
  return Array.isArray(order) ? order.filter((id): id is string => typeof id === "string") : null;
}

/**
 * スマホに出す順。並べ替えた順があればその順、無い部品（PC で足したものなど）は読み順で後ろ。消えた部品の ID は無視する。
 * PC の配置（gridRow・gridColumn）は変えない。
 */
export function widgetsInPhoneOrder(widgets: readonly Widget[], layoutConfig: Record<string, unknown> | undefined): Widget[] {
  const rank = new Map((phoneOrderOf(layoutConfig) ?? []).map((id, index) => [id, index]));
  // sort は同じ順位の並びを保つので、順位の無い部品どうしは読み順のまま
  return widgetsInReadingOrder(widgets).sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size));
}
