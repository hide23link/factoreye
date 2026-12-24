/**
 * 測定値の推移のグラフ。上限・下限の線（センサーのアラームしきい値）を引き、範囲は緑の帯、外れた所は赤い線にする。
 * ほかの測定値と号機の間隔を重ねられる（右に、線ごとの目盛り）。指す（触れる）と、その時刻の値を出す。
 *
 * 【誰が使うか】components/line/LineChartWidget.tsx。
 */
import { useRef } from "react";

import type { LineData } from "../../hooks/useLineData";
import { useElementSize } from "../../hooks/useElementSize";
import { AXIS_WIDTH, JOIN_MS, binSeconds, binsOf, intervalSeries, isOutside, seriesAt, valueBins, valueSeries } from "../../lib/line-chart";
import { formatValue, type ItemView } from "../../lib/line-items";
import { placeName } from "../../lib/line-definition";
import type { StationView } from "../../lib/line-state";
import { shiftAt } from "../../lib/shifts";
import { formatChartTime } from "../../lib/time";
import type { Shift } from "../../types";
import { OwnScaleLines, TimeTicks } from "./chart-parts";
import { TEXT } from "./line-style";
import { usePointedTime } from "./usePointedTime";

const LEFT = 38;
const RIGHT = 8;
interface Props {
  data: LineData;
  item: ItemView;
  name: string;
  over: { view: StationView; color: string }[];
  values: { item: ItemView; name: string; color: string }[];
  spanMs: number;
  shifts: Shift[];
}

export function LineValueChart({ data, item, name, over, values, spanMs, shifts }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const size = useElementSize(ref);
  const W = Math.max(200, size.width || 600);
  const H = Math.max(120, size.height || 320);
  const { now, width } = data;
  const from = now - spanMs;
  const right = RIGHT + (over.length + values.length) * AXIS_WIDTH;
  const pw = W - LEFT - right;
  const x = (time: number) => LEFT + ((Math.max(from, Math.min(now, time)) - from) / spanMs) * pw;
  const { pointed, handlers } = usePointedTime({ from, now, spanMs, width: W, left: LEFT, plot: pw });

  const step = Math.max(width, Math.ceil(spanMs / 1000 / (pw / 3)));
  const bins = valueBins(item, from, now, step);
  const main = valueSeries(item, name, "#1668d6", from, now, step);
  const series = [
    ...values.map((v) => valueSeries(v.item, v.name, v.color, from, now, step)),
    ...over.map(({ view, color }) => {
      const interval = binSeconds(view.base, width, spanMs, pw);
      const list = binsOf([view], from, now, interval, (time) => shiftAt(shifts, time).start);
      return intervalSeries(list, view.station.id, `${placeName(view.stage, view.station)}の間隔`, color, interval);
    }),
  ];

  const all = [...bins.flatMap((b) => [b.min, b.max]), ...[item.lo, item.hi].filter((v): v is number => v !== null)];
  const low = all.length > 0 ? Math.min(...all) : 0;
  const high = all.length > 0 ? Math.max(...all) : 1;
  const pad = (high - low) * 0.15 || 1;
  const top = 18;
  const height = H - top - 18;
  const y = (v: number) => top + ((high + pad - v) / (high - low + pad * 2)) * height;
  const limits = [
    { value: item.hi, label: "上限" },
    { value: item.lo, label: "下限" },
  ].flatMap(({ value, label }) => (value === null ? [] : [{ value, label }]));
  const current = item.value === null ? "—" : `${formatValue(item.value)}${item.unit}`;

  return (
    <div ref={ref} className="relative min-h-[7.5rem] flex-1 overflow-hidden rounded-lg border border-[#9cc0ea] bg-[#fff]">
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full cursor-crosshair touch-pan-y tabular-nums" role="img" aria-label="測定値の推移" {...handlers}>
        <text x={4} y={12} {...TEXT} fontWeight={700}>
          {W < 300 ? "" : `${name} `}今 {current}
        </text>
        <rect x={LEFT} y={top} width={pw} height={height} fill="#fff" stroke="#9cc0ea" />
        {limits.length > 0 && <rect x={LEFT} y={y(item.hi ?? high + pad)} width={pw} height={Math.max(0, y(item.lo ?? low - pad) - y(item.hi ?? high + pad))} fill="#0c7a39" opacity={0.1} />}
        {limits.map(({ value, label }) => (
          <g key={label}>
            <line x1={LEFT} x2={LEFT + pw} y1={y(value)} y2={y(value)} stroke="#c01d3b" strokeDasharray="5 4" />
            <text x={LEFT + pw - 4} y={y(value) - 3} textAnchor="end" {...TEXT} fill="#c01d3b">
              {label} {formatValue(value)}
            </text>
          </g>
        ))}
        {all.length > 0 &&
          [low, high].map((v, i) => (
            <text key={i} x={LEFT - 3} y={y(v) + 4} textAnchor="end" {...TEXT}>
              {formatValue(v)}
            </text>
          ))}
        {bins.slice(1).map((b, i) => {
          const before = bins[i];
          if (b.time - before.time > Math.max(step * 3000, JOIN_MS)) return null;
          return <line key={b.time} x1={x(before.time)} y1={y(before.avg)} x2={x(b.time)} y2={y(b.avg)} stroke={isOutside(item, b) ? "#c01d3b" : "#1668d6"} strokeWidth={2.5} />;
        })}
        <OwnScaleLines list={series} x={x} top={top} height={height} axisLeft={W - right} step={step} />
        <TimeTicks from={from} now={now} x={x} spanMs={spanMs} plot={pw} left={LEFT} right={LEFT + pw} y={H - 4} />
        {pointed !== null && <line x1={x(pointed)} x2={x(pointed)} y1={top} y2={top + height} stroke="#10346e" />}
      </svg>
      {pointed !== null && (
        <div className={`pointer-events-none absolute top-5 max-w-[70%] rounded border border-[#9cc0ea] bg-[#fff]/95 px-2 py-1 text-xs tabular-nums shadow ${x(pointed) > W / 2 ? "left-10" : "right-1"}`} data-testid="line-readout">
          <p className="font-bold">{formatChartTime(pointed, false)}</p>
          {[main, ...series].map((line) => (
            <p key={line.id} style={{ color: line.color }}>
              {line.name} {seriesAt(line, pointed, step)}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
