/**
 * 小さな推移線（スパークライン）用に、期間を区間に分けた平均を取るフック。
 * 生の測定値を新しい順に N 件読む形だと、送信の間隔が短い（1 秒・5 秒）センサーでは、
 * 件数の上限で「直近の数分」しか描けなかった。間引き API で取るので、間隔に関係なく、
 * 指定した期間の全体を同じ点の数で描ける。
 *
 * 例: useSparkline(id, 6, 36) → 直近 6 時間を 10 分ずつ 36 区間に分けた平均（古い順）
 * 期間の終わりは区間の幅に切り上げる（取り直しのたびに範囲がずれて、キャッシュが増えないように）。
 * 測定値が無い区間は含めない（点は詰める）。
 *
 * 【誰が使うか】StatValueWidget・TapeGaugeWidget・useSensorSnapshot（棚・選択画面）・NewSensorNotice。
 */
import { type DownsampledBucket } from "../lib/api";
import { LIVE_CHART_INTERVAL_MS, useDownsampledReadings } from "./queries";
import { useNow } from "./useNow";

// 取得しないあいだの時計の間隔（setInterval の上限。実際には動かない）
const IDLE_MS = 2 ** 31 - 1;

export interface SparklineData {
  /** 区間の平均（古い順）。測定値が無い区間は含めない */
  values: number[];
  /** 区間の集計（古い順）。傾きの計算などに使う */
  buckets: DownsampledBucket[];
  isError: boolean;
  refetch: () => unknown;
}

/** sensorId が null のあいだは取得しない（画面に見えていない行など） */
export function useSparkline(
  sensorId: string | null,
  hours: number,
  points: number,
  refreshMs: number = LIVE_CHART_INTERVAL_MS,
): SparklineData {
  // 取得しないあいだ（見えていない行）は、時計も止める（描き直しを増やさない）
  const now = useNow(sensorId === null ? IDLE_MS : refreshMs);
  const bucketMs = (hours * 60 * 60 * 1000) / points;
  const to = Math.ceil(now / bucketMs) * bucketMs;
  const from = to - hours * 60 * 60 * 1000;
  const { data, isError, refetch } = useDownsampledReadings(sensorId, { from, to }, points, true, refreshMs);
  const buckets = data?.buckets ?? [];
  return { values: buckets.map((b) => b.avg), buckets, isError, refetch };
}
