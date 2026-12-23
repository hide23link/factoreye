/**
 * ラインモニターの生産数トレンド。直近 90 秒を流し続け、1 個通るたびに線が 1 段上がる。
 * 計画（基準の間隔で 1 個ずつ）と下流の地点との差を塗る（遅れは橙、進みは緑）。
 *
 * 【誰が使うか】LineMonitorWidget.tsx。
 */
import { useRef } from "react";

import { useElementSize } from "../../hooks/useElementSize";
import { countUntil, planCount, shortName, type Point } from "../../lib/line-monitor";
import { formatChartTime } from "../../lib/time";

const SPAN_MS = 90_000;
const HEIGHT = 230;
const LEFT = 40;
const RIGHT = 74;
const TOP = 14;
const BOTTOM = 24;
/** 通った直後に輪を出す時間 */
const RING_MS = 6_000;
const PLAN_COLOR = "#d97706";

export interface TrendSeries {
  name: string;
  color: string;
  counts: Point[];
}

interface Props {
  /** 流れる順（最後が下流。塗りと太線に使う） */
  series: TrendSeries[];
  /** 計画を数え始める時刻 */
  start: number;
  base: number;
  now: number;
}

export function LineTrend({ series, start, base, now }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const { width: measured } = useElementSize(ref);
  const width = Math.max(300, measured || 700);
  const from = now - SPAN_MS;

  const lines = series.map((s) => ({ ...s, now: countUntil(s.counts, now), times: s.counts.filter((p) => p.value > 0 && p.time > from && p.time <= now).map((p) => p.time) }));
  const main = lines[lines.length - 1];
  const planTimes: number[] = [];
  for (let i = planCount(start, base, from); start + i * base * 1000 <= now; i++) planTimes.push(start + i * base * 1000);
  const planNow = planCount(start, base, now);

  const lowest = Math.min(planCount(start, base, from), ...series.map((s) => countUntil(s.counts, from)));
  const highest = Math.max(planNow, ...lines.map((l) => l.now));
  const low = Math.max(0, lowest - 1);
  const high = highest + 2;
  const x = (time: number) => LEFT + ((time - from) / SPAN_MS) * (width - LEFT - RIGHT);
  const y = (value: number) => TOP + ((high - value) / (high - low)) * (HEIGHT - TOP - BOTTOM);
  const grid = Math.max(1, Math.ceil((high - low) / 8));

  /** 階段の形の頂点。通った瞬間に上がる */
  const steps = (at: (time: number) => number, times: number[]) => {
    let value = at(from);
    const points = [`${x(from)},${y(value)}`];
    for (const time of times) {
      points.push(`${x(time)},${y(value)}`);
      value = at(time);
      points.push(`${x(time)},${y(value)}`);
    }
    points.push(`${x(now)},${y(value)}`);
    return points;
  };
  const plan = steps((t) => planCount(start, base, t), planTimes);
  const mainSteps = steps((t) => countUntil(main.counts, t), main.times);
  const behind = countUntil(main.counts, now) < planNow;

  // 右端の今の値。重ならないように上下へ離す
  let previous = -Infinity;
  const tags = [{ name: "計画", value: planNow, color: PLAN_COLOR }, ...lines.map((l) => ({ name: l.name, value: l.now, color: l.color }))]
    .sort((a, b) => b.value - a.value)
    .map((tag) => {
      previous = Math.max(y(tag.value), previous + 21);
      return { ...tag, top: previous - 10 };
    });
  const ticks: number[] = [];
  for (let t = Math.ceil(from / 15_000) * 15_000; t <= now; t += 15_000) ticks.push(t);

  return (
    <div ref={ref}>
      <svg viewBox={`0 0 ${width} ${HEIGHT}`} className="block w-full tabular-nums" role="img" aria-label="生産数の推移（直近90秒）">
        <rect x={LEFT} y={TOP} width={width - LEFT - RIGHT} height={HEIGHT - TOP - BOTTOM} fill="#fff" stroke="#9cc0ea" />
        {Array.from({ length: Math.floor(high / grid) - Math.ceil(low / grid) + 1 }, (_, i) => (Math.ceil(low / grid) + i) * grid).map((v) => (
          <g key={v}>
            <line x1={LEFT} x2={width - RIGHT} y1={y(v)} y2={y(v)} stroke="#d5e5f7" />
            <text x={LEFT - 6} y={y(v) + 4} fontSize={12} textAnchor="end" fill="#0d2150">
              {v}
            </text>
          </g>
        ))}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={TOP} y2={HEIGHT - BOTTOM} stroke="#d5e5f7" />
            {x(t) > LEFT + 24 && x(t) < width - RIGHT - 24 && (
              <text x={x(t)} y={HEIGHT - 6} fontSize={12} textAnchor="middle" fill="#0d2150">
                {formatChartTime(t, false)}
              </text>
            )}
          </g>
        ))}
        <polygon points={[...mainSteps, ...[...plan].reverse()].join(" ")} fill={behind ? "#f59e0b" : "#11a34a"} opacity={0.18} />
        <polyline points={plan.join(" ")} fill="none" stroke="#f59e0b" strokeWidth={2} strokeDasharray="7 5" />
        {lines.map((l) => (
          <g key={l.name + l.color}>
            <polyline points={steps((t) => countUntil(l.counts, t), l.times).join(" ")} fill="none" stroke={l.color} strokeWidth={l.counts === main.counts ? 3.5 : 2.5} />
            {l.times.map((t, index) => (
              <g key={`${t}-${index}`}>
                <circle cx={x(t)} cy={y(countUntil(l.counts, t))} r={3.5} fill={l.color} />
                {now - t < RING_MS && <circle cx={x(t)} cy={y(countUntil(l.counts, t))} r={5 + (now - t) / 400} fill="none" stroke={l.color} strokeWidth={2} opacity={1 - (now - t) / RING_MS} />}
              </g>
            ))}
          </g>
        ))}
        {tags.map((tag) => (
          <g key={tag.name + tag.color}>
            <rect x={width - RIGHT + 4} y={tag.top} width={RIGHT - 6} height={20} rx={4} fill={tag.color} />
            <text x={width - RIGHT / 2 + 1} y={tag.top + 14.5} fontSize={12} fontWeight={700} fill="#fff" textAnchor="middle">
              {`${shortName(tag.name, 4)} ${Math.round(tag.value)}`}
            </text>
          </g>
        ))}
        <line x1={x(now)} x2={x(now)} y1={TOP} y2={HEIGHT - BOTTOM} stroke="#dc2645" strokeWidth={1.5} />
      </svg>
    </div>
  );
}
