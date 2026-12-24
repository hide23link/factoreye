/**
 * 時間と値の軸・線を切る位置・しきい値の段階の計算（ファイル名は、以前の「計器グラフ」の名残）。
 *
 * 【誰が使うか】ふつうのグラフ・複数のグラフ（線を切る判定・時間の目盛り）、状態の帯・達成ストリップ（時間の軸・しきい値）、
 * 計器（目盛り）、点の横の値の札（時刻・文字の幅）。
 */
import type { GraphRow } from "./graph-series";

/** 線の 1 点。time は区間の中央の時刻（ミリ秒） */
export interface TrendPoint {
  time: number;
  value: number;
}

/** 縦軸の目盛り。min〜max を step ごとに区切る（ticks は min と max を含む） */
export interface AxisScale {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

/** しきい値（センサーの軽故障・重故障の上限・下限） */
export interface TrendLimit {
  value: number;
  side: "max" | "min";
  severity: "warning" | "critical";
}

// 目盛りの間隔の候補（1・2・2.5・5 の 10 倍ずつ）。読みやすい切りのよい数にするため
const NICE_STEPS = [1, 2, 2.5, 5, 10];

/**
 * 縦軸の目盛り。データの最低〜最高に、しきい値も入るように広げ、切りのよい数で maxIntervals 区間以内に分ける。
 * 例: 18.4〜23.1 ℃としきい値 18・28 → 16〜30 を 2 ごと
 */
export function niceScale(low: number, high: number, maxIntervals = 7): AxisScale {
  let lo = low;
  let hi = high;
  if (hi - lo < 1e-9) {
    // 値が 1 つだけ（平らな線）のときは、上下に少し広げる（0 で割らないため）
    const pad = Math.abs(lo) > 0 ? Math.abs(lo) * 0.05 : 1;
    lo -= pad;
    hi += pad;
  }
  const span = hi - lo;
  const magnitude = 10 ** Math.floor(Math.log10(span / maxIntervals));
  // 候補の間隔を小さい順に試し、外側に余白を取って丸めても maxIntervals 区間に収まる最初のものを使う
  const candidates = [...NICE_STEPS, 20, 25, 50, 100].map((n) => n * magnitude);
  for (const step of candidates) {
    const min = Math.floor((lo - span * 0.03) / step) * step;
    const max = Math.ceil((hi + span * 0.03) / step) * step;
    if (Math.round((max - min) / step) <= maxIntervals) return buildScale(min, max, step);
  }
  const step = candidates[candidates.length - 1];
  return buildScale(Math.floor(lo / step) * step, Math.ceil(hi / step) * step, step);
}

/** 目盛りの一覧を作る（丸めの誤差を消して） */
function buildScale(min: number, max: number, step: number): AxisScale {
  const count = Math.round((max - min) / step);
  const ticks = Array.from({ length: count + 1 }, (_, i) => roundTo(min + i * step, step));
  return { min: roundTo(min, step), max: roundTo(max, step), step, ticks };
}

/** 間隔を書くのに要る小数の桁（2 → 0、2.5 → 1、0.25 → 2、0.00005 → 5） */
export function decimalsOf(step: number): number {
  for (let digits = 0; digits < 12; digits += 1) {
    const scaled = step * 10 ** digits;
    // 整数（1 以上）になった桁で止める。誤差は大きさに比べて判定する（とても小さな間隔でも 0 桁にしない）
    if (Math.round(scaled) >= 1 && Math.abs(scaled - Math.round(scaled)) < 1e-6 * scaled) return digits;
  }
  return 12;
}

/** 目盛りの間隔に合った桁で丸める（0.1 + 0.2 のような小数の誤差を消す） */
function roundTo(value: number, step: number): number {
  return Number(value.toFixed(decimalsOf(step)));
}

/** 時刻を横の位置（%）にする */
export function xPercent(time: number, from: number, to: number): number {
  return ((time - from) / (to - from)) * 100;
}

/** 送る間隔を見るときの、前後の点の間の数 */
const NEAR_GAPS = 5;

/** index 番目の点の前後（その点の直前の間は除く）だけを取り出す。送る間隔が途中で変わっても、その場所の間隔で判定するため */
function nearbyGaps(times: ReadonlyArray<number>, index: number): number[] {
  const gaps: number[] = [];
  const last = Math.min(times.length - 1, index + NEAR_GAPS);
  for (let i = Math.max(1, index - NEAR_GAPS); i <= last; i++) if (i !== index) gaps.push(times[i] - times[i - 1]);
  // 点が 2 つだけのときは比べる相手が無いので、その間を送る間隔とみなす（切らない）
  return gaps.length > 0 ? gaps : [times[index] - times[index - 1]];
}

/**
 * 線を切る（受信が無かったとみなす）点の間の長さ。
 * 機器が送る間隔（点の間の長さの中央値）の 3 倍、または区間 2.5 個分の長いほう。
 * 区間の幅だけで決めると、区間（例: 7 秒）より間をあけて送る機器（例: 1 分ごと）の線が、全部途切れてしまうため。
 */
export function gapThreshold(gaps: ReadonlyArray<number>, bucketMs: number): number {
  const sorted = [...gaps].sort((a, b) => a - b);
  const typical = sorted[Math.floor(sorted.length / 2)] ?? 0;
  return Math.max(typical * 3, bucketMs * 2.5);
}

/**
 * Recharts のグラフで、受信が止まった所の線を切るために、値の無い行を入れる。
 * 点の間が gapThreshold より空いた所の真ん中に、emptyRow の行を 1 つ入れる。Recharts の線・面は、値が null の行で切れる。
 * 例: 1 分ごとの点で 10:20〜10:39 が無い → 10:19 と 10:40 の間（10:29.5）に値の無い行が入り、線が 2 つに分かれる。
 */
export function breakAtGaps<Row extends { time: number }>(rows: ReadonlyArray<Row>, bucketMs: number, emptyRow: (time: number) => Row): Row[] {
  const times = rows.map((row) => row.time);
  const result: Row[] = [];
  rows.forEach((row, i) => {
    const previous = rows[i - 1];
    if (previous && row.time - previous.time > gapThreshold(nearbyGaps(times, i), bucketMs)) result.push(emptyRow((previous.time + row.time) / 2));
    result.push(row);
  });
  return result;
}

/** 線を切るために値の無い行（null）も入る、グラフの行 */
export type GraphLineRow = { time: number } & Record<string, number | null>;

/**
 * 複数のグラフの、1 センサー分の線の行。そのセンサーの値がある行だけを取り出し、受信が止まった所には値の無い行を入れる。
 * 複数のグラフは、センサーごとに点の時刻がそろわない（ほかのセンサーだけの行が間に入る）ため、共通の行のままでは
 * 自分の点だけをつなぐ connectNulls が要り、止まった所も直線でつながる。線ごとにこの行を渡して切る。
 */
export function seriesLineRows(rows: ReadonlyArray<GraphRow>, sensorId: string, bucketMs: number): GraphLineRow[] {
  const own: GraphLineRow[] = rows.filter((row) => typeof row[sensorId] === "number");
  return breakAtGaps(own, bucketMs, (time) => ({ time, [sensorId]: null }));
}

/** センサーのしきい値の一覧（設定されているものだけ） */
export function trendLimits(sensor: {
  thresholdMaxWarning: number | null;
  thresholdMaxCritical: number | null;
  thresholdMinWarning: number | null;
  thresholdMinCritical: number | null;
}): TrendLimit[] {
  const all: Array<[number | null, TrendLimit["side"], TrendLimit["severity"]]> = [
    [sensor.thresholdMaxCritical, "max", "critical"],
    [sensor.thresholdMaxWarning, "max", "warning"],
    [sensor.thresholdMinWarning, "min", "warning"],
    [sensor.thresholdMinCritical, "min", "critical"],
  ];
  return all.flatMap(([value, side, severity]) => (value === null ? [] : [{ value, side, severity }]));
}

/** 値がどの段階か（重故障・軽故障の外か、内か） */
export function levelOf(value: number, limits: ReadonlyArray<TrendLimit>): "critical" | "warning" | "normal" {
  const outside = (limit: TrendLimit) => (limit.side === "max" ? value > limit.value : value < limit.value);
  if (limits.some((limit) => limit.severity === "critical" && outside(limit))) return "critical";
  if (limits.some((limit) => limit.severity === "warning" && outside(limit))) return "warning";
  return "normal";
}

/**
 * 時間の軸の目盛り（切りのよい時刻）。表示範囲に 4〜8 本ほど入る間隔を選ぶ。
 * 例: 24 時間 → 3 時間ごと（00:00・03:00 …）、1 時間 → 10 分ごと
 */
export function timeTicks(from: number, to: number, maxTicks = 8): number[] {
  const minute = 60_000;
  const candidates = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080].map((m) => m * minute);
  const span = to - from;
  // 目盛りの数は maxTicks 以下（スマホの狭い軸は少なく）。2 未満には絞らない
  const step = candidates.find((c) => span / c <= Math.max(2, maxTicks)) ?? candidates[candidates.length - 1];
  // 切りのよい時刻は、この端末の時刻（日本なら JST）でそろえる。getTimezoneOffset は分で、日本は -540
  const offset = new Date(from).getTimezoneOffset() * minute;
  const first = Math.ceil((from - offset) / step) * step + offset;
  const ticks: number[] = [];
  for (let time = first; time <= to; time += step) ticks.push(time);
  return ticks;
}

/** 時間の軸の文字。1 日を超える範囲は日付も付ける（例: 11/18 06:00） */
export function formatTickTime(time: number, spanMs: number): string {
  const date = new Date(time);
  const hhmm = date.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
  return spanMs > 26 * 3_600_000 ? `${date.getMonth() + 1}/${date.getDate()} ${hhmm}` : hhmm;
}

/**
 * カーソルの札の時刻。表示範囲が 1 時間より短いとき（既定の 1 時間より拡大したとき）だけ、秒まで出す（例: 10:41:23）。
 * 1 時間以上は、目盛りと同じ形（formatTickTime。例: 10:41）。目盛りの文字は変えない。
 */
export function formatCursorTime(time: number, spanMs: number): string {
  if (spanMs >= 3_600_000) return formatTickTime(time, spanMs);
  return new Date(time).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/**
 * 軸の幅（px）から、時間の目盛りの数の上限を決める（1 つに 64px ほど。文字が重ならないように）。
 * 例: maxTimeTicks(320) → 5、maxTimeTicks(900) → 8（上限）、幅が分からない（0）ときも 8
 */
export function maxTimeTicks(widthPx: number): number {
  if (widthPx <= 0) return 8;
  return Math.min(8, Math.max(2, Math.floor(widthPx / 64)));
}

/** 文字の幅の見積もり（px）。全角（日本語）は文字の大きさ、半角は 0.62 倍。例: estimateTextWidth("最高 1103", 10) → 約 46 */
export function estimateTextWidth(text: string, fontPx: number): number {
  let width = 0;
  for (const ch of text) width += (ch.codePointAt(0) ?? 0) > 0x2e80 ? fontPx : fontPx * 0.62;
  return Math.ceil(width);
}
