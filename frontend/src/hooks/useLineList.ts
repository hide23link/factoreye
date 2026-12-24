/**
 * 全ラインの今の状態と生産数を読むフック（ライン一覧用）。読む量を抑える考えは lib/line-list.ts。
 * 状態の決め方は、詳しい部品（useLineData）と同じ lib/line-state.ts を使う。
 *
 * 【誰が使うか】components/line/LineListWidget.tsx。
 * 【引数】lines = 一覧に出すライン、shifts = 工場の直。
 */
import { useQueries } from "@tanstack/react-query";
import { useState } from "react";

import { fetchSensorReadingsDownsampled } from "../lib/api";
import { TAIL_BUCKETS, bucketSeconds, toSamples, type Sample } from "../lib/line-data";
import { sensorIdsOf, stationsOf } from "../lib/line-definition";
import { evidenceRange, recentCount, recentRange, sendsDensely, signalsSince, totalRange, type Total } from "../lib/line-list";
import { summarizeLine, type LineSummary } from "../lib/line-state";
import { shiftTime } from "../lib/shifts";
import { useRefreshStore } from "../store/useRefreshStore";
import type { Line, Shift } from "../types";
import { useLatestReadings, useSensors } from "./queries";
import { buildViews, untilNextFetch } from "./useLineData";
import { useNow } from "./useNow";

export interface LineRow {
  line: Line;
  /** 読み込み中・失敗の間は null */
  summary: LineSummary | null;
  failed: boolean;
}

interface Read {
  sensorId: string;
  width: number;
}

/** 生産数のまとめは、状態より遅い間隔でよい */
const TOTAL_REFETCH_MS = 30_000;
const keyOf = (sensorId: string, width: number, count: number) => `${sensorId}/${width}/${count}`;

export function useLineList(lines: Line[], shifts: Shift[]): { rows: LineRow[]; retry: () => void } {
  const { data: sensors } = useSensors();
  const { data: latest, isPending: latestPending } = useLatestReadings();
  const off = useRefreshStore((s) => s.choice) === "off";
  const now = useNow(1000);
  const [openedAt] = useState(() => Date.now());
  const work = shiftTime(shifts, now);
  const exists = new Set((sensors ?? []).map((s) => s.id));

  // 同じセンサーを同じ幅で読むラインは、取得を 1 つにする
  const plans = lines.map((line) => {
    const width = bucketSeconds(line);
    const count = recentCount(line, width);
    return { line, width, count, sensorIds: sensorIdsOf(line).filter((id) => exists.has(id)) };
  });
  const reads = new Map(plans.flatMap((p) => p.sensorIds.map((sensorId): [string, Read & { count: number }] => [keyOf(sensorId, p.width, p.count), { sensorId, width: p.width, count: p.count }])));
  const totalReads = new Map(plans.flatMap((p) => p.sensorIds.map((sensorId): [string, Read] => [`${sensorId}/${p.width}`, { sensorId, width: p.width }])));

  const recent = useQueries({
    queries: [...reads.values()].map(({ sensorId, width, count }) => ({
      queryKey: ["line-recent", sensorId, width, count],
      queryFn: async () => {
        const { from, to } = recentRange(Date.now(), width, count);
        const data = await fetchSensorReadingsDownsampled(sensorId, new Date(from).toISOString(), new Date(to).toISOString(), count);
        return toSamples(data.buckets, width);
      },
      refetchInterval: (query: { state: { dataUpdatedAt: number; errorUpdatedAt: number } }) =>
        off ? (false as const) : untilNextFetch(Math.max(query.state.dataUpdatedAt, query.state.errorUpdatedAt), Date.now()),
    })),
  });
  const totals = useQueries({
    queries: [...totalReads.values()].map(({ sensorId, width }) => ({
      queryKey: ["line-total", sensorId, work.start, width],
      queryFn: async (): Promise<{ to: number; totals: Total[] }> => {
        const range = totalRange(work.start, Date.now(), width);
        if (!range) return { to: work.start, totals: [] };
        // API は終わりの時刻ちょうどの分も含む（まとめた 1 分も）。直近の区間と二重に数えないように、1 ミリ秒手前まで
        const data = await fetchSensorReadingsDownsampled(sensorId, new Date(range.from).toISOString(), new Date(range.to - 1).toISOString(), range.buckets);
        const seconds = data.bucketSeconds;
        return { to: range.to, totals: data.buckets.map((b) => ({ time: new Date(b.start).getTime() + (seconds * 1000) / 2, seconds, n: b.count, sum: b.avg * b.count, min: b.min, max: b.max })) };
      },
      refetchInterval: off ? (false as const) : TOTAL_REFETCH_MS,
    })),
  });
  const recentBy = new Map([...reads.keys()].map((key, i) => [key, recent[i]]));
  const totalBy = new Map([...totalReads.keys()].map((key, i) => [key, totals[i]]));

  // 受信が止まったセンサーは、最後の受信の直前も細かく読む（粗いまとめだけでは、通信なしが「停止」になる）
  const tails = [...totalReads.values()].flatMap(({ sensorId, width }) => {
    const last = latest?.readings.find((r) => r.sensorId === sensorId);
    if (!last) return [];
    const at = new Date(last.recordedAt).getTime();
    const range = evidenceRange(at, work.start, now, width);
    // 画面を開く前から止まっているものは、読めるまで状態を出さない（開いた後に止まったものは、行を「…」に戻さない）
    return range ? [{ sensorId, width, waits: at < openedAt, ...range }] : [];
  });
  const tailResults = useQueries({
    queries: tails.map(({ sensorId, from, to, width }) => ({
      queryKey: ["line-tail", sensorId, to, width],
      queryFn: () => fetchSensorReadingsDownsampled(sensorId, new Date(from).toISOString(), new Date(to).toISOString(), TAIL_BUCKETS),
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });
  const tailBy = new Map(tails.map(({ sensorId, width, waits }, i) => [`${sensorId}/${width}`, { result: tailResults[i], waits }]));

  const rows = plans.map(({ line, width, count, sensorIds }): LineRow => {
    const mine = sensorIds.map((sensorId) => ({
      sensorId,
      recent: recentBy.get(keyOf(sensorId, width, count)),
      total: totalBy.get(`${sensorId}/${width}`),
      tail: tailBy.get(`${sensorId}/${width}`),
    }));
    const results = mine.flatMap((m) => [m.recent, m.total, m.tail?.waits ? m.tail.result : undefined].filter((r) => r !== undefined));
    if (results.some((r) => r.isError && !r.data)) return { line, summary: null, failed: true };
    if (!sensors || latestPending || results.some((r) => !r.data)) return { line, summary: null, failed: false };

    const updatedAt = mine.map((m) => m.recent?.dataUpdatedAt ?? now);
    const judgeAt = updatedAt.length > 0 ? Math.min(now, Math.min(...updatedAt) + 5_000) : now;
    const lineWork = shiftTime(shifts, judgeAt);
    const samples = new Map<string, Sample[]>(mine.map((m) => [m.sensorId, m.recent?.data ?? []]));
    const older = new Map<string, Sample[]>();
    const steady = new Set<string>();
    const readings = latest?.readings ?? [];
    for (const { sensorId, total, tail } of mine) {
      const uses = stationsOf(line).flatMap((s) => [
        ...(s.countSensorId === sensorId ? (["count"] as const) : []),
        ...s.items.filter((item) => item.sensorId === sensorId).map((item) => item.kind),
      ]);
      const rows = total?.data?.totals ?? [];
      if (uses.some((kind) => sendsDensely(rows, line.offlineSeconds, kind))) steady.add(sensorId);
      const windowStart = judgeAt - count * width * 1000;
      // 直近の区間と重なる分は除く（同じ受信を 2 回数えない）
      const before = toSamples(tail?.result.data?.buckets ?? [], width).filter((s) => s.time < recentRange(judgeAt, width, count).from);
      // 通過数は、直近に通過がなくても最後の通過が分かるように、粗い区間の通過を足す（直近の範囲より新しくはしない）
      if (uses.includes("count")) {
        const latestPass = readings.find((r) => r.sensorId === sensorId && r.value > 0.5);
        const passes = [
          // 区間の中のいつかは分からないので、終わりに置く（中央だと、休憩の直後に「停止」になる）
          ...rows.filter((t) => t.sum > 0.5).map((t) => ({ time: Math.min(t.time + t.seconds * 500, windowStart), n: t.n, sum: t.sum })),
          ...(latestPass && new Date(latestPass.recordedAt).getTime() < windowStart ? [{ time: new Date(latestPass.recordedAt).getTime(), n: 1, sum: latestPass.value }] : []),
        ].map((p) => ({ ...p, min: 0, avg: p.sum / p.n, max: p.sum }));
        before.push(...passes.sort((a, b) => a.time - b.time));
      }
      older.set(sensorId, before);
    }
    const views = buildViews({ line, sensors, latest: readings, samples, older, width, work: lineWork, now: judgeAt, steady });
    const summary = summarizeLine(line, views, lineWork, judgeAt);
    const produced =
      summary.produced === null
        ? null
        : summary.outputs
            .filter((v) => v.state !== "unset")
            .reduce((sum, { station }) => {
              const id = station.countSensorId ?? station.cycleSensorId ?? "";
              const total = totalBy.get(`${id}/${width}`)?.data;
              return sum + signalsSince(lineWork.start, total?.to ?? lineWork.start, total?.totals ?? [], samples.get(id) ?? [], station.countSensorId !== null) * station.perSignal;
            }, 0);
    return { line, summary: { ...summary, produced }, failed: false };
  });

  return { rows, retry: () => [...recent, ...totals, ...tailResults].forEach((r) => r.isError && void r.refetch()) };
}
