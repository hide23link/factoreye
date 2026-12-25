/**
 * 画面のデータを取得するフック（React Query）。
 *
 * - データはキャッシュされ、同じ queryKey の画面どうしで共有される
 * - 変化が速いデータ（センサー値、アラーム、ダッシュボードの中身）は、POLL_INTERVAL_MS（5 秒）ごとに取り直す
 * - 変化の少ないデータ（通知設定、移行の状態など）は、取り直さない
 *
 * 【誰が使うか】各画面・ウィジェットが、`const { data } = useSensors()` のように呼ぶ。
 * 引数があるものは、呼ぶ側が渡す（例: useDashboard(ダッシュボードの ID)）。取得の通信は lib/api.ts が行う。
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { pendingSaves } from "../lib/pending-saves";
import { resolveRefetchMs } from "../lib/refresh-interval";
import { useRefreshStore } from "../store/useRefreshStore";
import {
  fetchAlarms,
  fetchDashboard,
  fetchDashboards,
  fetchDevices,
  fetchLatestReadings,
  fetchLineConfig,
  fetchMigrationStatus,
  fetchDisplaySettings,
  fetchNotificationSettings,
  fetchReceiptGaps,
  fetchRuntimeSettings,
  fetchSensorReadings,
  fetchSensorReadingsAggregate,
  fetchSensorReadingsDownsampled,
  fetchSensors,
  fetchWebhookSubscriptions,
} from "../lib/api";
import { sortDashboards } from "../lib/dashboard-order";

// 画面を更新する間隔（ミリ秒）。ポーリング（一定間隔で取り直す）の周期
export const POLL_INTERVAL_MS = 5000;

// 測定値の履歴の既定の取得件数（推移線は useSparkline の間引きを使う。ここは生の値が要る呼び出し用）
export const DEFAULT_READINGS_LIMIT = 500;

// グラフの直近モードで、表示の範囲とデータを動かす間隔（ミリ秒）。
// 5 秒ごとに全グラフを描き直すと見にくいため、30 秒ごとにまとめて動かす
export const LIVE_CHART_INTERVAL_MS = 30000;

/** センサーの一覧（5 秒ごとに取り直す）。 */
export const useSensors = () =>
  useQuery({ queryKey: ["sensors"], queryFn: fetchSensors, refetchInterval: POLL_INTERVAL_MS });

/** 機器の一覧（OSS 版）。最後の受信を新しく保つため、30 秒ごとに取り直す。 */
export const useDevices = () =>
  useQuery({ queryKey: ["devices"], queryFn: fetchDevices, refetchInterval: 30000 });

/** ダッシュボードの一覧。enabled を false にすると取りに行かない（必要な段階だけ取りたいとき。既定は取る）。 */
export const useDashboards = (enabled = true) =>
  useQuery({ queryKey: ["dashboards"], queryFn: fetchDashboards, select: sortDashboards, enabled });

/** 1つのダッシュボードの詳細（5 秒ごとに取り直す）。id が無いときは取りに行かない。 */
export const useDashboard = (id: string | null) =>
  useQuery({
    queryKey: ["dashboard", id],
    queryFn: () => fetchDashboard(id as string),
    enabled: id !== null,
    // 編集の保存が進行中は取り直さない（保存前の状態に一瞬戻って、ちらつくため）
    refetchInterval: () => (pendingSaves.isBusy() ? false : POLL_INTERVAL_MS),
  });

/** アラームの一覧（5 秒ごとに取り直す）。status で絞り込める。limit で新しい順に件数を絞れる。 */
export const useAlarms = (status?: string, limit?: number) =>
  useQuery({
    queryKey: ["alarms", status ?? "all", limit ?? "all"],
    // limit 無しの呼び出しは、従来どおり fetchAlarms(status) の形のままにする
    queryFn: () => (limit === undefined ? fetchAlarms(status) : fetchAlarms(status, limit)),
    refetchInterval: POLL_INTERVAL_MS,
  });

/** 通知設定。 */
export const useNotificationSettings = () =>
  useQuery({ queryKey: ["notification-settings"], queryFn: fetchNotificationSettings });

/**
 * 画面の明るさの、全員の初期値。ログインの前（SaaS）など取れないときは、そのまま端末の選択か「暗い」で動く。
 * 取得の関数は呼ぶときに読む（読み込みの失敗が、画面の描画を止めないように）。
 */
export const useDisplaySettings = () =>
  useQuery({ queryKey: ["display-settings"], queryFn: () => fetchDisplaySettings(), staleTime: 5 * 60_000, retry: false });

/** 配布版の「API・取り込み」設定。.env を直接編集したことに気づけるよう、15 秒ごとに取り直す。 */
export const useRuntimeSettings = () =>
  useQuery({ queryKey: ["runtime-settings"], queryFn: fetchRuntimeSettings, refetchInterval: 15000 });

/** Webhook の購読の一覧。 */
export const useWebhookSubscriptions = () =>
  useQuery({ queryKey: ["webhook-subscriptions"], queryFn: fetchWebhookSubscriptions });

/**
 * 移行機能の状態。画面を開いている間は変わらないので、一度取れば取り直さない（staleTime: Infinity）。
 */
export const useMigrationStatus = () =>
  useQuery({ queryKey: ["migration-status"], queryFn: fetchMigrationStatus, staleTime: Infinity });

/**
 * 1センサーの測定値の履歴（既定は直近 1 時間、最大 limit 件・新しい順）。sensorId が無いときは取りに行かない。
 */
export const useSensorReadings = (
  sensorId: string | null,
  hours = 1,
  limit = DEFAULT_READINGS_LIMIT,
  refetchMs = POLL_INTERVAL_MS, // 取り直す間隔（セットアップガイドは、届くのを待つので 3 秒）
  followRefreshChoice = true, // 画面の更新間隔の選択に従うか（セットアップの待ち受けは従わない）
) => {
  const refreshChoice = useRefreshStore((s) => s.choice);
  return useQuery({
    // limit が違う取得（最新 1 件だけ／グラフ用）のキャッシュが混ざらないよう、キーに含める
    queryKey: ["readings", sensorId, hours, limit],
    queryFn: () => {
      const from = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
      return fetchSensorReadings(sensorId as string, from, limit);
    },
    enabled: sensorId !== null,
    refetchInterval: followRefreshChoice ? resolveRefetchMs(refreshChoice, refetchMs) : refetchMs,
  });
};

/**
 * 受信の途切れの取得（達成ストリップの「受信間隔」判定用）。サーバーが途切れだけを返すので、
 * 送信間隔が短くても期間が長くても、件数の上限で切れない。
 * queryKey は秒単位に丸める（時刻が少しずつ進んでも、同じ範囲の取得を重ねないため）。
 */
export const useReceiptGaps = (
  sensorId: string | null,
  range: { from: number; to: number },
  minGapSeconds: number,
  intervalMs: number = LIVE_CHART_INTERVAL_MS,
) => {
  const refreshChoice = useRefreshStore((s) => s.choice);
  return useQuery({
    queryKey: ["receipt-gaps", sensorId, Math.round(range.from / 1000), Math.round(range.to / 1000), minGapSeconds],
    queryFn: () =>
      fetchReceiptGaps(
        sensorId as string,
        new Date(range.from).toISOString(),
        new Date(range.to).toISOString(),
        minGapSeconds,
      ),
    enabled: sensorId !== null,
    refetchInterval: resolveRefetchMs(refreshChoice, intervalMs),
    placeholderData: keepPreviousData,
  });
};

// from/to は呼び出し側（ウィジェット）が計算して渡す（例: 「直近1時間」「本日0時から」）。
// pollごとに境界がわずかにズレてもキャッシュが無駄に増えないよう、分単位に丸めたISO文字列を
// queryKeyにそのまま使う想定
export const useSensorReadingsAggregate = (
  sensorId: string | null,
  from: string,
  to?: string,
  intervalMs = POLL_INTERVAL_MS,
) => {
  const refreshChoice = useRefreshStore((s) => s.choice);
  return useQuery({
    queryKey: ["readings-aggregate", sensorId, from, to ?? null],
    queryFn: () => fetchSensorReadingsAggregate(sensorId as string, from, to),
    enabled: sensorId !== null,
    refetchInterval: resolveRefetchMs(refreshChoice, intervalMs),
  });
};

/**
 * グラフ用の間引きデータ。from / to は、ミリ秒の時刻（呼び出し側が範囲から求める）。
 * live（直近モード）のときだけ、POLL_INTERVAL_MS ごとに取り直す。固定モードは取り直さない。
 *
 * queryKey は秒単位に丸める。時刻が 1 秒ごとに少しずつ進んでも、同じ範囲の取得を重ねないため。
 */
export const useDownsampledReadings = (
  sensorId: string | null,
  range: { from: number; to: number },
  buckets: number,
  live: boolean,
  // 直近モードで取り直す間隔（ミリ秒）。グラフの設定（refreshSeconds）で変えられる
  intervalMs: number = LIVE_CHART_INTERVAL_MS,
) => {
  // 画面の更新間隔の選択（各グラフの設定に従う以外なら、intervalMs を上書きする）
  const refreshChoice = useRefreshStore((s) => s.choice);
  return useQuery({
    queryKey: [
      "readings-downsampled",
      sensorId,
      Math.round(range.from / 1000),
      Math.round(range.to / 1000),
      buckets,
    ],
    queryFn: () =>
      fetchSensorReadingsDownsampled(
        sensorId as string,
        new Date(range.from).toISOString(),
        new Date(range.to).toISOString(),
        buckets,
      ),
    enabled: sensorId !== null,
    refetchInterval: live ? resolveRefetchMs(refreshChoice, intervalMs) : false,
    // 範囲が変わって新しい取得の間も、前のデータを表示し続ける（グラフが消えて描き直されるのを防ぐ）
    placeholderData: keepPreviousData,
  });
};

/**
 * 全センサーの最新の測定値。数が多くても 1 回の取得で済む。既定は 15 秒ごとに取り直す。
 * 同じ画面のいくつの部品が使っても、取得は 1 回を分け合う（いちばん短い間隔に合う）。
 */
export const useLatestReadings = (refetchInterval: number | false = 15000) =>
  useQuery({ queryKey: ["latest-readings"], queryFn: () => fetchLatestReadings(), refetchInterval });

/** 1 時間前の値として使える古さの上限。1 時間前の時点で、すでに 15 分より前から受信が止まっていた値は使わない */
export const HOUR_AGO_MAX_STALE_MS = 15 * 60_000;

/**
 * 全センサーの 1 時間前の値（全体監視の「1 時間の変化」用）。センサーの ID → 値。
 * 変化は 1 分ごとに取り直せば十分なので、60 秒ごと。
 * 1 時間前より古い測定値が無いセンサーと、1 時間前の時点で受信が止まっていた（測定時刻が 1 時間前の
 * 15 分より前の）センサーは入らない（止まった古い値との差を、1 時間の変化として出さないため）。
 */
export const useReadingsHourAgo = () =>
  useQuery({
    queryKey: ["latest-readings", "hour-ago"],
    queryFn: async () => {
      const hourAgo = Date.now() - 3_600_000;
      const { readings } = await fetchLatestReadings(new Date(hourAgo).toISOString());
      const usable = readings.filter((reading) => new Date(reading.recordedAt).getTime() >= hourAgo - HOUR_AGO_MAX_STALE_MS);
      return new Map(usable.map((reading) => [reading.sensorId, reading.value]));
    },
    refetchInterval: 60_000,
    staleTime: 55_000,
  });

/** ラインの定義。ほかの画面の変更は、30 秒ごとの取り直しで反映する */
export const useLineConfig = () => useQuery({ queryKey: ["line-config"], queryFn: fetchLineConfig, refetchInterval: 30_000 });
