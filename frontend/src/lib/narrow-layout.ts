/**
 * スマホ（狭い画面）の縦 1 列での、ウィジェットの並び順と高さ。
 * 狭い画面は格子をやめて、ウィジェットを縦に積む。サーバーが返す順（作った順）ではなく、置いた位置の順に積み、
 * 種類によって高さを変える（計器は低くするなど）。
 *
 * 【誰が使うか】スマホの画面（components/phone）と、components/DashboardView.tsx（isNarrow のとき）。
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

/** スマホの縦 1 列の、1 つのまとまり。pair が true のときは、2 列に並べる（計器が続くとき） */
export interface NarrowGroup {
  pair: boolean;
  widgets: Widget[];
}

/**
 * 並んだウィジェットを、スマホの表示のまとまりに分ける。計器（TapeGauge）が 2 つ続くところは、2 列に並べる。
 * 1 つだけ（前後が計器でない）の計器は、1 列のまま。奇数個のときは、最後の 1 つが 1 列になる。
 * 例: [計器, 計器, グラフ, 計器] → [{ pair: true, [計器, 計器] }, { pair: false, [グラフ] }, { pair: false, [計器] }]
 */
export function groupNarrowWidgets(widgets: readonly Widget[]): NarrowGroup[] {
  const groups: NarrowGroup[] = [];
  for (let i = 0; i < widgets.length; i++) {
    const widget = widgets[i];
    const next = widgets[i + 1];
    if (widget.type === "TapeGauge" && next?.type === "TapeGauge") {
      groups.push({ pair: true, widgets: [widget, next] });
      i++;
    } else {
      groups.push({ pair: false, widgets: [widget] });
    }
  }
  return groups;
}

/** PC の格子の列数 */
const GRID_COLUMNS = 12;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 置いた部品の上に積んだときの行（PC の格子は、部品を上へ詰めて表示する） */
function topAt(placed: readonly Box[], x: number, w: number): number {
  return Math.max(0, ...placed.filter((box) => box.x < x + w && x < box.x + box.w).map((box) => box.y + box.h));
}

const readsAfter = (box: Box, previous: Box | undefined) => !previous || box.y > previous.y || (box.y === previous.y && box.x > previous.x);

/**
 * スマホで並べ替えた順（orderedIds）になるように、格子の位置を作り直す。返すのは格子の座標（0 始まり）。
 * 幅と高さは変えない。順に、次のどれかの列へ上詰めで置く:
 * 1. その順番に元々あった部品の列（同じ大きさどうしの入れ替えは、位置がそのまま入れ替わる）
 * 2. 1 つ前より後に読まれる列のうち、いちばん上の列
 * 3. 1 つ前と同じ列（必ず下になる）
 * 上詰めの結果をそのまま保存するので、PC の画面でも同じ読み順になり、すき間や重なりはできない。
 */
export function reorderedLayout(widgets: readonly Widget[], orderedIds: readonly string[]): (Box & { i: string })[] {
  const current = widgetsInReadingOrder(widgets);
  const placed: (Box & { i: string })[] = [];
  orderedIds.forEach((id, index) => {
    const widget = widgets.find((w) => w.id === id);
    if (!widget) return;
    const w = Math.min(widget.gridWidth, GRID_COLUMNS);
    const lastColumn = GRID_COLUMNS - w;
    const previous = placed.at(-1);
    const at = (x: number) => ({ i: id, x, y: topAt(placed, x, w), w, h: widget.gridHeight });
    const slot = at(Math.min(current[index].gridColumn - 1, lastColumn));
    const free = Array.from({ length: lastColumn + 1 }, (_, x) => at(x))
      .filter((box) => readsAfter(box, previous))
      .sort((a, b) => a.y - b.y || a.x - b.x)[0];
    placed.push(readsAfter(slot, previous) ? slot : (free ?? at(Math.min(previous?.x ?? 0, lastColumn))));
  });
  return placed;
}
