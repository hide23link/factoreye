/**
 * ふつうのグラフ・複数のグラフで、マウスを重ねた点の横に出す小さな札（「-52 dBm」と、その点の時刻）。
 * 全系列の値を並べる吹き出し（recharts の Tooltip）と、マウス位置の縦線に置き換えた（2026-12-22 承認）。
 *
 * - グラフ（LineChart など）の子に置く。マウスにいちばん近い 1 本の線の点だけを、横に札を出して示す
 * - マウス位置は PointerTracker（hooks/usePointerTracker.ts）から受け取る。動かすたびに、この部品だけが描き直される
 * - 複数の線のグラフでは、どの線か分かるよう、札に線の名前も添える（札の枠の色は線の色）
 * - recharts 3 は線・面を、置いた順ではなく重なり順（zIndex）で描くので、札は ZIndexLayer で最前面（label）に置く
 *
 * 【誰が使うか】SensorGraphWidget・MultiSensorComparisonWidget（リンクの画面でも使う）。
 * 【引数】tracker = マウス位置、series = 線ごとの点（plotted = 線が描かれる高さの値、shown = 札に出す値）、
 * spanMs = 表示範囲の長さ（時刻を秒まで出すか決める）、
 * bar = true（棒グラフ）なら、棒のどこに重ねても出す。
 */
import { useSyncExternalStore } from "react";
import { DefaultZIndexes, ZIndexLayer, usePlotArea, useXAxisScale, useYAxisScale } from "recharts";

import type { PointerTracker } from "../../hooks/usePointerTracker";
import { useCoarsePointer } from "../../hooks/useCoarsePointer";
import {
  HOVER_MAX_DX,
  HOVER_MAX_DY,
  pickHoveredPoint,
  placeLabel,
  type PxPoint,
} from "../../lib/point-label";
import { estimateTextWidth, formatCursorTime } from "../../lib/trend-stack";
import { formatTooltipValue } from "./graph-parts";

export interface PointSeries {
  name: string;
  color: string;
  unit: string;
  /** 2 つの縦軸のとき、この線が載る軸。1 つの軸なら undefined */
  yAxisId?: "left" | "right";
  /** time = 点の時刻（ミリ秒）、plotted = 線が描かれる高さの値、shown = 札に出す値（0〜100% にそろえたグラフでは換算前の値） */
  points: ReadonlyArray<{ time: number; plotted: number; shown: number }>;
}

const FONT_PX = 11;
const LINE_HEIGHT = 14;
const PADDING = 6;

export function PointValueLabel({
  tracker,
  series,
  spanMs,
  bar = false,
}: {
  tracker: PointerTracker;
  series: ReadonlyArray<PointSeries>;
  spanMs: number;
  bar?: boolean;
}) {
  const mouse = useSyncExternalStore(tracker.subscribe, tracker.getPosition);
  const xScale = useXAxisScale();
  // 縦軸は 1 つ（既定）か、左右の 2 つ。フックは毎回同じ数だけ呼ぶ
  const yScales = {
    default: useYAxisScale(),
    left: useYAxisScale("left"),
    right: useYAxisScale("right"),
  };
  const plot = usePlotArea();
  const coarse = useCoarsePointer();
  if (!mouse || !xScale || !plot) return null;

  // 線ごとに、点を px にする（縦軸の範囲の外・値が決まらない点は除く）
  const lines = series.map((item) => {
    const yScale = item.yAxisId ? yScales[item.yAxisId] : yScales.default;
    return item.points.flatMap((point) => {
      const x = xScale(point.time);
      const y = yScale?.(point.plotted);
      return typeof x === "number" &&
        typeof y === "number" &&
        Number.isFinite(x) &&
        Number.isFinite(y)
        ? [{ x, y, point }]
        : [];
    });
  });
  const picked = pickHoveredPoint(mouse, lines, {
    maxDx: HOVER_MAX_DX,
    // 指は線を正確に押せないので、縦の距離では消さない
    maxDy: coarse ? Infinity : HOVER_MAX_DY,
    ignoreY: bar,
  });
  if (!picked) return null;

  const item = series[picked.line];
  const { x, y, point } = lines[picked.line][picked.index];
  const dot: PxPoint = { x, y };
  const rows = [
    ...(series.length > 1 ? [item.name] : []),
    formatTooltipValue(point.shown, item.unit),
    formatCursorTime(point.time, spanMs),
  ];
  const width = Math.max(...rows.map((row) => estimateTextWidth(row, FONT_PX))) + PADDING * 2;
  const height = rows.length * LINE_HEIGHT + PADDING;
  const box = placeLabel(dot, { width, height }, plot);
  // 値の行（強調する行）は、線の名前を出すときは 2 行目、出さないときは 1 行目
  const valueRow = series.length > 1 ? 1 : 0;
  return (
    <ZIndexLayer zIndex={DefaultZIndexes.label}>
      <g data-testid="point-value-label" pointerEvents="none">
        <circle
          cx={x}
          cy={y}
          r={5}
          style={{ fill: "var(--fe-panel)", stroke: item.color }}
          strokeWidth={2}
        />
        <rect
          x={box.x}
          y={box.y}
          width={width}
          height={height}
          rx={3}
          style={{ fill: "var(--fe-panel)", stroke: item.color }}
          strokeWidth={1.5}
        />
        {rows.map((row, i) => (
          <text
            key={i}
            x={box.x + PADDING}
            y={box.y + PADDING / 2 + (i + 1) * LINE_HEIGHT - 3}
            fontSize={FONT_PX}
            fontWeight={i === valueRow ? 700 : 400}
            className="font-num"
            style={{ fill: i === valueRow ? "var(--fe-ink)" : "var(--fe-mut)" }}
          >
            {row}
          </text>
        ))}
      </g>
    </ZIndexLayer>
  );
}
