/**
 * ラインの部品が読む測定値の区切り方と、読んだ区間の集計を「通過・間隔・受信」に直す計算（画面を持たない）。
 *
 * 測定値は、グラフ用の間引き（区間ごとの最小・平均・最大・件数）で読む。まとめ API（POST）で
 * 複数センサーを 1 回で読めるので、取得の回数がセンサー数に比例して増えない。
 * 区間の幅は停止の判定に足りる細かさにし、時刻の切りのよい所で 1000 区間ずつに区切る。
 * 過ぎた区切りは変わらないので、取り直すのは今の区切りだけ。
 *
 * 【誰が使うか】hooks/useLineData.ts。
 */
import type { Line } from "../types";
import type { DownsampledBucket } from "./api";
import { stationsOf, stopLimit } from "./line-definition";

export const CHUNK_BUCKETS = 1000;
const MIN_WIDTH = 5;
const MAX_WIDTH = 60;

/** 区間の幅（秒）。停止の判定の 1/4、通信なしの 1/3 まで。機器が送る間隔（5 秒）より細かくしても意味がない */
export function bucketSeconds(line: Line): number {
  const limits = stationsOf(line).map((station) => stopLimit(line, station) / 4);
  if (line.offlineSeconds > 0) limits.push(line.offlineSeconds / 3);
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.floor(Math.min(...limits))));
}

export interface Chunk {
  from: number;
  to: number;
}

/** from〜to（ミリ秒）を含む区切り。区切りの境目は、表示する期間が動いても変わらない */
export function chunksFor(from: number, to: number, width: number): Chunk[] {
  const size = CHUNK_BUCKETS * width * 1000;
  const chunks: Chunk[] = [];
  for (let start = Math.floor(from / size) * size; start <= to; start += size) chunks.push({ from: start, to: start + size });
  return chunks;
}

/** 通信なしを判定できる機器かの根拠に、期間に関係なく読む区間の数（段1 が直近 200 件を読むのと同じ考え） */
export const TAIL_BUCKETS = 200;

/**
 * 最後の受信の直前の範囲。読んだ期間（readFrom から）に、最後の受信より前が TAIL_BUCKETS 分そろっていなければ返す
 * （前日から電源が切れていると、本日の受信だけでは「0 を送り続ける機器か」が分からず、停止に見える）。要らなければ null。
 */
export function tailRange(lastAt: number, readFrom: number, width: number): Chunk | null {
  const size = TAIL_BUCKETS * width * 1000;
  return lastAt < readFrom + size ? { from: lastAt - size, to: lastAt + width * 1000 } : null;
}

/** 1 区間。time は区間の中央、n は受信の件数 */
export interface Sample {
  time: number;
  n: number;
  sum: number;
  min: number;
  avg: number;
  max: number;
}

export const toSamples = (buckets: readonly DownsampledBucket[], width: number): Sample[] =>
  buckets.map((b) => ({ time: new Date(b.start).getTime() + (width * 1000) / 2, n: b.count, sum: b.avg * b.count, min: b.min, avg: b.avg, max: b.max }));

/** 通過（信号の数） */
export interface Pass {
  time: number;
  signals: number;
}

/** 間隔の受信。value は区間の平均、n は件数 */
export interface Interval {
  time: number;
  value: number;
  max: number;
  n: number;
}

export interface Signals {
  passes: Pass[];
  intervals: Interval[];
  /** 何かを受信した区間の時刻（古い順） */
  receipts: number[];
  /** 通過数の受信（値は区間の合計。物が通らない間も送る機器かを見る） */
  counts: { time: number; value: number }[];
}

/** 号機の通過・間隔・受信。通過数のセンサーが無ければ、間隔の受信 1 回を 1 信号と数える */
export function toSignals(count: readonly Sample[] | null, cycle: readonly Sample[] | null): Signals {
  const passes = count
    ? count.filter((s) => s.sum > 0.5).map((s) => ({ time: s.time, signals: Math.round(s.sum) }))
    : (cycle ?? []).map((s) => ({ time: s.time, signals: s.n }));
  return {
    passes,
    intervals: (cycle ?? []).filter((s) => s.avg > 0).map((s) => ({ time: s.time, value: s.avg, max: s.max, n: s.n })),
    receipts: [...new Set([...(count ?? []), ...(cycle ?? [])].map((s) => s.time))].sort((a, b) => a - b),
    counts: (count ?? []).map((s) => ({ time: s.time, value: s.sum })),
  };
}
