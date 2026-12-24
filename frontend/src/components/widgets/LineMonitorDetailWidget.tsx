/**
 * ラインモニター（詳細）。2026-12-23 の版（930abe0）を別の部品として戻したもの。通信なしと停止は区別しない。
 * ラインを流れる物の間隔（秒）を地点ごとのグラフで見せ、今の状態・速さ・遅れを大きく出す。
 *
 * 設定（widget.config）: sensorIds = 間隔のセンサー（流れる順に最大 2 地点）、countSensorIds = 通過数のセンサー（同じ順）、
 * lineBaseSeconds = 基準の間隔（空なら表示中の中央値）、lineStopSeconds、lineWindowMinutes。
 * 上の状態と今の間隔は、いちばん後ろ（下流）の地点の直近 3 個の中央値を使う（1 個だけの乱れに反応せず、速度の変化には追いつくように）。
 *
 * 【誰が使うか】WidgetCard.tsx と DashboardLinkView.tsx が、種類が "LineMonitorDetail" のときに出す。
 */
import { useRef, useState } from "react";
import { useQueries } from "@tanstack/react-query";

import { useLatestReadings, useSensors, useSensorReadingsAggregate } from "../../hooks/queries";
import { useElementSize } from "../../hooks/useElementSize";
import { useNow } from "../../hooks/useNow";
import { fetchSensorReadings } from "../../lib/api";
import {
  DEFAULT_LINE_WINDOW,
  DEFAULT_STOP_SECONDS,
  LINE_WINDOW_MINUTES,
  STATE_LABEL,
  STATE_MARK,
  cycleKind,
  lineStatus,
  lostSeconds,
  median,
  movingMedian,
  type LineState,
  type Point,
} from "../../lib/line-monitor-detail";
import { formatChartTime } from "../../lib/time";
import { useRefreshStore } from "../../store/useRefreshStore";
import type { Widget } from "../../types";
import { ErrorNotice } from "../ErrorNotice";

/**
 * 測定値を取り直す間隔（ミリ秒）。停止の判定は秒単位なので、画面の更新間隔の選択が長くてもこの間隔で取り直す
 * （「オフ」のときは取り直さず、取得した時点の状態のままにする）
 */
const REFETCH_MS = 5_000;
const MAX_POINTS = 20_000;
/** 状態と今の間隔に使う、直近の個数 */
const CURRENT_COUNT = 3;

/** 色は異常だけ。正常は本文の色のまま */
const TONE: Record<LineState, string> = {
  ok: "text-gray-900",
  fast: "text-blue-600",
  slow: "text-amber-700",
  verySlow: "text-red-600",
  stop: "text-red-600",
  none: "text-gray-500",
};

interface Spot {
  name: string;
  cycles: Point[];
  counts: Point[];
}

export function LineMonitorDetailWidget({ widget }: { widget: Widget }) {
  const { data: sensors } = useSensors();
  // 削除されたセンサーは外す（設定には ID が残るので）。通過数は、間隔と同じ順番の地点のもの
  const known = (id: string | undefined) => (id !== undefined && sensors?.some((s) => s.id === id) ? id : undefined);
  const pairs = (widget.config.sensorIds ?? [])
    .slice(0, 2)
    .map((cycle, i) => ({ cycle, count: known(widget.config.countSensorIds?.[i]) }))
    .filter((pair) => known(pair.cycle) !== undefined);
  const cycleIds = pairs.map((p) => p.cycle);
  const countIds = pairs.flatMap((p) => (p.count ? [p.count] : []));
  const { data: latestAll } = useLatestReadings();
  const [minutes, setMinutes] = useState<number>(widget.config.lineWindowMinutes ?? DEFAULT_LINE_WINDOW);
  // 停止の秒数を数えるために、1 秒ごとに進める
  const now = useNow(1000);
  const refreshChoice = useRefreshStore((s) => s.choice);
  const ids = [...cycleIds, ...countIds];
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: ["readings", id, "line", minutes],
      queryFn: () => fetchSensorReadings(id, new Date(Date.now() - minutes * 60_000).toISOString(), MAX_POINTS),
      refetchInterval: refreshChoice === "off" ? false : REFETCH_MS,
    })),
  });
  // 本日の通過数は、下流の地点の合計（画面の期間とは別に、0 時から数える）
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  const { data: today } = useSensorReadingsAggregate(pairs.at(-1)?.count ?? null, day.toISOString());

  if (!sensors) return <p className="text-sm text-gray-500">読み込み中...</p>;
  if (cycleIds.length === 0) {
    return <p className="text-sm text-gray-500">間隔のセンサーが設定されていません（編集モードで設定できます）</p>;
  }
  if (results.some((r) => r.isError && !r.data)) {
    return <ErrorNotice message="測定値を取得できませんでした。" onRetry={() => results.forEach((r) => void r.refetch())} />;
  }
  if (results.some((r) => !r.data)) return <p className="text-sm text-gray-500">読み込み中...</p>;

  // 取り直していない間の経過は数えない（取得が古いだけで「停止」と出したり、点が消えたりしないように）
  const judgeAt = Math.min(now, Math.min(...results.map((r) => r.dataUpdatedAt)) + REFETCH_MS);
  const from = judgeAt - minutes * 60_000;
  // API は新しい順。古い順にして、表示の期間だけにする
  const pointsOf = (index: number): Point[] =>
    (results[index]?.data?.readings ?? [])
      .map((r) => ({ time: new Date(r.recordedAt).getTime(), value: r.value }))
      .filter((p) => p.time >= from)
      .reverse();
  const spots: Spot[] = pairs.map((pair, i) => ({
    name: widget.config.seriesNames?.[pair.cycle]?.trim() || sensors.find((s) => s.id === pair.cycle)?.name || "地点",
    cycles: pointsOf(i),
    counts: pair.count ? pointsOf(cycleIds.length + countIds.indexOf(pair.count)) : [],
  }));

  const set = widget.config.lineBaseSeconds;
  const base = set && set > 0 ? set : median(spots.flatMap((s) => s.cycles.map((p) => p.value)));
  const stopSeconds = widget.config.lineStopSeconds ?? DEFAULT_STOP_SECONDS;
  const main = spots[spots.length - 1];
  const passes = spots.flatMap((s) => [...s.cycles, ...s.counts.filter((p) => p.value > 0)].map((p) => p.time));
  // 表示の期間より前から止まっていても分かるように、間隔の最新の受信（物が通ったときだけ送られる）も見る
  const before = (latestAll?.readings ?? []).filter((r) => cycleIds.includes(r.sensorId)).map((r) => new Date(r.recordedAt).getTime())
    // 更新が「オフ」のときは、画面の時点より後の受信を使わない
    .filter((time) => refreshChoice !== "off" || time <= judgeAt);
  const lastPass = passes.length + before.length > 0 ? Math.max(...passes, ...before) : null;
  // 状態と今の間隔は、同じ値（直近の数個の中央値）で決める（片方だけ「早い」と出ないように）
  const current = median(main.cycles.slice(-CURRENT_COUNT).map((p) => p.value));
  const { state, idleSeconds } = lineStatus(lastPass, current, base, judgeAt, stopSeconds);
  const diff = current !== null && base ? ((base - current) / base) * 100 : null;
  const lost = base ? lostSeconds(main.cycles, base) : null;
  const total = (points: Point[]) => points.reduce((sum, p) => sum + p.value, 0);
  const gap = spots.length === 2 && countIds.length === 2 ? total(spots[0].counts) - total(spots[1].counts) : null;
  const events = base
    ? spots
        .flatMap((s) => s.cycles.filter((p) => p.value > base * 1.1).map((p) => ({ ...p, name: s.name })))
        .sort((a, b) => b.time - a.time)
        .slice(0, 8)
    : [];

  return (
    <div className="h-full overflow-auto">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
          <span className="ml-auto" />
          {LINE_WINDOW_MINUTES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={minutes === m}
              onClick={() => setMinutes(m)}
              className={`rounded border px-2 py-0.5 ${minutes === m ? "border-blue-600 text-blue-600" : "border-gray-200"}`}
            >
              直近{m}分
            </button>
          ))}
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2">
          <Tile label="ラインの状態" border={state === "stop" || state === "verySlow" ? "border-red-600" : state === "slow" ? "border-amber-600" : "border-gray-200"} note={idleSeconds === null ? "" : `最後の通過から ${Math.round(idleSeconds)}秒`}>
            <span className={`text-4xl font-bold ${TONE[state]}`} data-testid="line-state">
              {STATE_MARK[state]} {STATE_LABEL[state]}
            </span>
          </Tile>
          <Tile
            noteClass={diff !== null && diff < -10 ? "text-amber-700" : "text-gray-500"}
            label={`今の間隔（直近${CURRENT_COUNT}個の中央値）`}
            note={diff === null ? "" : Math.abs(diff) < 2 ? "基準どおり" : diff > 0 ? `▲ 基準より ${diff.toFixed(0)}% 早い` : `▼ 基準より ${(-diff).toFixed(0)}% 遅い`}
          >
            <span className="text-4xl font-bold tabular-nums text-gray-900">{current === null ? "—" : `${current.toFixed(1)}秒`}</span>
          </Tile>
          <Tile label="通過数（本日）" note={current ? `この速さなら ${Math.round(3600 / current)} 個/時` : ""}>
            <span className="text-3xl font-bold tabular-nums text-gray-900">{today ? `${Math.round(today.sum).toLocaleString("ja-JP")} 個` : "—"}</span>
          </Tile>
          <Tile label={`遅れで失った時間（${main.name}、直近${minutes}分）`} note={lost ? `遅れ ${lost.times}回・基準との差の合計` : ""}>
            <span className="text-3xl font-bold tabular-nums text-gray-900">{lost ? `${Math.round(lost.seconds)} 秒` : "—"}</span>
          </Tile>
        </div>

        <p className="flex flex-wrap gap-x-3 text-xs text-gray-500">
          <span>上ほど早い</span>
          <span className="text-blue-600">▲ 早い</span>
          <span className="text-amber-700">▼ 遅い</span>
          <span className="text-red-600">■ かなり遅い</span>
          <span>太線＝直近5個の中央値</span>
          {base !== null && <span>破線＝基準 {base.toFixed(2)}秒{set ? "" : "（表示中の中央値）"}</span>}
        </p>
        {base === null ? (
          <p className="text-sm text-gray-500">この期間には、間隔の受信がありません。</p>
        ) : (
          spots.map((spot, i) => <CycleChart key={cycleIds[i]} spot={spot} base={base} from={from} to={now} />)
        )}

        <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-2">
          <div className="rounded-lg border border-gray-200 p-2">
            <p className="mb-1 text-xs text-gray-500">遅れの記録（新しい順）</p>
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="text-xs text-gray-500">
                  <th className="text-left font-normal">時刻</th>
                  <th className="text-left font-normal">地点</th>
                  <th className="text-left font-normal">内容</th>
                  <th className="text-right font-normal">間隔</th>
                  <th className="text-right font-normal">基準との差</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e, index) => {
                  const kind = cycleKind(e.value, base as number);
                  return (
                    <tr key={`${e.name}-${e.time}-${index}`} className="border-b border-gray-200">
                      <td>{formatChartTime(e.time, false)}</td>
                      <td>{e.name}</td>
                      <td className={TONE[kind]}>
                        {STATE_MARK[kind]} {STATE_LABEL[kind]}
                      </td>
                      <td className="text-right">{e.value.toFixed(1)}秒</td>
                      <td className="text-right">+{(e.value - (base as number)).toFixed(1)}秒</td>
                    </tr>
                  );
                })}
                {events.length === 0 && (
                  <tr>
                    <td className="text-gray-500">なし</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="rounded-lg border border-gray-200 p-2">
            {gap !== null && (
              <>
                <p className="text-xs text-gray-500">
                  通過数の差（{spots[0].name} − {spots[1].name}、直近{minutes}分）
                </p>
                <p className="text-2xl font-bold tabular-nums text-gray-900">
                  {gap > 0 ? "+" : ""}
                  {Math.round(gap)} 個
                </p>
                <p className="mb-2 text-xs text-gray-500">増え続ける場合は、区間で滞留している合図です。</p>
              </>
            )}
            {base !== null && <Histogram values={spots.flatMap((s) => s.cycles.map((p) => p.value))} base={base} />}
          </div>
        </div>
      </div>
    </div>
  );
}

interface TileProps {
  label: string;
  note: string;
  border?: string;
  noteClass?: string;
  children: React.ReactNode;
}

function Tile({ label, note, border = "border-gray-200", noteClass = "text-gray-500", children }: TileProps) {
  return (
    <div className={`rounded-lg border p-2 ${border}`}>
      <p className="text-xs text-gray-500">{label}</p>
      <p>{children}</p>
      <p className={`text-xs tabular-nums ${noteClass}`}>{note}</p>
    </div>
  );
}

const HEIGHT = 150;
const LEFT = 36;
const TOP = 8;
const BOTTOM = 30;

/** 1 地点の間隔の推移。縦軸は上が早い（小さい値）。下の帯は、1 個ごとの区間の判定 */
function CycleChart({ spot, base, from, to }: { spot: Spot; base: number; from: number; to: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const { width: measured } = useElementSize(ref);
  const width = Math.max(300, measured || 800);
  // 縦軸は基準の半分〜2.4 倍。外れた値は端に寄せる（長い値でつぶれないように）
  const low = base * 0.5;
  const high = base * 2.4;
  const x = (time: number) => LEFT + ((time - from) / (to - from)) * (width - LEFT - 8);
  const y = (value: number) => TOP + ((Math.min(high, Math.max(low, value)) - low) / (high - low)) * (HEIGHT - TOP - BOTTOM);
  const line = movingMedian(spot.cycles, 5)
    .map((p, i) => `${i ? "L" : "M"}${x(p.time)} ${y(p.value)}`)
    .join("");
  return (
    <div ref={ref}>
      <p className="text-sm font-medium text-gray-700">{spot.name}</p>
      <svg viewBox={`0 0 ${width} ${HEIGHT}`} className="block w-full" role="img" aria-label={`${spot.name}の間隔の推移`}>
        <rect x={LEFT} y={y(base * 0.9)} width={width - LEFT - 8} height={y(base * 1.1) - y(base * 0.9)} className="text-gray-500" fill="currentColor" opacity={0.12} />
        {[base * 0.66, base * 1.33, base * 2].map((v) => (
          <g key={v} className="text-gray-500">
            <line x1={LEFT} x2={width - 8} y1={y(v)} y2={y(v)} stroke="currentColor" opacity={0.25} />
            <text x={LEFT - 4} y={y(v) + 4} fontSize={11} textAnchor="end" fill="currentColor">
              {Math.round(v)}秒
            </text>
          </g>
        ))}
        <line x1={LEFT} x2={width - 8} y1={y(base)} y2={y(base)} className="text-gray-500" stroke="currentColor" strokeDasharray="5 4" />
        {[0, 0.25, 0.5, 0.75, 1].map((r) => (
          <text key={r} x={x(from + (to - from) * r)} y={HEIGHT - 2} fontSize={11} textAnchor={r === 0 ? "start" : r === 1 ? "end" : "middle"} className="text-gray-500" fill="currentColor">
            {formatChartTime(from + (to - from) * r, false)}
          </text>
        ))}
        <path d={line} fill="none" stroke="currentColor" strokeWidth={2} className="text-gray-900" />
        {spot.cycles.map((p, index) => {
          const kind = cycleKind(p.value, base);
          const cx = x(p.time);
          const cy = y(p.value);
          const start = Math.max(from, p.time - p.value * 1000);
          return (
            <g key={`${p.time}-${index}`} className={kind === "ok" ? "text-gray-500" : TONE[kind]} fill="currentColor">
              <rect x={x(start)} y={HEIGHT - BOTTOM + 6} width={Math.max(1, x(p.time) - x(start) - 1)} height={8} opacity={kind === "ok" ? 0.4 : 1} />
              {kind === "ok" && <circle cx={cx} cy={cy} r={3} />}
              {kind === "verySlow" && <rect x={cx - 5} y={cy - 5} width={10} height={10} />}
              {kind === "fast" && <path d={`M${cx} ${cy - 6}l6 10h-12z`} />}
              {kind === "slow" && <path d={`M${cx} ${cy + 6}l6 -10h-12z`} />}
              <circle cx={cx} cy={cy} r={10} fill="transparent">
                <title>{`${formatChartTime(p.time, false)} ${p.value.toFixed(2)}秒`}</title>
              </circle>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** 間隔の分布。1 秒ごとの本数（基準の 2.4 倍より長い分は、右端にまとめる） */
function Histogram({ values, base }: { values: number[]; base: number }) {
  const first = Math.floor(base * 0.5);
  const size = Math.ceil(base * 2.4) - first;
  const bins = Array<number>(size).fill(0);
  values.forEach((v) => (bins[Math.min(size - 1, Math.max(0, Math.floor(v) - first))] += 1));
  const max = Math.max(1, ...bins);
  const bar = 300 / size;
  return (
    <>
      <p className="text-xs text-gray-500">間隔の分布</p>
      <svg viewBox="0 0 300 100" className="block w-full max-w-md" role="img" aria-label="間隔の分布">
        {bins.map((count, i) => {
          const kind = cycleKind(first + i + 0.5, base);
          const height = (count / max) * 70;
          return (
            <g key={first + i} className={kind === "ok" ? "text-gray-500" : TONE[kind]} fill="currentColor">
              <rect x={i * bar + 1} y={84 - height} width={Math.max(1, bar - 2)} height={height} rx={2}>
                <title>{`${first + i}〜${first + i + 1}秒: ${count}回`}</title>
              </rect>
              {i % 4 === 0 && (
                <text x={i * bar} y={98} fontSize={10} className="text-gray-500" fill="currentColor">
                  {first + i}秒
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </>
  );
}
