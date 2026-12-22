/**
 * ふつうのグラフ・複数のグラフで、マウスを重ねた点の横に出す「値の札」の計算（画面に描かない部分）。
 *
 * 【誰が使うか】components/widgets/PointValueLabel.tsx（描く）。計算だけをここに分けて、試験しやすくしている。
 * 【座標】すべて、グラフの SVG の左上を原点にした px。
 */

export interface PxPoint {
  x: number;
  y: number;
}

/** 重ねた点を選ぶときの許容範囲（px）。横は点の間隔が広いグラフでも拾えるよう、縦は線から離れたら出さないように決める */
export const HOVER_MAX_DX = 40;
export const HOVER_MAX_DY = 28;

/**
 * マウスにいちばん近い点を 1 つ選ぶ（線ごとの点の並び lines から。線は 1 本でも複数でもよい）。
 * 各線で、マウスと横（x）がいちばん近い点を取り、その点の縦（y）がマウスに近い線を選ぶ。
 * 横に離れすぎ（maxDx 超え）・縦に離れすぎ（maxDy 超え）なら、出さない（null）。
 * ignoreY = true（棒グラフ）は、縦の距離を見ず、横がいちばん近い点を選ぶ（棒は、棒の中のどこに重ねても出したいため）。
 * 例: pickHoveredPoint({ x: 100, y: 50 }, [[{ x: 98, y: 52 }], [{ x: 99, y: 90 }]], { maxDx: 40, maxDy: 28 }) → { line: 0, index: 0 }
 */
export function pickHoveredPoint(
  mouse: PxPoint,
  lines: ReadonlyArray<ReadonlyArray<PxPoint>>,
  options: { maxDx: number; maxDy: number; ignoreY?: boolean },
): { line: number; index: number } | null {
  let best: { line: number; index: number } | null = null;
  let bestScore = Infinity;
  lines.forEach((points, line) => {
    let index = -1;
    let dx = Infinity;
    points.forEach((point, i) => {
      const distance = Math.abs(point.x - mouse.x);
      if (distance < dx) {
        dx = distance;
        index = i;
      }
    });
    if (index < 0 || dx > options.maxDx) return;
    const dy = Math.abs(points[index].y - mouse.y);
    if (!options.ignoreY && dy > options.maxDy) return;
    const score = options.ignoreY ? dx : dy;
    if (score < bestScore) {
      bestScore = score;
      best = { line, index };
    }
  });
  return best;
}

/**
 * 札を置く左上の位置。点の右に置き、右にはみ出すなら左に置く。上下は、グラフの中に収める。
 * 例: placeLabel({ x: 300, y: 80 }, { width: 90, height: 30 }, { x: 50, y: 10, width: 300, height: 200 }) → 点の左（x = 200）
 */
export function placeLabel(
  point: PxPoint,
  size: { width: number; height: number },
  plot: { x: number; y: number; width: number; height: number },
  gap = 10,
): PxPoint {
  const right = point.x + gap;
  const fitsRight = right + size.width <= plot.x + plot.width;
  const x = Math.max(plot.x, fitsRight ? right : point.x - gap - size.width);
  const y = Math.min(Math.max(point.y - size.height / 2, plot.y), Math.max(plot.y, plot.y + plot.height - size.height));
  return { x, y };
}
