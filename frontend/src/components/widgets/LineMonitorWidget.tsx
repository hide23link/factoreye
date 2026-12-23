/**
 * ラインモニター。上に生産数・ライン速度・サイクルタイム・停止と遅れ、中央にライン全体図、下に生産数トレンド・現在の判定・アラーム履歴を出す。
 *
 * 設定（widget.config）: sensorIds = 間隔のセンサー（流れる順に最大 2 地点）、countSensorIds = 通過数のセンサー（同じ順）、
 * lineBaseSeconds = 基準の間隔（空なら表示中の中央値）、lineStopSeconds、lineWindowMinutes、lineTargetCount = 本日の目標の個数。
 * 状態と今の間隔は、いちばん後ろ（下流）の地点の直近 3 個の中央値を使う（1 個だけの乱れに反応せず、速度の変化には追いつくように）。
 * 計画は、表示期間の最初の通過から、基準の間隔で 1 個ずつ流れた場合の数。
 * 配色は、画面の明暗の設定に関係なく、明るい青に固定する。
 *
 * 【誰が使うか】WidgetCard.tsx と DashboardLinkView.tsx が、種類が "LineMonitor" のときに出す。
 */
import { useState } from "react";
import { useQueries } from "@tanstack/react-query";

import { useLatestReadings, useSensors, useSensorReadingsAggregate } from "../../hooks/queries";
import { useNow } from "../../hooks/useNow";
import { fetchSensorReadings } from "../../lib/api";
import {
  DEFAULT_LINE_WINDOW,
  DEFAULT_STOP_SECONDS,
  LINE_WINDOW_MINUTES,
  STATE_LABEL,
  STATE_MARK,
  countUntil,
  cycleKind,
  lineStatus,
  lostSeconds,
  median,
  planCount,
  type LineState,
  type Point,
} from "../../lib/line-monitor";
import { formatChartTime } from "../../lib/time";
import { useRefreshStore } from "../../store/useRefreshStore";
import type { Widget } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { LineDiagram } from "./LineDiagram";
import { LineTrend } from "./LineTrend";

/**
 * 測定値を取り直す間隔（ミリ秒）。停止の判定は秒単位なので、画面の更新間隔の選択が長くてもこの間隔で取り直す
 * （「オフ」のときは取り直さず、取得した時点の状態のままにする）
 */
const REFETCH_MS = 5_000;
const MAX_POINTS = 20_000;
/** 状態と今の間隔に使う、直近の個数 */
const CURRENT_COUNT = 3;

const COLOR: Record<LineState, string> = {
  ok: "#0c7a39",
  fast: "#1668d6",
  slow: "#b45309",
  verySlow: "#c01d3b",
  stop: "#c01d3b",
  none: "#64748b",
};
const SPOT_COLORS = ["#1668d6", "#11a34a"];
const CARD = "min-w-0 rounded-lg border border-[#9cc0ea] bg-[#fff]";
const HEAD = "rounded-t-lg bg-gradient-to-r from-[#10346e] to-[#1668d6] px-3 py-1 text-sm font-bold text-[#fff]";

interface Spot {
  name: string;
  cycles: Point[];
  counts: Point[];
}

export function LineMonitorWidget({ widget }: { widget: Widget }) {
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
  // 停止の秒数と、トレンド・全体図の動きのために、0.5 秒ごとに進める
  const now = useNow(500);
  const refreshChoice = useRefreshStore((s) => s.choice);
  const ids = [...cycleIds, ...countIds];
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: ["readings", id, "line", minutes],
      queryFn: () => fetchSensorReadings(id, new Date(Date.now() - minutes * 60_000).toISOString(), MAX_POINTS),
      refetchInterval: refreshChoice === "off" ? false : REFETCH_MS,
    })),
  });
  // 本日の生産数は、下流の地点の合計（画面の期間とは別に、0 時から数える）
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

  // 取り直していない間の経過は数えない（取得が古いだけで「停止」と出したり、古い受信が期間の外へ出たりしないように）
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
    .filter((time) => refreshChoice !== "off" || time <= judgeAt);
  const lastPass = passes.length + before.length > 0 ? Math.max(...passes, ...before) : null;
  // 状態と今の間隔は、同じ値（直近の数個の中央値）で決める（片方だけ「早い」と出ないように）
  const current = median(main.cycles.slice(-CURRENT_COUNT).map((p) => p.value));
  const { state, idleSeconds } = lineStatus(lastPass, current, base, judgeAt, stopSeconds);
  const lost = base ? lostSeconds(main.cycles, base) : null;
  const speed = state === "stop" ? 0 : current && base ? (base / current) * 100 : null;
  const events = base
    ? main.cycles
        .filter((p) => p.value > base * 1.1)
        .slice(-4)
        .reverse()
    : [];
  // 通過数のセンサーがない地点は、間隔の受信 1 回を 1 個と数える
  const countsOf = (spot: Spot) => (spot.counts.length > 0 ? spot.counts : spot.cycles.map((p) => ({ time: p.time, value: 1 })));
  const series = spots.map((spot, i) => ({ name: spot.name, color: SPOT_COLORS[spots.length === 1 ? 1 : i], counts: countsOf(spot) }));
  const firstPass = Math.min(...series.flatMap((s) => s.counts.filter((p) => p.value > 0).map((p) => p.time)));
  const planned = base && Number.isFinite(firstPass) ? planCount(firstPass, base, judgeAt) : null;
  const behind = !planned ? null : countUntil(series[series.length - 1].counts, judgeAt) - planned;

  const target = widget.config.lineTargetCount;
  const todayCount = today ? Math.round(today.sum) : null;
  const rate = target && todayCount !== null ? Math.round((todayCount / target) * 100) : null;
  const gapSeconds = current !== null && base ? current - base : null;
  const headline =
    state === "stop"
      ? `■ 停止 ${Math.round(idleSeconds ?? 0)}秒`
      : state === "none"
        ? "— 受信なし"
        : state === "ok" || gapSeconds === null
          ? "● 正常運転中"
          : `${STATE_MARK[state]} 基準より ${Math.abs(gapSeconds).toFixed(1)}秒 ${gapSeconds > 0 ? "遅い" : "早い"}`;

  return (
    <div className="h-full overflow-auto rounded-lg bg-[#dcecfd] p-2 text-[#0d2150]">
      <div className="flex flex-col gap-2">
        <div className={`flex flex-wrap items-center gap-2 px-3 py-1.5 ${CARD}`}>
          <span className="rounded-md px-4 py-0.5 text-xl font-bold" style={{ color: COLOR[state], background: `${COLOR[state]}1f` }} data-testid="line-state">
            {headline}
          </span>
          <span className="ml-auto text-xl font-bold tabular-nums">{formatChartTime(now, false)}</span>
          {LINE_WINDOW_MINUTES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={minutes === m}
              onClick={() => setMinutes(m)}
              className={`rounded-full border px-2 py-0.5 text-xs ${minutes === m ? "border-[#1668d6] bg-[#1668d6] text-[#fff]" : "border-[#9cc0ea]"}`}
            >
              直近{m}分
            </button>
          ))}
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2">
          <Tile label={`本日の生産数（${main.name}）`} value={todayCount === null ? "—" : todayCount.toLocaleString("ja-JP")} unit="個" note={target ? `目標 ${target.toLocaleString("ja-JP")} 個（${rate ?? "—"}%）` : "目標は未設定"}>
            {rate !== null && <Bar percent={rate} color={COLOR.ok} />}
          </Tile>
          <Tile label="ライン速度" value={speed === null ? "—" : speed.toFixed(speed === 0 ? 0 : 1)} unit="%" note="目標 90〜110%">
            {speed !== null && <Bar percent={speed / 1.6} color={COLOR[state]} />}
          </Tile>
          <Tile label="サイクルタイム" value={state === "stop" || current === null ? "—" : current.toFixed(1)} unit="秒" note={base === null ? "" : `基準 ${base.toFixed(1)}秒 ±10%${set ? "" : "（表示中の中央値）"}`} />
          <Tile label={`停止・遅れ（直近${minutes}分）`} value={lost ? String(lost.times) : "—"} unit="回" note={lost ? `失った時間 ${Math.round(lost.seconds)} 秒` : ""} />
        </div>

        <div className={CARD}>
          <p>
            <span className={`inline-block pr-6 ${HEAD}`}>ライン全体図</span>
            <span className="ml-2 text-xs text-[#4a5d85]">運転の状態は、通過の有無からの推定です。</span>
          </p>
          <LineDiagram state={state} upstream={spots.length === 2 ? spots[0].name : null} downstream={main.name} passes={series[0].counts.filter((p) => p.value > 0)} now={judgeAt} />
        </div>

        <div className="flex flex-wrap gap-2">
          <div className={`flex-[3_1_420px] ${CARD}`}>
            <p className={HEAD}>生産数トレンド（直近90秒）</p>
            <p className="flex flex-wrap gap-x-3 px-2 pt-1 text-xs">
              {series.map((s) => (
                <span key={s.color} style={{ color: s.color }}>
                  ● {s.name}
                </span>
              ))}
              <span style={{ color: COLOR.slow }}>┅ 計画（基準の間隔で1個）</span>
              <span className="text-[#4a5d85]">塗り＝計画との差</span>
            </p>
            {base !== null && planned !== null ? (
              <LineTrend series={series} start={firstPass} base={base} now={judgeAt} />
            ) : (
              <p className="p-2 text-sm text-[#4a5d85]">{base === null ? "基準の間隔が決まらないため、まだ出せません（間隔を受信するか、部品の設定で入れてください）。" : "この期間には、通過の受信がありません。"}</p>
            )}
          </div>

          <div className={`flex flex-[1_1_170px] flex-col text-center ${CARD}`} style={{ borderLeft: `6px solid ${COLOR[state]}` }}>
            <p className="bg-[#ddecfd] py-1 text-sm font-bold">現在の判定</p>
            <div className="flex flex-1 flex-col justify-center gap-1 p-2">
              <p className="text-3xl font-bold" style={{ color: COLOR[state] }}>
                {STATE_MARK[state]} {STATE_LABEL[state]}
              </p>
              {behind !== null && planned && (
                <p className="font-bold tabular-nums">
                  計画比 <span className="text-3xl" style={{ color: COLOR[state] }}>{`${behind > 0 ? "+" : ""}${Math.round(behind)}`}</span> 個<br />（{behind > 0 ? "+" : ""}
                  {((behind / planned) * 100).toFixed(1)}%）
                </p>
              )}
              <p className="border-t border-[#9cc0ea] pt-1 text-xs tabular-nums text-[#4a5d85]">
                {current && base ? `今の間隔 ${current.toFixed(1)}秒（直近${CURRENT_COUNT}個）。1時間あたり ${Math.round(3600 / current)}個、基準は ${Math.round(3600 / base)}個。` : ""}
                {idleSeconds === null ? "" : `最後の通過から ${Math.round(idleSeconds)}秒。`}
              </p>
            </div>
          </div>

          <div className={`flex-[2_1_280px] ${CARD}`}>
            <p className={HEAD}>アラーム履歴（直近{minutes}分）</p>
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="bg-[#ddecfd] text-xs">
                  <th className="px-2 py-1 text-left">時刻</th>
                  <th className="px-2 py-1 text-left">内容</th>
                  <th className="px-2 py-1">状態</th>
                </tr>
              </thead>
              <tbody>
                {state === "stop" && lastPass !== null && <AlarmRow time={lastPass + stopSeconds * 1000} text={`${stopSeconds}秒以上 通過なし`} level="stop" />}
                {events.map((e, index) => (
                  <AlarmRow key={`${e.time}-${index}`} time={e.time} text={`${main.name} 間隔 ${e.value.toFixed(1)}秒（+${(e.value - (base as number)).toFixed(1)}秒）`} level={cycleKind(e.value, base as number)} />
                ))}
                {events.length === 0 && state !== "stop" && (
                  <tr>
                    <td colSpan={3} className="px-2 py-1 text-[#4a5d85]">
                      停止・遅れはありません
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

function Tile({ label, value, unit, note, children }: { label: string; value: string; unit: string; note: string; children?: React.ReactNode }) {
  return (
    <div className={`px-3 py-2 text-center ${CARD}`}>
      <p className="text-sm font-bold">{label}</p>
      <p className="text-5xl font-extrabold tabular-nums">
        {value}
        <span className="ml-1 text-lg">{unit}</span>
      </p>
      <p className="text-xs font-semibold tabular-nums text-[#4a5d85]">{note}</p>
      {children}
    </div>
  );
}

function Bar({ percent, color }: { percent: number; color: string }) {
  return (
    <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-[#c5dcf5]">
      <div className="h-full rounded-full" style={{ width: `${Math.min(100, percent)}%`, background: color }} />
    </div>
  );
}

function AlarmRow({ time, text, level }: { time: number; text: string; level: LineState }) {
  return (
    <tr className="border-b border-[#bdd6f2]">
      <td className="whitespace-nowrap px-2 py-1 font-bold">{formatChartTime(time, false)}</td>
      <td className="px-2 py-1">{text}</td>
      <td className="whitespace-nowrap px-2 py-1 text-center font-bold" style={{ color: COLOR[level] }}>
        {level === "stop" ? "停止中" : level === "verySlow" ? "警報" : "注意"}
      </td>
    </tr>
  );
}
