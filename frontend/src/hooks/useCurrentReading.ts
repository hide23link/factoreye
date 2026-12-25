/**
 * 1 センサーの「今の値」と、受信が止まっているか。
 *
 * 部品が自分で取る測定値は直近 1 時間などに限られるので、送信の間隔が長い機器では値が無くなる。
 * 全センサーの最新値の取得（useLatestReadings。画面全体で 1 回の取得を分け合う）で補い、新しいほうを使う。
 * 普段の送信間隔もそこに付いてくる。全体監視と同じ値・同じ間隔で判定するので、画面どうしで食い違わない。
 *
 * 【誰が使うか】数値・ゲージ・計器・稼働ステータスの部品、センサー棚の札（useSensorSnapshot）。
 * 【引数】fetched = 部品が自分で取った最新の測定値、now = 今の時刻。
 * 【戻り値】latest = 今の値（一度も受信が無ければ undefined）、stale = 受信が止まっている（値があるときだけ true）、
 * isLoading = 最新値を待っている（待つ間に判定を出すと、開いた直後だけ違う表示になる）。
 */
import { isStale } from "../lib/overview";
import type { Reading } from "../types";
import { useLatestReadings } from "./queries";

export function useCurrentReading(sensorId: string | null, fetched: Reading | undefined, now: number) {
  const { data, isPending, failureCount } = useLatestReadings();
  const known = data?.readings.find((reading) => reading.sensorId === sensorId);
  const newer = !known || (fetched && Date.parse(fetched.recordedAt) > Date.parse(known.recordedAt)) ? fetched : known;
  const latest = newer && { ...newer, usualIntervalSeconds: known?.usualIntervalSeconds };
  // 最新値の取得に失敗したら、待たずに自分で取った値で出す（間隔が分からないので 15 分で判定）
  return { latest, stale: latest !== undefined && isStale(latest, now), isLoading: isPending && failureCount === 0 };
}
