/**
 * グラフに描く「行」（時刻ごとに、各センサーの値を並べた表）を作る。
 * 区間の値の選び方（平均・最大・最小）、積み上げのための欠けの補い、センサーごとの 0〜100% への換算をここで行う。
 *
 * 【誰が使うか】MultiSensorComparisonWidget、SensorGraphWidget、GraphLinkView（今の値・タップした時刻の値）。
 */
import type { DownsampledBucket } from "./api";
import type { Aggregation } from "./graph-config";

/** 1行分。time は区間の中央の時刻（ミリ秒）、そのほかのキーはセンサー ID（値）か、ID + RAW_SUFFIX（換算前の値） */
export type GraphRow = { time: number } & Record<string, number>;

/** 0〜100% にそろえたときの、元の値を持つキーの末尾。ツールチップで元の値を出すのに使う */
export const RAW_SUFFIX = "__raw";

export function bucketValue(bucket: Pick<DownsampledBucket, "avg" | "max" | "min"> & { count?: number }, aggregation: Aggregation): number {
  // 合計 = 平均 × 件数（小数の誤差は丸める）
  if (aggregation === "sum") return Math.round(bucket.avg * (bucket.count ?? 0) * 1000) / 1000;
  return aggregation === "max" ? bucket.max : aggregation === "min" ? bucket.min : bucket.avg;
}

export interface SeriesInput {
  sensorId: string;
  bucketSeconds: number;
  buckets: ReadonlyArray<Pick<DownsampledBucket, "start" | "avg" | "max" | "min"> & { count?: number }>;
}

/**
 * 区間の中央の時刻ごとに、各センサーの値を1行にまとめる（同じ時刻は同じ行に入る）。
 * fillGaps は、積み上げ用。そのセンサーの最初〜最後のデータのあいだで値が無い行は、直前の値で埋める（欠けたまま積み上げると、積み上がりが途切れるため）。
 * 最初のデータより前と、最後のデータより後（止まったセンサー）は、実際の値のように見えないよう 0 にする。
 */
export function buildRows(
  inputs: ReadonlyArray<SeriesInput>,
  aggregation: Aggregation,
  options: { fillGaps?: boolean } = {},
): GraphRow[] {
  const byTime = new Map<number, GraphRow>();
  for (const input of inputs) {
    const halfBucketMs = (input.bucketSeconds * 1000) / 2;
    for (const bucket of input.buckets) {
      const time = new Date(bucket.start).getTime() + halfBucketMs;
      const row = byTime.get(time) ?? ({ time } as GraphRow);
      row[input.sensorId] = bucketValue(bucket, aggregation);
      byTime.set(time, row);
    }
  }
  const rows = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  if (options.fillGaps) {
    for (const { sensorId } of inputs) {
      const lastIndex = rows.reduce((last, row, index) => (row[sensorId] !== undefined ? index : last), -1);
      let previous = 0;
      rows.forEach((row, index) => {
        if (row[sensorId] !== undefined) previous = row[sensorId];
        else row[sensorId] = index < lastIndex && aggregation !== "sum" ? previous : 0;
      });
    }
  }
  return rows;
}

/**
 * センサーごとに、表示している範囲の最小〜最大を 0〜100 に換算する（単位の違うセンサーを同じ高さで比べるため）。
 * 値が変わらないセンサー（最小 = 最大）は、真ん中（50）に置く。元の値は ID + RAW_SUFFIX に残す。
 */
export function normalizeRows(rows: ReadonlyArray<GraphRow>, sensorIds: ReadonlyArray<string>): GraphRow[] {
  const ranges = new Map<string, { low: number; high: number }>();
  for (const id of sensorIds) {
    const values = rows.map((r) => r[id]).filter((v): v is number => v !== undefined);
    if (values.length > 0) ranges.set(id, { low: Math.min(...values), high: Math.max(...values) });
  }
  return rows.map((row) => {
    const next = { ...row } as GraphRow;
    for (const id of sensorIds) {
      const raw = row[id];
      const range = ranges.get(id);
      if (raw === undefined || !range) continue;
      next[id] = range.high === range.low ? 50 : ((raw - range.low) / (range.high - range.low)) * 100;
      next[id + RAW_SUFFIX] = raw;
    }
    return next;
  });
}

/** 0〜100% にそろえたグラフのツールチップに出す、元の値（換算前）。無ければ undefined */
export function rawValueOf(item: { dataKey?: unknown; payload?: unknown }): number | undefined {
  const raw = (item.payload as Record<string, unknown> | undefined)?.[`${String(item.dataKey)}${RAW_SUFFIX}`];
  return typeof raw === "number" ? raw : undefined;
}

/**
 * ある時刻にいちばん近い行の、そのセンサーの値（リンクの画面で、今の値・タップした時刻の値を出すため）。
 * そのセンサーの値がある行だけから選ぶ。1 つも無ければ null。
 */
export function nearestValue(rows: ReadonlyArray<GraphRow>, sensorId: string, at: number): number | null {
  let best: number | null = null;
  let bestGap = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    const value = row[sensorId];
    if (value === undefined) continue;
    const gap = Math.abs(row.time - at);
    if (gap < bestGap) {
      best = value;
      bestGap = gap;
    }
  }
  return best;
}

/**
 * 積み上げグラフで、i 番目のセンサーの線が描かれる高さ（それより下に積んだセンサーの値の合計）。
 * 積み上げなし（"none"）は、そのセンサー自身の値。百分率（"percent"）は、行の合計に対する割合（0〜1）。
 * 値の札を、積み上げた線の上に置くために使う。
 * 例: stackedHeight({ time: 0, a: 2, b: 3 }, ["a", "b"], 1, "normal") → 5
 */
export function stackedHeight(row: GraphRow, sensorIds: ReadonlyArray<string>, index: number, stack: "none" | "normal" | "percent"): number {
  const valueOf = (id: string) => (typeof row[id] === "number" ? (row[id] as number) : 0);
  if (stack === "none") return valueOf(sensorIds[index]);
  const below = sensorIds.slice(0, index + 1).reduce((sum, id) => sum + valueOf(id), 0);
  if (stack === "normal") return below;
  const total = sensorIds.reduce((sum, id) => sum + valueOf(id), 0);
  return total === 0 ? 0 : below / total;
}

/** 間引き API の区間の数の上限（backend の sensors.py と同じ） */
const MAX_BUCKETS = 1000;
/** 区間が多すぎるときに使う長さ（分）。切りのよいものだけ */
const WIDE_MINUTES = [2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440];

/**
 * グラフの取得の範囲と区間の数。ふつうは表示の範囲を buckets 区間に分ける。
 * 合計のときは、区間を sumMinutes 分の区切りのよい時刻にそろえる（同じ区間の合計が、取り直しのたびに変わらないように）。
 * 区間が多すぎるときは、区間を整数倍に広げる。
 */
export function fetchSpec(
  options: { aggregation: Aggregation; sumMinutes: number },
  bounds: { from: number; to: number },
  buckets: number,
): { from: number; to: number; buckets: number; widenedMinutes?: number } {
  if (options.aggregation !== "sum") return { from: bounds.from, to: bounds.to, buckets };
  for (const minutes of [options.sumMinutes, ...WIDE_MINUTES.filter((m) => m > options.sumMinutes)]) {
    const width = minutes * 60_000;
    const from = Math.floor(bounds.from / width) * width;
    const to = Math.ceil(bounds.to / width) * width;
    const count = Math.max(1, Math.round((to - from) / width));
    if (count <= MAX_BUCKETS) return { from, to, buckets: count, ...(minutes === options.sumMinutes ? {} : { widenedMinutes: minutes }) };
  }
  return { from: bounds.from, to: bounds.to, buckets: MAX_BUCKETS };
}

/**
 * 合計のときは、測定がない区間を 0 件の区間で埋める（折れ線が前後をつないで、個数があるように見えないように）。
 * 測定が 1 件もないときは埋めない（「データなし」の表示のまま）。これからの区間は埋めない。
 */
export function withEmptyBuckets<B extends { start: string; avg: number; max: number; min: number; count: number }>(
  buckets: ReadonlyArray<B>,
  spec: { from: number; to: number; buckets: number },
  aggregation: Aggregation,
  now: number,
): ReadonlyArray<B | { start: string; avg: number; max: number; min: number; count: number }> {
  if (aggregation !== "sum" || buckets.length === 0) return buckets;
  const width = (spec.to - spec.from) / spec.buckets;
  const byIndex = new Map(buckets.map((bucket) => [Math.round((Date.parse(bucket.start) - spec.from) / width), bucket]));
  const end = Math.min(spec.to, now);
  return Array.from({ length: Math.max(0, Math.ceil((end - spec.from) / width)) }, (_, i) =>
    byIndex.get(i) ?? { start: new Date(spec.from + i * width).toISOString(), avg: 0, max: 0, min: 0, count: 0 },
  );
}
