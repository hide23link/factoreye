/**
 * ラインの部品「間隔と生産数の推移」の計算。号機の通過と間隔を、同じ幅の区切りにまとめる（画面を持たない）。
 *
 * 【誰が使うか】components/line/LineTrendChart.tsx。
 */
import type { Line, LineSpan } from "../types";
import { median } from "./line-monitor";
import { passedSince, type StationView } from "./line-state";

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
