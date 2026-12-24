/**
 * 推移のグラフ（間隔と生産数・測定値）に共通の部品: 時刻の目盛りと、自分の目盛りを持つ重ね線。
 *
 * 【誰が使うか】同じフォルダの LineTrendChart.tsx と LineValueChart.tsx。
 */
import { AXIS_WIDTH, JOIN_MS, type Series } from "../../lib/line-chart";
import { formatValue } from "../../lib/line-items";
import { formatChartTime } from "../../lib/time";
import { TEXT } from "./line-style";

/** 重ね線と、線ごとの最大・最小の目盛り（左から axisLeft、AXIS_WIDTH ずつ） */
export function OwnScaleLines({ list, x, top, height, axisLeft, step }: { list: Series[]; x: (time: number) => number; top: number; height: number; axisLeft: number; step: number }) {
  return list.map((series, index) => {
    const values = series.points.map((p) => p.value);
    if (values.length === 0) return null;
    const low = Math.min(...values);
    const high = Math.max(...values);
    const pad = (high - low) * 0.1 || 1;
    const y = (v: number) => top + ((high + pad - v) / (high - low + pad * 2)) * height;
    const axis = axisLeft + index * AXIS_WIDTH + 2;
    return (
      <g key={series.id} data-testid="line-overlay">
        {series.points.slice(1).map((p, i) => {
          const before = series.points[i];
          if (p.time - before.time > Math.max(step * 3000, JOIN_MS)) return null;
          return <line key={p.time} x1={x(before.time)} y1={y(before.value)} x2={x(p.time)} y2={y(p.value)} stroke={series.color} strokeWidth={p.bad ? 4 : 1.8} strokeDasharray={series.dashed ? "4 3" : undefined} />;
        })}
        <text x={axis} y={top + 10} {...TEXT} fill={series.color}>
          {formatValue(high)}
        </text>
        <text x={axis} y={top + height - 2} {...TEXT} fill={series.color}>
          {formatValue(low)}
        </text>
      </g>
    );
  });
}

export function TimeTicks({ from, now, x, spanMs, plot, left, right, y }: { from: number; now: number; x: (time: number) => number; spanMs: number; plot: number; left: number; right: number; y: number }) {
  const step = [60, 300, 600, 900, 1800, 3600, 7200, 14400, 21600, 43200].map((s) => s * 1000).find((s) => (s / spanMs) * plot >= 52) ?? 86_400_000;
  const ticks: number[] = [];
  for (let t = Math.ceil(from / step) * step; t <= now; t += step) if (x(t) > left + 14 && x(t) < right - 14) ticks.push(t);
  return ticks.map((t) => (
    <text key={t} x={x(t)} y={y} textAnchor="middle" {...TEXT}>
      {formatChartTime(t, false).slice(0, 5)}
    </text>
  ));
}
