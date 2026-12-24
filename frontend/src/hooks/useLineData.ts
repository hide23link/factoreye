/**
 * 1 つのラインの今の様子（号機ごとの状態・停止・遅れと、ラインのまとめ）を読むフック。
 * 同じラインを出す部品どうしは、取得を共有する（queryKey が同じになる）。
 *
 * 【誰が使うか】components/line/ の部品。line は呼ぶ側が定義から選んで渡す。
 * 【引数】line = 表示するライン、shifts = 工場の直、spanMs = この直より前まで読みたいとき（推移の 24 時間）の長さ。
 */
import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { useMemo } from "react";

import { fetchSensorReadingsDownsampled, type DownsampledReadings } from "../lib/api";
import { CHUNK_BUCKETS, TAIL_BUCKETS, bucketSeconds, chunksFor, tailRange, toSamples, toSignals, type Chunk, type Sample } from "../lib/line-data";
import { hasItems, isMeasured, sensorIdsOf, stationsOf } from "../lib/line-definition";
import type { ItemSource } from "../lib/line-items";
import { historyRows, judgeStation, summarizeLine, type HistoryRow, type LineSummary, type StationView } from "../lib/line-state";
import { shiftAt, shiftTime, type ShiftTime } from "../lib/shifts";
import { useRefreshStore } from "../store/useRefreshStore";
import type { Line, LineItem, Sensor, Shift } from "../types";
import { useLatestReadings, useSensors } from "./queries";
import { useNow } from "./useNow";

/** 停止の判定は秒単位なので、画面の更新間隔の選択が長くてもこの間隔で取り直す（「オフ」のときは取り直さない） */
const REFETCH_MS = 5_000;
/** 区切りの終わりからこの時間が過ぎたら、もう取り直さない（遅れて届く分を待つ） */
const SETTLE_MS = 60_000;
/** 項目があるラインは、直の始まりでも測定値の線が引けるように、少なくともこの長さを読む */
export const SPARK_MS = 30 * 60_000;

export interface LineData {
  status: "loading" | "error" | "ready";
  retry: () => void;
  views: StationView[];
  summary: LineSummary;
  history: HistoryRow[];
  /** 判定した時刻、今の直と休憩・時間外、読んだ区間の幅（秒） */
  now: number;
  work: ShiftTime;
  width: number;
}

export function useLineData(line: Line, shifts: Shift[], spanMs = 0): LineData {
  const { data: sensors } = useSensors();
  const { data: latest, isPending: latestPending } = useLatestReadings();
  const refreshChoice = useRefreshStore((s) => s.choice);
  const now = useNow(1000);
  const width = bucketSeconds(line);
  const sensorIds = useMemo(() => {
    const exists = new Set((sensors ?? []).map((s) => s.id));
    return sensorIdsOf(line).filter((id) => exists.has(id));
  }, [line, sensors]);

  const readMs = hasItems(line) ? Math.max(spanMs, SPARK_MS) : spanMs;
  // 区切りの並びは、区切りをまたぐまで同じ
  const chunks = chunksFor(Math.min(shiftAt(shifts, now).start, now - readMs), now, width);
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

  // 期間より前に受信が止まった通過数と項目のセンサーは、最後の受信の直前も読む（まとめ API に入るので、回数は増えない）
  const tailIds = new Set(stationsOf(line).flatMap((s) => [s.countSensorId, ...s.items.map((item) => item.sensorId)]));
  const tails = [...tailIds].flatMap((sensorId) => {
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
  // 読んだ区間と重なる分は除く（同じ受信を 2 回数えない）
  const older = new Map(tails.map(({ sensorId }, i) => [sensorId, toSamples(tailResults[i].data?.buckets ?? [], width).filter((s) => s.time < chunks[0].from)]));

  // 取り直していない間の経過は数えない（取得が古いだけで「停止」と出さないように）
  const live = results.filter((r, i) => r.data && !isSettled(requests[i].chunk, r.dataUpdatedAt));
  const judgeAt = live.length > 0 ? Math.min(now, Math.min(...live.map((r) => r.dataUpdatedAt)) + REFETCH_MS) : now;
  const loading = !sensors || latestPending || [...results, ...tailResults].some((r) => !r.data && !r.isError);
  const failed = [...results, ...tailResults].some((r) => r.isError && !r.data);
  const work = shiftTime(shifts, judgeAt);
  const views = loading || failed ? [] : buildViews({ line, sensors, latest: latest?.readings ?? [], samples: samplesBySensor(requests, results, width), older, width, work, now: judgeAt });
  return {
    status: failed ? "error" : loading ? "loading" : "ready",
    retry: () => [...results, ...tailResults].forEach((r) => void r.refetch()),
    views,
    summary: summarizeLine(line, views, work, judgeAt),
    history: historyRows(views),
    now: judgeAt,
    work,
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

function samplesBySensor(requests: readonly { sensorId: string }[], results: readonly UseQueryResult<DownsampledReadings>[], width: number): Map<string, Sample[]> {
  const samples = new Map<string, Sample[]>();
  requests.forEach(({ sensorId }, i) => {
    const list = samples.get(sensorId) ?? [];
    list.push(...toSamples(results[i].data?.buckets ?? [], width));
    samples.set(sensorId, list);
  });
  return samples;
}

interface ViewInput {
  line: Line;
  sensors: readonly Sensor[];
  latest: readonly { sensorId: string; value: number; recordedAt: string }[];
  /** センサーごとの、読んだ区間の集計（古い順）。older は、それより前の分 */
  samples: ReadonlyMap<string, Sample[]>;
  older: ReadonlyMap<string, Sample[]>;
  width: number;
  work: ShiftTime;
  now: number;
  /** 定期的に送ると分かっているセンサー */
  steady?: ReadonlySet<string>;
}

/** 読んだ区間の集計から、号機ごとの様子を決める（ライン一覧の hooks/useLineList.ts も使う） */
export function buildViews({ line, sensors, latest, samples, older, width, work, now, steady }: ViewInput): StationView[] {
  const latestAt = new Map(latest.map((r) => [r.sensorId, { time: new Date(r.recordedAt).getTime(), value: r.value }]));
  const itemSource = (item: LineItem): ItemSource => {
    const id = item.sensorId ?? "";
    return { item, sensor: sensors.find((s) => s.id === id), samples: [...(older.get(id) ?? []), ...(samples.get(id) ?? [])], latest: latestAt.get(id), steady: steady?.has(id) };
  };

  return line.stages.flatMap((stage) =>
    stage.stations.map((station) => {
      const counted = [station.countSensorId, station.cycleSensorId].filter((id): id is string => id !== null);
      // 項目だけの号機は、項目のセンサーの受信で生死を見る
      const assigned = isMeasured(station) ? counted : station.items.flatMap((item) => item.sensorId ?? []);
      const [count, cycle] = [station.countSensorId, station.cycleSensorId].map((id) => (id !== null ? (samples.get(id) ?? null) : null));
      const signals = toSignals(count, cycle);
      // 同じ機器のほかのセンサー（温度・ハートビートなど）が届いていれば、機器は生きている
      const devices = sensors.filter((s) => assigned.includes(s.id) && s.deviceId).map((s) => s.deviceId);
      const related = sensors.filter((s) => assigned.includes(s.id) || (s.deviceId && devices.includes(s.deviceId))).map((s) => s.id);
      const seen = [...related.flatMap((id) => latestAt.get(id)?.time ?? []), ...signals.receipts.slice(-1)];
      return judgeStation({
        line,
        station,
        stage,
        signals,
        items: station.items.map(itemSource),
        width,
        olderCounts: station.countSensorId ? toSignals(older.get(station.countSensorId) ?? [], null).counts : undefined,
        steadyCount: station.countSensorId !== null && steady?.has(station.countSensorId),
        missing: assigned.length > 0 && !assigned.some((id) => sensors.some((s) => s.id === id)),
        lastSeen: seen.length > 0 ? Math.min(now, Math.max(...seen)) : null,
        lastCycleAt: station.cycleSensorId ? (latestAt.get(station.cycleSensorId)?.time ?? null) : null,
        work,
        now,
      });
    }),
  );
}
