/**
 * ライン一覧が、全ラインを少ない量の取得で判定するための計算（画面を持たない）。
 *
 * 詳しい部品はこの直の全部を細かい区間で読むが、20 本分では量が多すぎる。一覧は次の 2 つだけを読む。
 * - 直近の細かい区間: 状態と今の間隔に使う
 * - 直の始まりから少し前まで（total）の粗い区間（10 分）: 生産数と、定期的に送る機器かの判定に使う
 * どちらも今までのまとめ API に入るので、リクエストの数はセンサー 50 本ごとに 1 回。
 *
 * 【誰が使うか】hooks/useLineList.ts。
 */
import type { Line } from "../types";
import { TAIL_BUCKETS, tailRange, type Chunk, type Sample } from "./line-data";
import { stationsOf, stopLimit } from "./line-definition";

/** 粗い区間の幅（秒） */
const TOTAL_WIDTH = 600;
/** 遅れて届く分を待つ時間（ミリ秒） */
const LATE_MS = 10_000;
/** total の終わりを進める幅（細かい区間の数） */
const STEP_BUCKETS = 12;

/** 直近として読む細かい区間の数。停止と通信なしの判定に足りる長さ（2 分以上） */
export function recentCount(line: Line, width: number): number {
  const longest = Math.max(0, ...stationsOf(line).map((station) => stopLimit(line, station)));
  const seconds = Math.max(120, longest * 2, line.offlineSeconds * 4);
  return Math.min(1000, Math.max(STEP_BUCKETS * 2, Math.ceil(seconds / width)));
}

/** 受信が止まったとみなして、直前を読むまでの時間の下限（最新の受信の取り直しは 15 秒ごと） */
const SILENT_MS = 30_000;

/** 最後の受信の直前を読む範囲。直より前に止まったか、しばらく黙っているときだけ（詳しい部品と同じ取得になる） */
export function evidenceRange(lastAt: number, shiftStart: number, now: number, width: number): Chunk | null {
  if (lastAt < shiftStart) return tailRange(lastAt, shiftStart, width);
  return now - lastAt > SILENT_MS ? { from: lastAt - TAIL_BUCKETS * width * 1000, to: lastAt + width * 1000 } : null;
}

/** 直近の範囲（ミリ秒）。区間の境目に合わせるので、同じ幅のラインは 1 回の集計にまとまる */
export function recentRange(now: number, width: number, count: number): { from: number; to: number } {
  const to = Math.ceil(now / (width * 1000)) * width * 1000;
  return { from: to - count * width * 1000, to };
}

/** total の範囲。終わりは区間の境目。直の始まりの直後で、まだ読む分がなければ null */
export function totalRange(shiftStart: number, now: number, width: number): { from: number; to: number; buckets: number } | null {
  const step = STEP_BUCKETS * width * 1000;
  const to = Math.floor((now - LATE_MS) / step) * step;
  if (to <= shiftStart) return null;
  return { from: shiftStart, to, buckets: Math.min(1000, Math.ceil((to - shiftStart) / (TOTAL_WIDTH * 1000))) };
}

/** total の 1 区間。seconds は区間の長さ */
export interface Total {
  time: number;
  seconds: number;
  n: number;
  sum: number;
  min: number;
  max: number;
}

/**
 * 物が通らない間も送る機器か（直近の区間だけでは、動き続けている機器の 0 が入らないことがある）。
 * 送る間隔が通信なしの秒数の 2/3 以下になる件数が入った区間があり、その区間に 0（通過数）か、同じ値の繰り返し（信号）があること。
 */
export function sendsDensely(totals: readonly Total[], offlineSeconds: number, kind: "count" | "value" | "run" | "alarm"): boolean {
  if (offlineSeconds <= 0) return false;
  return totals.some((t) => {
    const expected = t.seconds / ((offlineSeconds * 2) / 3);
    if (t.n < Math.max(3, expected * 0.8)) return false;
    if (kind === "count") return t.min === 0;
    return kind === "value" || t.min === t.max;
  });
}

/** 直の始まりからの信号の数。total の範囲はまとめた値、その後は直近の区間から数える */
export function signalsSince(shiftStart: number, totalTo: number, totals: readonly Total[], recent: readonly Sample[], counted: boolean): number {
  const after = Math.max(shiftStart, totalTo);
  const value = (s: { n: number; sum: number }) => (counted ? (s.sum > 0.5 ? Math.round(s.sum) : 0) : s.n);
  return totals.reduce((sum, t) => sum + value(t), 0) + recent.reduce((sum, s) => (s.time >= after ? sum + value(s) : sum), 0);
}
