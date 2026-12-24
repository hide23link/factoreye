/**
 * 「間隔と生産数の推移」のグラフ。上の段が間隔（上ほど早い。基準の幅を緑の帯に）、下の段が区切りごとの生産数（濃い棒）と
 * 累計（うしろの薄い棒。直ごとに 0 から）・計画（破線）。停止は赤、通信なしは灰色に塗る（休憩と直の外は塗らない）。ほかの号機の間隔を重ねられる。
 * 測定値を重ねると、右に目盛りを出す。指す（触れる）と、その時刻の値を出す。大きさは、置いた枠に合わせる。
 *
 * 【誰が使うか】components/line/LineChartWidget.tsx。
 */
import { useRef } from "react";

import type { LineData } from "../../hooks/useLineData";
import { useElementSize } from "../../hooks/useElementSize";
import { excludeRanges } from "../../lib/line-monitor";
import { shiftAt, workSeconds } from "../../lib/shifts";
import { AXIS_WIDTH, binSeconds, binsOf, seriesAt, valueSeries, type Bin } from "../../lib/line-chart";
import { formatSeconds, troubleRanges, type StationView } from "../../lib/line-state";
import { placeName } from "../../lib/line-definition";
import type { ItemView } from "../../lib/line-items";
import { formatChartTime } from "../../lib/time";
import type { Line, Shift } from "../../types";
import { OwnScaleLines, TimeTicks } from "./chart-parts";
import { TEXT } from "./line-style";
import { usePointedTime } from "./usePointedTime";

const LEFT = 34;
const RIGHT = 6;

interface Props {
  line: Line;
  data: LineData;
  /** 見る対象（1 つの号機、または出口の並列の号機） */
  views: StationView[];
  over: { view: StationView; color: string }[];
  /** 重ねる測定値 */
  values: { item: ItemView; name: string; color: string }[];
  spanMs: number;
  shifts: Shift[];
}

export function LineTrendChart({ line, data, views, over, values, spanMs, shifts }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const size = useElementSize(ref);
  const W = Math.max(200, size.width || 600);
  const H = Math.max(120, size.height || 320);
  const { now, width } = data;
  const from = now - spanMs;
  const right = RIGHT + values.length * AXIS_WIDTH;
  const pw = W - LEFT - right;
  const { pointed, handlers } = usePointedTime({ from, now, spanMs, width: W, left: LEFT, plot: pw });
  const x = (time: number) => LEFT + ((Math.max(from, Math.min(now, time)) - from) / spanMs) * pw;

  // 並列の出口は、速度の合計の逆数が基準
  const rate = views.reduce((sum, v) => sum + 1 / v.base, 0);
  const base = rate > 0 ? 1 / rate : line.baseSeconds;
  const step = binSeconds(base, width, spanMs, pw);
  const shiftStartOf = (time: number) => shiftAt(shifts, time).start;
  const bins = binsOf(views, from, now, step, shiftStartOf);
  const overBins = over.map(({ view }) => binsOf([view], from, now, step, shiftStartOf));
  const valueStep = Math.max(width, Math.ceil(spanMs / 1000 / (pw / 3)));
  const series = values.map(({ item, name, color }) => valueSeries(item, name, color, from, now, valueStep));
  const { off } = data.work;

  const two = H >= 220;
  const t1 = 16;
  const h1 = two ? Math.round((H - 50) * 0.55) : H - 34;
  const t2 = t1 + h1 + 16;
  const h2 = H - t2 - 16;
  const max = base * 2.6;
  const y = (value: number) => t1 + (Math.min(max, value) / max) * h1;
  const tolerance = line.tolerancePercent / 100;
  const colorOf = (value: number) => (value > base * (1 + tolerance) ? "#b45309" : value < base * (1 - tolerance) ? "#1668d6" : "#0c7a39");

  // 停止と通信なしは、対象の全部がそうだった時間を塗る代わりに、号機ごとの範囲を重ねて塗る（薄い色なので重なりが分かる）
  const ranges = views.map((view) => {
    const found = troubleRanges({
      passTimes: view.signals.passes.map((p) => p.time),
      receipts: view.signals.receipts,
      periodic: view.periodic,
      limit: view.limit,
      offlineSeconds: line.offlineSeconds,
      from: view.signals.passes.find((p) => p.time >= from)?.time ?? (view.state === "stop" || view.state === "offline" ? from : null),
      confirmedAt: view.periodic && view.lastSeen !== null ? Math.min(now, view.lastSeen) : now,
      now,
      off,
    });
    return { offlineRanges: found.offlineRanges, stops: [...excludeRanges(found.stops, view.signalStops), ...excludeRanges(view.signalStops, found.offlineRanges)] };
  });
  const shade = (top: number, height: number) => (
    <g opacity={0.14}>
      {ranges.flatMap((r, i) => [
        ...excludeRanges(r.stops, off).map((s) => <rect key={`s${i}-${s.from}`} x={x(s.from)} y={top} width={Math.max(1, x(s.to) - x(s.from))} height={height} fill="#c01d3b" />),
        ...excludeRanges(r.offlineRanges, off).map((s) => <rect key={`o${i}-${s.from}`} x={x(s.from)} y={top} width={Math.max(1, x(s.to) - x(s.from))} height={height} fill="#475569" />),
      ])}
    </g>
  );

  const segment = (bin: Bin) => [x(bin.time), x(bin.time + step * 1000)] as const;
  const stepLines = (list: Bin[], color: (value: number) => string, dash?: string) =>
    list.map((bin, i) => {
      if (bin.interval === null) return null;
      const [a, b] = segment(bin);
      const before = list[i - 1]?.interval;
      return (
        <g key={bin.time}>
          {before != null && <line x1={a} x2={a} y1={y(before)} y2={y(bin.interval)} stroke="#7c8fb3" strokeWidth={1} strokeDasharray={dash} />}
          <line x1={a} x2={b} y1={y(bin.interval)} y2={y(bin.interval)} stroke={color(bin.interval)} strokeWidth={dash ? 2 : 3} strokeDasharray={dash} />
        </g>
      );
    });

  const plan = views.reduce((sum, v) => sum + (step / v.base) * v.station.perSignal, 0);
  const countHigh = Math.ceil(Math.max(1, plan, ...bins.map((b) => b.count)) * 1.3);
  const total = bins.at(-1)?.total ?? 0;
  const totalHigh = Math.max(1, ...bins.map((b) => b.total)) * 1.1;
  const yCount = (value: number) => t2 + h2 - (value / countHigh) * h2;
  const yTotal = (value: number) => t2 + h2 - (value / totalHigh) * h2;

  const index = pointed === null ? -1 : bins.findIndex((b) => pointed >= b.time && pointed < b.time + step * 1000);
  const stepName = step >= 60 ? `${step / 60}分` : `${step}秒`;

  return (
    <div ref={ref} className="relative min-h-[7.5rem] flex-1 overflow-hidden rounded-lg border border-[#9cc0ea] bg-[#fff]">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="absolute inset-0 h-full w-full cursor-crosshair touch-pan-y tabular-nums"
        role="img"
        aria-label="間隔と生産数の推移"
        {...handlers}
      >
        <text x={LEFT} y={11} {...TEXT} fontWeight={700}>
          {W < 300 ? "間隔（秒）" : "間隔（秒・上ほど早い）"} 赤＝停止 灰＝通信なし
        </text>
        <rect x={LEFT} y={t1} width={pw} height={h1} fill="#fff" stroke="#9cc0ea" />
        <rect x={LEFT} y={y(base * (1 - tolerance))} width={pw} height={y(base * (1 + tolerance)) - y(base * (1 - tolerance))} fill="#0c7a39" opacity={0.14} />
        {shade(t1, h1)}
        {[0, base, base * 2].map((v) => (
          <text key={v} x={LEFT - 3} y={y(v) + (v === 0 ? 9 : 4)} textAnchor="end" {...TEXT}>
            {v >= 600 ? `${Math.round(v / 60)}分` : Number(v.toFixed(v < 10 ? 1 : 0))}
          </text>
        ))}
        <line x1={LEFT} x2={W - right} y1={y(base)} y2={y(base)} stroke="#0c7a39" strokeWidth={1.5} />
        {overBins.map((list, i) => (
          <g key={over[i].view.station.id}>{stepLines(list, () => over[i].color, "4 3")}</g>
        ))}
        {stepLines(bins, colorOf)}
        <OwnScaleLines list={series} x={x} top={t1} height={h1} axisLeft={W - right} step={valueStep} />
        {two && (
          <>
            <text x={LEFT} y={t2 - 4} {...TEXT} fontWeight={700}>
              生産数（{stepName}ごと）累計 {total.toLocaleString("ja-JP")}個
            </text>
            <rect x={LEFT} y={t2} width={pw} height={h2} fill="#fff" stroke="#9cc0ea" />
            {shade(t2, h2)}
            {bins.map((b) => {
              const [a, z] = segment(b);
              return <rect key={b.time} x={a} y={yTotal(b.total)} width={Math.max(0, z - a - 0.5)} height={t2 + h2 - yTotal(b.total)} fill="#c3dbf7" />;
            })}
            {bins.map((b) => {
              const [a, z] = segment(b);
              const color = b.time + step * 1000 > now ? "#5b9be8" : b.count >= Math.floor(((plan * workSeconds(b.time, b.time + step * 1000, off)) / step) * (1 - tolerance)) ? "#0c7a39" : "#d97706";
              return <rect key={b.time} x={a + (z - a) * 0.2} y={yCount(b.count)} width={Math.max(0, (z - a) * 0.6)} height={t2 + h2 - yCount(b.count)} fill={color} />;
            })}
            <line x1={LEFT} x2={W - right} y1={yCount(plan)} y2={yCount(plan)} stroke="#b45309" strokeWidth={1.5} strokeDasharray="6 4" />
            {[0, countHigh].map((v) => (
              <text key={v} x={LEFT - 3} y={yCount(v) + (v ? 9 : 0)} textAnchor="end" {...TEXT}>
                {v}
              </text>
            ))}
          </>
        )}
        <TimeTicks from={from} now={now} x={x} spanMs={spanMs} plot={pw} left={LEFT} right={W - right} y={H - 4} />
        {pointed !== null && <line x1={x(pointed)} x2={x(pointed)} y1={t1} y2={two ? t2 + h2 : t1 + h1} stroke="#10346e" />}
      </svg>
      {index >= 0 && pointed !== null && (
        <div className={`pointer-events-none absolute top-4 max-w-[70%] rounded border border-[#9cc0ea] bg-[#fff]/95 px-2 py-1 text-xs tabular-nums shadow ${x(pointed) > W / 2 ? "left-9" : "right-1"}`} data-testid="line-readout">
          <p className="font-bold">{formatChartTime(pointed, false)}</p>
          <p>間隔 {formatSeconds(bins[index].interval)}</p>
          <p>
            生産 {bins[index].count}個（{stepName}間）
          </p>
          <p>累計 {bins[index].total.toLocaleString("ja-JP")}個</p>
          {over.map(({ view, color }, i) => (
            <p key={view.station.id} style={{ color }}>
              {placeName(view.stage, view.station)} {formatSeconds(overBins[i][index]?.interval ?? null)}
            </p>
          ))}
          {series.map((line) => (
            <p key={line.id} style={{ color: line.color }}>
              {line.name} {seriesAt(line, pointed, valueStep)}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
