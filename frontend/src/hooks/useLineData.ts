/**
 * 1 つのラインの今の様子（号機ごとの状態・停止・遅れと、ラインのまとめ）を読むフック。
 * 同じラインを出す部品どうしは、取得を共有する（queryKey が同じになる）。
 *
 * 【誰が使うか】components/line/ の部品。line は呼ぶ側が定義から選んで渡す。
 * 【引数】line = 表示するライン、spanMs = 本日より前まで読みたいとき（推移の 24 時間）の長さ。
 */
import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { useMemo } from "react";

import { fetchSensorReadingsDownsampled, type DownsampledReadings } from "../lib/api";
import { CHUNK_BUCKETS, TAIL_BUCKETS, bucketSeconds, chunksFor, tailRange, toSamples, toSignals, type Chunk, type Sample, type Signals } from "../lib/line-data";
import { sensorIdsOf, stationsOf } from "../lib/line-definition";
import { historyRows, judgeStation, summarizeLine, type HistoryRow, type LineSummary, type StationView } from "../lib/line-state";
import { useRefreshStore } from "../store/useRefreshStore";
import type { Line, Sensor } from "../types";
import { useLatestReadings, useSensors } from "./queries";
import { useNow } from "./useNow";

/** 停止の判定は秒単位なので、画面の更新間隔の選択が長くてもこの間隔で取り直す（「オフ」のときは取り直さない） */
const REFETCH_MS = 5_000;
/** 区切りの終わりからこの時間が過ぎたら、もう取り直さない（遅れて届く分を待つ） */
const SETTLE_MS = 60_000;

export interface LineData {
  status: "loading" | "error" | "ready";
  retry: () => void;
  views: StationView[];
  summary: LineSummary;
  history: HistoryRow[];
  /** 判定した時刻、本日 0 時、読んだ区間の幅（秒） */
  now: number;
  dayStart: number;
  width: number;
}

export function startOfDay(time: number): number {
  const day = new Date(time);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

export function useLineData(line: Line, spanMs = 0): LineData {
  const { data: sensors } = useSensors();
  const { data: latest, isPending: latestPending } = useLatestReadings();
  const refreshChoice = useRefreshStore((s) => s.choice);
  const now = useNow(1000);
  const dayStart = startOfDay(now);
  const width = bucketSeconds(line);
  const sensorIds = useMemo(() => {
    const exists = new Set((sensors ?? []).map((s) => s.id));
    return sensorIdsOf(line).filter((id) => exists.has(id));
  }, [line, sensors]);

  // 区切りの並びは、区切りをまたぐまで同じ
  const chunks = chunksFor(Math.min(dayStart, now - spanMs), now, width);
  const requests = sensorIds.flatMap((sensorId) => chunks.map((chunk) => ({ sensorId, chunk })));
  const results = useQueries({
    queries: requests.map(({ sensorId, chunk }) => ({
      queryKey: ["line-buckets", sensorId, chunk.from, width],
      queryFn: () => fetchSensorReadingsDownsampled(sensorId, new Date(chunk.from).toISOString(), new Date(chunk.to).toISOString(), CHUNK_BUCKETS),
      staleTime: (query: { state: { dataUpdatedAt: number } }) => (isSettled(chunk, query.state.dataUpdatedAt) ? Number.POSITIVE_INFINITY : 0),
      refetchInterval: (query: { state: { dataUpdatedAt: number; errorUpdatedAt: number } }) =>
        refreshChoice === "off" || isSettled(chunk, query.state.dataUpdatedAt)
          ? (false as const)
          : untilNextFetch(Math.max(query.state.dataUpdatedAt, query.state.errorUpdatedAt), Date.now()),
    })),
  });

  // 期間より前に受信が止まった通過数のセンサーは、最後の受信の直前も読む（まとめ API に入るので、回数は増えない）
  const tails = stationsOf(line).flatMap(({ countSensorId: sensorId }) => {
    const last = latest?.readings.find((r) => r.sensorId === sensorId);
    const range = sensorId && last && chunks.length > 0 ? tailRange(new Date(last.recordedAt).getTime(), chunks[0].from, width) : null;
    return sensorId && range && sensorIds.includes(sensorId) ? [{ sensorId, ...range }] : [];
  });
  const tailResults = useQueries({
    queries: tails.map(({ sensorId, from, to }) => ({
      queryKey: ["line-tail", sensorId, to, width],
      queryFn: () => fetchSensorReadingsDownsampled(sensorId, new Date(from).toISOString(), new Date(to).toISOString(), TAIL_BUCKETS),
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });
  const olderCounts = new Map(tails.map(({ sensorId }, i) => [sensorId, toSignals(toSamples(tailResults[i].data?.buckets ?? [], width), null).counts]));

  // 取り直していない間の経過は数えない（取得が古いだけで「停止」と出さないように）
  const live = results.filter((r, i) => r.data && !isSettled(requests[i].chunk, r.dataUpdatedAt));
  const judgeAt = live.length > 0 ? Math.min(now, Math.min(...live.map((r) => r.dataUpdatedAt)) + REFETCH_MS) : now;
  const loading = !sensors || latestPending || [...results, ...tailResults].some((r) => !r.data && !r.isError);
  const failed = [...results, ...tailResults].some((r) => r.isError && !r.data);
  const views = loading || failed ? [] : buildViews(line, sensors, latest?.readings ?? [], requests, results, olderCounts, width, dayStart, judgeAt);
  return {
    status: failed ? "error" : loading ? "loading" : "ready",
    retry: () => [...results, ...tailResults].forEach((r) => void r.refetch()),
    views,
    summary: summarizeLine(line, views, dayStart),
    history: historyRows(views),
    now: judgeAt,
    dayStart,
    width,
  };
}

/**
 * 次に取り直すまでの時間。時計の 5 秒の区切りにそろえる。取得ごとに「受け取ってから 5 秒後」にすると、
 * 時刻がばらけてまとめ API に入らなくなり、リクエストがセンサー数に比例して増える。
 */
export function untilNextFetch(fetchedAt: number, now: number): number {
  const next = Math.ceil((fetchedAt + 1000) / REFETCH_MS) * REFETCH_MS;
  return next > now ? next - now : REFETCH_MS;
}

/**
 * その区切りの取得が終わったか。今の時刻ではなく取得した時刻で見る（タブが裏にある間に区切りが過ぎても、
 * 途中までの結果を使い続けないように。欠けた分は「停止」に見える）。
 */
export const isSettled = (chunk: Chunk, fetchedAt: number) => fetchedAt > chunk.to + SETTLE_MS;

function buildViews(
  line: Line,
  sensors: readonly Sensor[],
  latest: readonly { sensorId: string; recordedAt: string }[],
  requests: readonly { sensorId: string }[],
  results: readonly UseQueryResult<DownsampledReadings>[],
  olderCounts: ReadonlyMap<string, Signals["counts"]>,
  width: number,
  dayStart: number,
  now: number,
): StationView[] {
  const samples = new Map<string, Sample[]>();
  requests.forEach(({ sensorId }, i) => {
    const list = samples.get(sensorId) ?? [];
    list.push(...toSamples(results[i].data?.buckets ?? [], width));
    samples.set(sensorId, list);
  });
  const latestAt = new Map(latest.map((r) => [r.sensorId, new Date(r.recordedAt).getTime()]));

  return line.stages.flatMap((stage) =>
    stage.stations.map((station) => {
      const assigned = [station.countSensorId, station.cycleSensorId].filter((id): id is string => id !== null);
      const [count, cycle] = [station.countSensorId, station.cycleSensorId].map((id) => (id !== null ? (samples.get(id) ?? null) : null));
      const signals = toSignals(count, cycle);
      // 同じ機器のほかのセンサー（温度・ハートビートなど）が届いていれば、機器は生きている
      const devices = sensors.filter((s) => assigned.includes(s.id) && s.deviceId).map((s) => s.deviceId);
      const related = sensors.filter((s) => assigned.includes(s.id) || (s.deviceId && devices.includes(s.deviceId))).map((s) => s.id);
      const seen = [...related.flatMap((id) => latestAt.get(id) ?? []), ...signals.receipts.slice(-1)];
      return judgeStation({
        line,
        station,
        stage,
        signals,
        olderCounts: station.countSensorId ? olderCounts.get(station.countSensorId) : undefined,
        missing: assigned.length > 0 && !assigned.some((id) => sensors.some((s) => s.id === id)),
        lastSeen: seen.length > 0 ? Math.min(now, Math.max(...seen)) : null,
        lastCycleAt: station.cycleSensorId ? (latestAt.get(station.cycleSensorId) ?? null) : null,
        dayStart,
        now,
      });
    }),
  );
}

