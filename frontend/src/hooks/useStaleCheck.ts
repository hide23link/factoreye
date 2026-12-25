/**
 * 1 センサーの測定値だけを取る部品が、受信が止まったかを、普段の送信間隔に合わせて判定する。
 *
 * 普段の間隔は全センサーの最新値の取得（useLatestReadings。画面全体で 1 回の取得を分け合う）に付いてくるので、
 * そこから引く。まだ取れていないときは、間隔が分からないときと同じ 15 分で判定する。
 *
 * 【誰が使うか】数値・ゲージ・計器・稼働ステータスの部品、センサー棚の札（useSensorSnapshot）。
 */
import { isStale } from "../lib/overview";
import type { Reading } from "../types";
import { useLatestReadings } from "./queries";

export function useStaleCheck(): (reading: Reading | undefined, now: number) => boolean {
  const { data } = useLatestReadings();
  return (reading, now) => {
    if (!reading) return true;
    const known = data?.readings.find((latest) => latest.sensorId === reading.sensorId);
    return isStale({ ...reading, usualIntervalSeconds: known?.usualIntervalSeconds }, now);
  };
}
