/**
 * ラインの部品「間隔と生産数の推移」の計算。号機の通過と間隔を、同じ幅の区切りにまとめる（画面を持たない）。
 *
 * 【誰が使うか】components/line/LineTrendChart.tsx。
 */
import type { Line, LineSpan } from "../types";
import { median } from "./line-monitor";
import { formatValue, type ItemView } from "./line-items";
import { formatSeconds, passedSince, type StationView } from "./line-state";

export function spanMsOf(span: LineSpan, line: Line, now: number, shiftStart: number): number {
  if (span === "24h") return 86_400_000;
  if (span === "shift") return Math.max(600_000, now - shiftStart);
  if (span === "auto") return Math.max(3600, line.baseSeconds * 24) * 1000;
  return Number(span) * 60_000;
}

/** 重ねる号機の線の色（3 つまで） */
export const OVER_COLORS = ["#7c3aed", "#0891b2", "#be185d"];

const STEPS = [5, 10, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];
/** 区切り 1 つの最小の横幅（px） */
const MIN_BIN_PX = 6;

/** 区切りの幅（秒）。基準の間隔の 4 倍以上・読んだ区間の幅以上で、画面で見分けられる幅 */
export function binSeconds(base: number, width: number, spanMs: number, pixels: number): number {
  const enough = (step: number) => step >= Math.max(base * 4, width) && (step / (spanMs / 1000)) * pixels >= MIN_BIN_PX;
  return STEPS.find(enough) ?? Math.ceil(spanMs / 1000 / 40);
}

export interface Bin {
  /** 区切りの始まり */
  time: number;
  /** 間隔（秒）の中央値。無ければ null */
  interval: number | null;
  /** この区切りの生産数 */
  count: number;
  /** この区切りの終わりの直の、始まりからの累計 */
  total: number;
}

/**
 * views（1 つの号機、または出口の並列の号機）をまとめた区切り。並列の間隔は、号機の間隔を台数で割る。
 * 停止をまたぐ長い間隔は入れない。間隔のセンサーが無い号機は、区切りの幅 ÷ 通過の数（目安）。
 */
export function binsOf(views: readonly StationView[], from: number, now: number, step: number, shiftStartOf: (time: number) => number): Bin[] {
  const size = step * 1000;
  const bins: Bin[] = [];
  for (let time = Math.floor(from / size) * size; time < now; time += size) {
    const inside = (at: number) => at >= time && at < time + size;
    const values = views.flatMap((view) => {
      const { intervals, passes } = view.signals;
      if (intervals.length > 0) return intervals.filter((i) => inside(i.time) && i.value <= view.limit).map((i) => i.value / views.length);
      const signals = passes.filter((p) => inside(p.time)).reduce((sum, p) => sum + p.signals, 0);
      return signals > 0 ? [step / signals / views.length] : [];
    });
    const count = views.reduce((sum, v) => sum + v.signals.passes.reduce((s, p) => (inside(p.time) ? s + p.signals : s), 0) * v.station.perSignal, 0);
    const total = views.reduce((sum, v) => sum + passedSince(v.signals.passes, shiftStartOf(time + size - 1), time + size - 1) * v.station.perSignal, 0);
    bins.push({ time, interval: median(values), count, total });
  }
  return bins;
}

export interface ValueBin {
  /** 区切りの中央 */
  time: number;
  avg: number;
  min: number;
  max: number;
}

/** 測定値を、区切りごとの平均・最小・最大にまとめる（受信の無い区切りは作らない） */
export function valueBins(item: ItemView, from: number, now: number, step: number): ValueBin[] {
  const size = step * 1000;
  const groups = new Map<number, ItemView["samples"]>();
  for (const sample of item.samples) {
    if (sample.time < from || sample.time > now) continue;
    const key = Math.floor(sample.time / size);
    groups.set(key, [...(groups.get(key) ?? []), sample]);
  }
  return [...groups].map(([key, list]) => {
    const n = list.reduce((sum, s) => sum + s.n, 0);
    return {
      time: Math.min(now, (key + 0.5) * size),
      avg: list.reduce((sum, s) => sum + s.sum, 0) / n,
      min: Math.min(...list.map((s) => s.min)),
      max: Math.max(...list.map((s) => s.max)),
    };
  });
}

export const isOutside = (item: ItemView, bin: ValueBin) => (item.hi !== null && bin.max > item.hi) || (item.lo !== null && bin.min < item.lo);

/** 重ね線の右の目盛り 1 本の幅（px） */
export const AXIS_WIDTH = 34;
/** この長さまでの受信の空きは、線でつなぐ（ミリ秒） */
export const JOIN_MS = 120_000;

/** 自分の目盛りを持つ線（重ねる測定値と、測定値のグラフに重ねる号機の間隔） */
export interface Series {
  id: string;
  name: string;
  color: string;
  dashed: boolean;
  points: { time: number; value: number; bad: boolean }[];
  format: (value: number) => string;
}

export function valueSeries(item: ItemView, name: string, color: string, from: number, now: number, step: number): Series {
  const points = valueBins(item, from, now, step).map((bin) => ({ time: bin.time, value: bin.avg, bad: isOutside(item, bin) }));
  return { id: item.item.id, name, color, dashed: false, points, format: (v) => `${formatValue(v)}${item.unit}` };
}

export function intervalSeries(bins: readonly Bin[], id: string, name: string, color: string, step: number): Series {
  const points = bins.flatMap((bin) => (bin.interval === null ? [] : [{ time: bin.time + step * 500, value: bin.interval, bad: false }]));
  return { id, name, color, dashed: true, points, format: formatSeconds };
}

/** 指した時刻の値（近くに受信が無ければ「—」） */
export function seriesAt(series: Series, time: number, step: number): string {
  const near = series.points.reduce<Series["points"][number] | null>((best, p) => (!best || Math.abs(p.time - time) < Math.abs(best.time - time) ? p : best), null);
  return near && Math.abs(near.time - time) <= Math.max(step * 1000, JOIN_MS / 2) ? series.format(near.value) : "—";
}
