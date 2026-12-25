/**
 * 1 センサーの「今の値」と、受信が止まっているか。
 *
 * 全センサーの最新値の取得（useLatestReadings）を、画面のすべての部品で 1 回分け合う。部品ごとに取りに行くと、
 * 部品の数だけサーバーの負荷が増えるため（ラズパイで効く）。普段の送信間隔もそこに付いてくる。
 * 全体監視と同じ値・同じ間隔で判定するので、画面どうしで食い違わない。
 *
 * 【誰が使うか】数値・ゲージ・計器・稼働ステータスの部品、センサー棚の札（useSensorSnapshot）。
 * 【引数】now = 今の時刻、refetchInterval = 取り直す間隔（省くと 5 秒。画面の「更新間隔」の選択に従う。false は取り直さない）。
 * 【戻り値】latest = 今の値（一度も受信が無ければ undefined）、stale = 受信が止まっている（値があるときだけ true）、
 * isLoading = 最新値を待っている、isError = 取得できず、出せる値も無い、refetch = 取り直す。
 */
import { resolveRefetchMs } from "../lib/refresh-interval";
import { isStale } from "../lib/overview";
import { useRefreshStore } from "../store/useRefreshStore";
import { POLL_INTERVAL_MS, useLatestReadings } from "./queries";

export function useCurrentReading(sensorId: string | null, now: number, refetchInterval?: number | false) {
  const refreshChoice = useRefreshStore((s) => s.choice);
  const query = useLatestReadings(refetchInterval ?? resolveRefetchMs(refreshChoice, POLL_INTERVAL_MS));
  const latest = query.data?.readings.find((reading) => reading.sensorId === sensorId);
  return {
    latest,
    stale: latest !== undefined && isStale(latest, now),
    isLoading: query.isPending,
    isError: query.isError && !query.data,
    refetch: query.refetch,
  };
}
