/**
 * ラインモニターの「間隔と生産数」。下流の地点の、表示期間の推移を、同じ時間の軸の 2 段で出す。
 * 上: 1 個ごとの間隔（上ほど早い）。基準との差を面で塗り、同じ判定が続く区間に秒数を書く。
 * 下: 30 秒ごとの生産数（濃い棒・左の目盛り）と、累計（うしろの薄い棒・右の目盛り）。
 * 停止の範囲は両方の段を赤く、通信なしの範囲は灰色に塗る（範囲は呼ぶ側が決める）。
 *
 * 【誰が使うか】LineMonitorWidget.tsx。
 */
import { useId, useRef } from "react";

import { useElementSize } from "../../hooks/useElementSize";
import { countUntil, cycleRuns, median, planCount, type CycleKind, type Point, type Range } from "../../lib/line-monitor";
import { formatChartTime } from "../../lib/time";

const BUCKET_MS = 30_000;
const HEIGHT = 660;
const LEFT = 40;
const RIGHT = 72;
/** 上の段（間隔）と下の段（生産数）の上端と下端 */
const CYCLE = { top: 22, bottom: 312 };
const COUNT = { top: 342, bottom: HEIGHT - 24 };

const KIND_COLOR: Record<CycleKind, string> = { fast: "#1668d6", ok: "#0c7a39", slow: "#d97706", verySlow: "#c01d3b" };

interface Props {
  /** 下流の地点の、間隔の受信（古い順） */
  cycles: Point[];
  /** 下流の地点の、通過数の受信（古い順） */
  counts: Point[];
  /** 計画を数え始める時刻 */
  start: number;
  base: number;
  from: number;
  now: number;
  stopSeconds: number;
  stops: Range[];
  offlineRanges: Range[];
}

export function LineTrend({ cycles, counts, start, base, from, now, stopSeconds, stops, offlineRanges }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const clip = useId();
  const { width: measured } = useElementSize(ref);
  const width = Math.max(320, measured || 800);
  const right = width - RIGHT;
  const x = (time: number) => LEFT + ((time - from) / (now - from)) * (right - LEFT);

  const step = now - from > 1_800_000 ? 600_000 : now - from > 600_000 ? 120_000 : 60_000;
  const ticks: number[] = [];
  for (let t = Math.ceil(from / step) * step; t <= now; t += step) ticks.push(t);
  // 幅が狭いときは、見出しを短くし、時刻の文字は重ならないように間引く
  const narrow = width < 480;
  const labelEvery = Math.max(1, Math.ceil(44 / (x(from + step) - LEFT)));

  // 上の段: 縦軸は 0〜基準の 2.4 倍。外れた値は端に寄せる
  const high = base * 2.4;
  const y = (value: number) => CYCLE.top + (Math.min(high, value) / high) * (CYCLE.bottom - CYCLE.top);
  const bands = [
    { low: 0, high: base * 0.9, color: KIND_COLOR.fast, name: "早い" },
    { low: base * 0.9, high: base * 1.1, color: KIND_COLOR.ok, name: "基準" },
    { low: base * 1.1, high: base * 2, color: KIND_COLOR.slow, name: "遅い" },
    { low: base * 2, high, color: KIND_COLOR.verySlow, name: "大幅な遅れ" },
  ];
  const cycleStep = Math.max(1, Math.ceil(high / 4));
  const runs = cycleRuns(cycles, base, stopSeconds).map((run) => ({ ...run, value: median(run.values) as number }));
  const latest = cycles.at(-1);

  // 下の段: 30 秒ごとの区切り（時刻の切りのよい所から。期間の左端で欠ける区切りは、少なく見えるので出さない）
  const plan = BUCKET_MS / (base * 1000);
  const buckets: { time: number; count: number; total: number; open: boolean }[] = [];
  for (let time = Math.ceil(from / BUCKET_MS) * BUCKET_MS; time < now; time += BUCKET_MS) {
    const total = countUntil(counts, Math.min(now, time + BUCKET_MS - 1));
    buckets.push({ time, count: total - countUntil(counts, time - 1), total, open: time + BUCKET_MS > now });
  }
  const total = countUntil(counts, now);
  const countHigh = Math.ceil((Math.max(plan, ...buckets.map((b) => b.count)) * 1.25) / 4) * 4;
  const totalHigh = Math.ceil((total + 5) / 40) * 40;
  const bottom = COUNT.bottom;
  const size = COUNT.bottom - COUNT.top;
  const yCount = (value: number) => bottom - (value / countHigh) * size;
  const yTotal = (value: number) => bottom - (value / totalHigh) * size;

  const frame = (area: { top: number; bottom: number }, title: string) => (
    <>
      <text x={LEFT} y={area.top - 8} fontSize={13} fontWeight={700} fill="#0d2150">
        {title}
      </text>
      <rect x={LEFT} y={area.top} width={right - LEFT} height={area.bottom - area.top} fill="#fff" stroke="#9cc0ea" />
      {stops.map((s) => (
        <rect key={s.from} x={x(Math.max(from, s.from))} y={area.top} width={Math.max(0, x(s.to) - x(Math.max(from, s.from)))} height={area.bottom - area.top} fill="#dc2645" opacity={0.12} />
      ))}
      {offlineRanges.map((s) => (
        <rect key={s.from} x={x(Math.max(from, s.from))} y={area.top} width={Math.max(0, x(s.to) - x(Math.max(from, s.from)))} height={area.bottom - area.top} fill="#64748b" opacity={0.2} />
      ))}
      {ticks.map((t) => (
        <line key={t} x1={x(t)} x2={x(t)} y1={area.top} y2={area.bottom} stroke="#d5e5f7" />
      ))}
    </>
  );
  const tag = (top: number, label: string, color: string) => (
    <>
      <rect x={right + 4} y={top - 10} width={RIGHT - 6} height={20} rx={4} fill={color} />
      <text x={right + RIGHT / 2 + 1} y={top + 4.5} fontSize={13} fontWeight={700} fill="#fff" textAnchor="middle">
        {label}
      </text>
    </>
  );

  return (
    <div ref={ref}>
      <svg viewBox={`0 0 ${width} ${HEIGHT}`} className="block w-full tabular-nums" role="img" aria-label="間隔と生産数の推移">
        <clipPath id={clip}>
          <rect x={LEFT} y={0} width={right - LEFT} height={HEIGHT} />
        </clipPath>

        {frame(CYCLE, "間隔（秒）　上ほど早い　／　赤＝停止　灰＝通信なし")}
        {bands.map((band) => (
          <g key={band.name}>
            <rect x={LEFT} y={y(band.low)} width={right - LEFT} height={y(band.high) - y(band.low)} fill={band.color} opacity={band.name === "基準" ? 0.16 : 0.05} />
            <text x={right + 6} y={(y(band.low) + y(band.high)) / 2 + 4} fontSize={11} fontWeight={700} fill={band.color}>
              {band.name}
            </text>
          </g>
        ))}
        {Array.from({ length: Math.floor(high / cycleStep) + 1 }, (_, i) => i * cycleStep).map((v) => (
          <g key={v}>
            <line x1={LEFT} x2={right} y1={y(v)} y2={y(v)} stroke="#d5e5f7" />
            <text x={LEFT - 6} y={y(v) + 4} fontSize={12} textAnchor="end" fill="#0d2150">
              {v}
            </text>
          </g>
        ))}
        <line x1={LEFT} x2={right} y1={y(base)} y2={y(base)} stroke="#0c7a39" strokeWidth={2} />
        <text x={LEFT + 4} y={y(base) - 4} fontSize={12} fontWeight={700} fill="#0c7a39">
          基準 {base.toFixed(1)}秒
        </text>
        <g clipPath={`url(#${clip})`}>
          {runs.map((run, i) => {
            const color = KIND_COLOR[run.kind];
            return (
              <g key={`${run.from}-${i}`}>
                <rect x={x(run.from)} y={Math.min(y(run.value), y(base))} width={Math.max(1, x(run.to) - x(run.from))} height={Math.abs(y(run.value) - y(base))} fill={color} opacity={0.32} />
                {run.joined && i > 0 && <line x1={x(run.from)} x2={x(run.from)} y1={y(runs[i - 1].value)} y2={y(run.value)} stroke="#5b6f94" strokeWidth={1.5} />}
                <line x1={x(run.from)} x2={x(run.to)} y1={y(run.value)} y2={y(run.value)} stroke={color} strokeWidth={5} />
              </g>
            );
          })}
        </g>
        {/* 区間の秒数は、幅がある区間だけに書く */}
        {runs.map((run, i) => {
          const a = Math.max(LEFT, x(run.from));
          const b = Math.min(right, x(run.to));
          return (
            b - a >= 26 && (
              <text key={`${run.from}-${i}`} x={(a + b) / 2} y={run.value < base || y(run.value) + 19 > CYCLE.bottom ? y(run.value) - 7 : y(run.value) + 17} fontSize={13} fontWeight={800} textAnchor="middle" fill={KIND_COLOR[run.kind]}>
                {run.value.toFixed(1)}
              </text>
            )
          );
        })}
        {stops.map((s) => {
          const a = Math.max(LEFT, x(s.from));
          const b = Math.min(right, x(s.to));
          return (
            b - a > 90 && (
              <text key={s.from} x={(a + b) / 2} y={(CYCLE.top + CYCLE.bottom) / 2 + 28} fontSize={22} fontWeight={800} textAnchor="middle" fill="#c01d3b">
                停止 {s.to - s.from < 60_000 ? `${Math.round((s.to - s.from) / 1000)}秒` : `${Math.round((s.to - s.from) / 60_000)}分`}
                {s.from === from && "以上"}
              </text>
            )
          );
        })}
        {offlineRanges.map((s) => {
          const a = Math.max(LEFT, x(s.from));
          const b = Math.min(right, x(s.to));
          return (
            b - a > 90 && (
              <text key={s.from} x={(a + b) / 2} y={(CYCLE.top + CYCLE.bottom) / 2 + 28} fontSize={22} fontWeight={800} textAnchor="middle" fill="#475569">
                通信なし
              </text>
            )
          );
        })}
        {latest && tag(y(latest.value), `${latest.value.toFixed(1)}秒`, KIND_COLOR[runs[runs.length - 1].kind])}

        {frame(COUNT, narrow ? "生産数（個）　濃＝30秒ごと／薄＝累計" : "生産数（個）　濃い棒＝30秒ごと（左）／薄い棒＝累計（右）／破線＝30秒の計画")}
        {[0, 1, 2, 3, 4].map((i) => {
          const top = bottom - (i / 4) * size;
          return (
            <g key={i} fontSize={12}>
              <line x1={LEFT} x2={right} y1={top} y2={top} stroke="#d5e5f7" />
              <text x={LEFT - 6} y={top + 4} textAnchor="end" fill="#0d2150">
                {(countHigh * i) / 4}
              </text>
              <text x={right + 6} y={top + 4} fill="#4a6fa8">
                {(totalHigh * i) / 4}
              </text>
            </g>
          );
        })}
        <g clipPath={`url(#${clip})`}>
          {buckets.map((b) => (
            <rect key={b.time} x={x(b.time) + 0.5} y={yTotal(b.total)} width={Math.max(1, x(b.time + BUCKET_MS) - x(b.time) - 1)} height={bottom - yTotal(b.total)} fill="#bcd6f5" />
          ))}
          {buckets.map((b) => {
            const full = x(b.time + BUCKET_MS) - x(b.time);
            const bar = Math.max(1, full * 0.6);
            const left = x(b.time) + (full - bar) / 2;
            return (
              <g key={b.time}>
                <rect x={left} y={yCount(b.count)} width={bar} height={bottom - yCount(b.count)} rx={1} fill={b.open ? "#5b9be8" : b.count >= Math.floor(plan) ? "#11a34a" : "#d97706"} />
                {b.count > 0 && full > 8 && left >= LEFT && left + bar <= right && (
                  <text x={left + bar / 2} y={yCount(b.count) - 4} fontSize={10} fontWeight={700} textAnchor="middle" fill="#0d2150">
                    {b.count}
                  </text>
                )}
              </g>
            );
          })}
        </g>
        <line x1={LEFT} x2={right} y1={yCount(plan)} y2={yCount(plan)} stroke="#b45309" strokeWidth={2} strokeDasharray="7 5" />
        {tag(yTotal(total), `累計 ${Math.round(total)}`, "#10346e")}
        <text x={right - 8} y={COUNT.top + 16} fontSize={13} fontWeight={700} textAnchor="end" fill="#0d2150">
          {!narrow && `累計 ${Math.round(total)}個 ／ `}累計の計画 {planCount(start, base, now)}個
        </text>

        {ticks.map(
          (t, i) =>
            i % labelEvery === 0 &&
            x(t) > LEFT + 16 &&
            x(t) < right - 16 && (
              <text key={t} x={x(t)} y={HEIGHT - 7} fontSize={12} textAnchor="middle" fill="#0d2150">
                {formatChartTime(t, false).slice(0, 5)}
              </text>
            ),
        )}
        <line x1={x(now)} x2={x(now)} y1={CYCLE.top} y2={COUNT.bottom} stroke="#dc2645" strokeWidth={1.5} />
      </svg>
    </div>
  );
}
