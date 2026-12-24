/**
 * ラインの号機とラインの状態、停止・遅れの記録を決める（画面を持たない）。
 *
 * 号機の状態は上から順に決める: 計測なし → 未設定 → 休憩・時間外 → 通信なし → 受信なし → 停止 → 基準との比較（遅い／速い／基準内）。
 * （異常は、PLC の項目を足すときに入れる）
 * 停止は、通過のない時間が「停止とみなす秒数」と「基準の間隔の 2.5 倍」の長い方を超えたら。
 * 休憩と直の外の時間は、停止・通信なし・遅れの判定にも時間にも数えない。記録と生産数は「この直」の分。
 * 通信なしの考え方は line-monitor.ts と同じ（物が通らない間も送ってくる機器だけ判定できる）。
 * ラインの状態は出口の工程の号機で決め、並列の一部だけが止まっていれば「一部停止」。
 * ラインの停止・遅れと失った時間も出口の工程で数え、並列は重ねて数えない（停止は全号機が止まった時間、遅れの時間は台数で割る）。
 *
 * 【誰が使うか】hooks/useLineData.ts と、ラインの部品。
 */
import type { Line, LineStage, LineStation } from "../types";
import type { Interval, Pass, Signals } from "./line-data";
import { formatDuration, isMeasured, outputStage, placeName, stationBase, stopLimit } from "./line-definition";
import { excludeRanges, gapRanges, median, sendsWhileIdle, type Range } from "./line-monitor";
import { isOff, workPart, workSeconds, type ShiftTime, type Trouble } from "./shifts";

export type PartState = "unset" | "none" | "rest" | "offline" | "waiting" | "stop" | "partial" | "slow" | "fast" | "ok";

export const PART_LABEL: Record<PartState, string> = {
  unset: "未設定",
  none: "計測なし",
  rest: "休憩・時間外",
  offline: "通信なし",
  waiting: "受信なし",
  stop: "停止",
  partial: "一部停止",
  slow: "遅い",
  fast: "速い",
  ok: "基準内",
};

/** 状態の印（色だけに頼らないため） */
export const PART_MARK: Record<PartState, string> = { unset: "—", none: "—", rest: "☕", offline: "?", waiting: "—", stop: "■", partial: "◪", slow: "▼", fast: "▲", ok: "●" };

export const PART_COLOR: Record<PartState, string> = {
  unset: "#64748b",
  none: "#64748b",
  rest: "#6d5bd0",
  offline: "#64748b",
  waiting: "#64748b",
  stop: "#c01d3b",
  partial: "#b45309",
  slow: "#b45309",
  fast: "#1668d6",
  ok: "#0c7a39",
};

/** 今の間隔に使う、直近の区間の数 */
const CURRENT_SAMPLES = 3;

export interface SlowRun {
  /** 始まりの時刻 */
  from: number;
  to: number;
  /** いちばん遅かった間隔（秒） */
  max: number;
  /** 失った時間（秒） */
  lost: number;
}

export interface StationView {
  station: LineStation;
  stage: LineStage;
  state: PartState;
  base: number;
  limit: number;
  /** 今の間隔（秒）。停止・通信なしの間は null */
  interval: number | null;
  /** 間隔のセンサーが無く、通過数から出した（目安） */
  estimated: boolean;
  signals: Signals;
  /** 物が通らない間も送ってくる機器か（false なら、通信なしと停止を区別できない） */
  periodic: boolean;
  lastPass: number | null;
  lastSeen: number | null;
  /** この直の停止（通信なしの時間は除く） */
  stops: Trouble[];
  slows: SlowRun[];
  offlineRanges: Trouble[];
  /** 通信なしの間だけ: この通信なしが始まった時刻 */
  offlineSince: number | null;
}

export interface StationInput {
  line: Line;
  station: LineStation;
  stage: LineStage;
  signals: Signals;
  /** 指定されたセンサーがすべて削除されている */
  missing: boolean;
  /** 最後に受信した時刻（同じ機器のほかのセンサーも含む） */
  lastSeen: number | null;
  /** 読んだ期間より前の、通過数の受信（物が通らない間も送る機器かと、最後の通過を見るために使う） */
  olderCounts?: Signals["counts"];
  /** 間隔の最新の受信の時刻（読んだ期間より前に止まっていても分かるように） */
  lastCycleAt: number | null;
  work: ShiftTime;
  now: number;
}

/** 間隔: 受信した値の直近の中央値。無ければ、直近の通過数とかかった時間から出す */
function currentInterval(signals: Signals, base: number): { interval: number | null; estimated: boolean } {
  if (signals.intervals.length > 0) return { interval: median(signals.intervals.slice(-CURRENT_SAMPLES).map((i) => i.value)), estimated: false };
  const last = signals.passes.at(-1);
  if (!last) return { interval: null, estimated: true };
  const since = last.time - Math.max(base * 6, 30) * 1000;
  const first = signals.passes.findIndex((p) => p.time >= since);
  const recent = signals.passes.slice(first);
  const signalCount = recent.slice(1).reduce((sum, p) => sum + p.signals, 0);
  return { interval: signalCount > 0 ? (last.time - recent[0].time) / 1000 / signalCount : null, estimated: true };
}

function slowRuns(intervals: readonly Interval[], base: number, percent: number, limit: number, excluded: readonly Range[], off: readonly Range[]): SlowRun[] {
  const runs: SlowRun[] = [];
  let open = false;
  for (const { time, value: raw, n } of intervals) {
    if (isOff(off, time)) continue;
    // 休憩をはさんだ間隔は、休憩の分を引いて比べる
    const value = workSeconds(time - raw * 1000, time, off);
    // 停止や通信なしをまたいで届いた長い間隔は、遅れに数えない（二重に数えない）
    const slow = value > base * (1 + percent / 100) && value <= limit && !excluded.some((r) => time > r.from && time - base * 1000 < r.to);
    const last = runs[runs.length - 1];
    if (slow && open && time - last.to <= limit * 1000) {
      Object.assign(last, { to: time, max: Math.max(last.max, value), lost: last.lost + (value - base) * n });
    } else if (slow) {
      runs.push({ from: time - value * 1000, to: time, max: value, lost: (value - base) * n });
    }
    open = slow;
  }
  return runs;
}

/**
 * from〜now の、停止と通信なしの範囲。停止からは、通信なしの時間と、まだどちらか分からない時間（confirmedAt より後）を除く。
 * 長さは off（休憩と直の外）を除いて数える。from が null（数え始める時刻がない）なら、どちらも無し。
 */
export function troubleRanges(input: { passTimes: readonly number[]; receipts: readonly number[]; periodic: boolean; limit: number; offlineSeconds: number; from: number | null; confirmedAt: number; now: number; off: readonly Range[] }): { stops: Trouble[]; offlineRanges: Trouble[] } {
  const { passTimes, receipts, periodic, limit, offlineSeconds, from, confirmedAt, now, off } = input;
  if (from === null) return { stops: [], offlineRanges: [] };
  const offlineRanges = periodic ? gapRanges(receipts.filter((t) => t >= from), from, now, offlineSeconds) : [];
  const unknown = confirmedAt < now ? [{ from: confirmedAt, to: now }] : [];
  const gaps = gapRanges(passTimes.filter((t) => t >= from), from, now, limit);
  return { stops: longerThan(excludeRanges(gaps, [...offlineRanges, ...unknown]), limit, off), offlineRanges: longerThan(offlineRanges, offlineSeconds, off) };
}

/** 働く時間が seconds を超える範囲だけを残す */
const longerThan = (ranges: readonly Range[], seconds: number, off: readonly Range[]): Trouble[] =>
  ranges.flatMap((range) => workPart(range, off) ?? []).filter((part) => part.seconds > seconds);

export function judgeStation(input: StationInput): StationView {
  const { line, station, stage, signals, lastSeen, work, now } = input;
  const { off } = work;
  const base = stationBase(line, station);
  const limit = stopLimit(line, station);
  const offlineSeconds = line.offlineSeconds;
  const periodic = offlineSeconds > 0 && [signals.counts, input.olderCounts ?? []].some((counts) => sendsWhileIdle(counts, offlineSeconds));
  const lost = periodic && lastSeen !== null && workSeconds(lastSeen, now, off) > offlineSeconds;
  // 物が通らない間も送る機器は、最後の受信までは生きていたと分かる。その後は、停止か通信なしかまだ分からない
  const confirmedAt = periodic && lastSeen !== null ? Math.min(now, lastSeen) : now;
  const passTimes = signals.passes.map((p) => p.time);
  // 通過がまったく読めていなければ、0 を受け取り始めた時刻から止まっていたとみなす
  // この直の受信がまだ無くても停止と分かるように、読んだ期間より前の通過も見る
  const older = input.olderCounts?.filter((c) => c.value > 0.5).at(-1)?.time ?? null;
  const known = [passTimes.at(-1) ?? null, older, input.lastCycleAt].filter((t): t is number => t !== null);
  const lastPass = known.length > 0 ? Math.max(...known) : periodic ? (signals.receipts[0] ?? null) : null;

  const judge = (): PartState => {
    if (!isMeasured(station)) return "none";
    if (input.missing) return "unset";
    if (isOff(off, now)) return "rest";
    if (lost) return "offline";
    if (lastPass === null) return "waiting";
    // 直の外をはさんだ直の始まりは、この直から数える（前の直の終わりの分で、始業と同時に「停止」にしない）
    const since = isOff(off, work.start - 1) ? Math.max(lastPass, work.start) : lastPass;
    if (workSeconds(since, confirmedAt, off) > limit) return "stop";
    return "ok";
  };
  let state = judge();
  const { interval, estimated } = currentInterval(signals, base);
  if (state === "ok" && interval !== null) {
    const rate = line.tolerancePercent / 100;
    state = interval > base * (1 + rate) ? "slow" : interval < base * (1 - rate) ? "fast" : "ok";
  }

  // 一度も受信していない号機は、数え始めない
  const from = lastPass === null ? null : work.start;
  const { stops, offlineRanges } = troubleRanges({ passTimes, receipts: signals.receipts, periodic, limit, offlineSeconds, from, confirmedAt, now, off });
  const intervals = signals.intervals.filter((i) => i.time >= work.start);
  const slows = slowRuns(intervals, base, line.tolerancePercent, limit, [...stops, ...offlineRanges], off);
  const offlineSince = state === "offline" && lastSeen !== null ? (workPart({ from: lastSeen, to: now }, off)?.from ?? lastSeen) : null;

  const halted = state !== "ok" && state !== "slow" && state !== "fast";
  return { station, stage, state, base, limit, interval: halted ? null : interval, estimated, signals, periodic, lastPass, lastSeen, stops, slows, offlineRanges, offlineSince };
}

export interface LineSummary {
  state: PartState;
  /** 出口の工程（計測が無ければ null） */
  stage: LineStage | null;
  outputs: StationView[];
  /** 今の間隔と基準（秒）。並列は、動いている号機の速度の合計から出す */
  interval: number | null;
  base: number;
  /** ライン速度（%） */
  speed: number | null;
  /** この直の生産数 */
  produced: number | null;
  /** 今の時刻までに、目標の通りならできている数（目標が無ければ null） */
  planned: number | null;
  /** 停止・遅れの回数と、失った時間（秒） */
  troubles: number;
  lostSeconds: number;
}

/** 並列の間隔をまとめる（速度の合計の逆数） */
const parallel = (values: readonly number[]) => (values.length > 0 ? 1 / values.reduce((sum, v) => sum + 1 / v, 0) : null);

export const passedSince = (passes: readonly Pass[], from: number, until = Number.POSITIVE_INFINITY) =>
  passes.reduce((sum, p) => (p.time >= from && p.time <= until ? sum + p.signals : sum), 0);

function lineState(outputs: readonly StationView[]): PartState {
  const known = outputs.filter((v) => v.state !== "unset" && v.state !== "none");
  if (outputs.length === 0) return "none";
  if (known.length === 0) return "unset";
  if (known.some((v) => v.state === "rest")) return "rest";
  if (known.every((v) => v.state === "offline")) return "offline";
  const online = known.filter((v) => v.state !== "offline");
  if (online.every((v) => v.state === "stop")) return "stop";
  if (known.some((v) => v.state === "stop" || v.state === "offline")) return "partial";
  return (["slow", "fast", "ok"] as const).find((state) => known.some((v) => v.state === state)) ?? "waiting";
}

/** 重なる・接する範囲を 1 つにまとめる */
function mergeRanges(ranges: readonly Range[]): Range[] {
  const merged: Range[] = [];
  for (const { from, to } of [...ranges].sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && from <= last.to) last.to = Math.max(last.to, to);
    else merged.push({ from, to });
  }
  return merged;
}

const intersect = (a: readonly Range[], b: readonly Range[]) => excludeRanges(a, excludeRanges(a, b));

/** 出口の停止・遅れ。並列の停止は、全号機が止まった（か通信なしの）時間だけ。全号機が通信なしの時間は入れない */
function lineTroubles(outputs: readonly StationView[], off: readonly Range[]): { troubles: number; lostSeconds: number } {
  const views = outputs.filter((v) => v.state !== "unset");
  if (views.length === 0) return { troubles: 0, lostSeconds: 0 };
  const limit = Math.max(...views.map((v) => v.limit));
  const down = views.map((v) => [...v.stops, ...v.offlineRanges]).reduce<Range[]>((all, next) => intersect(all, next), [{ from: 0, to: Number.MAX_SAFE_INTEGER }]);
  const allOffline = views.map((v) => v.offlineRanges).reduce<Range[]>((all, next) => intersect(all, next), [{ from: 0, to: Number.MAX_SAFE_INTEGER }]);
  const stops = views.length === 1 ? views[0].stops : longerThan(mergeRanges(excludeRanges(down, allOffline)), limit, off);
  const slows = views.flatMap((v) => v.slows);
  return {
    troubles: stops.length + (views.length === 1 ? slows.length : mergeRanges(slows).length),
    lostSeconds: stops.reduce((s, r) => s + r.seconds, 0) + slows.reduce((s, r) => s + r.lost, 0) / views.length,
  };
}

/** この直の目標を、働く時間に均等に割ったときの、今の時刻までの数 */
function plannedCount(target: number | null, work: ShiftTime, now: number): number | null {
  const total = workSeconds(work.start, work.end, work.off);
  return target && total > 0 ? Math.round((target * workSeconds(work.start, Math.min(now, work.end), work.off)) / total) : null;
}

export function summarizeLine(line: Line, views: readonly StationView[], work: ShiftTime, now: number): LineSummary {
  const stage = outputStage(line);
  const outputs = views.filter((v) => v.stage.id === stage?.id && isMeasured(v.station));
  const state = lineState(outputs);
  const interval = parallel(outputs.flatMap((v) => (v.interval === null ? [] : [v.interval])));
  const base = parallel(outputs.map((v) => v.base)) ?? line.baseSeconds;
  const stopped = state === "stop";
  const counted = outputs.filter((v) => v.state !== "unset");
  return {
    state,
    stage,
    outputs,
    interval,
    base,
    speed: stopped ? 0 : interval === null ? null : (base / interval) * 100,
    produced: counted.length === 0 ? null : counted.reduce((sum, v) => sum + passedSince(v.signals.passes, work.start) * v.station.perSignal, 0),
    planned: plannedCount(line.shiftTarget, work, now),
    ...lineTroubles(outputs, work.off),
  };
}

export interface HistoryRow {
  time: number;
  stationId: string;
  /** 場所（工程と号機） */
  place: string;
  text: string;
  kind: "stop" | "slow" | "offline";
  ongoing: boolean;
}

export function formatSeconds(value: number | null): string {
  if (value === null) return "—";
  if (value >= 100) return formatDuration(value);
  return `${value.toFixed(value < 1 ? 2 : 1)}秒`;
}

/** 停止・遅れ・通信なしの記録（新しい順） */
export function historyRows(views: readonly StationView[]): HistoryRow[] {
  const rows = views.flatMap((view) => {
    const common = { stationId: view.station.id, place: placeName(view.stage, view.station) };
    const lastStop = view.stops.at(-1);
    const list: HistoryRow[] = [
      ...view.stops.map((r) => ({ ...common, time: r.from, kind: "stop" as const, text: `停止 ${formatDuration(r.seconds)}`, ongoing: view.state === "stop" && r === lastStop })),
      ...view.slows.map((r) => ({ ...common, time: r.from, kind: "slow" as const, text: `遅れ（最大 ${formatSeconds(r.max)}、失った時間 ${formatDuration(r.lost)}）`, ongoing: false })),
      ...view.offlineRanges.map((r) => ({ ...common, time: r.from, kind: "offline" as const, text: `通信なし ${formatDuration(r.seconds)}`, ongoing: false })),
    ];
    const since = view.offlineSince;
    if (since !== null) {
      // 今の通信なしは 1 行にする（読んだ区間の範囲と重ねて出さない）
      const past = list.filter((row) => !(row.kind === "offline" && row.time >= since - 60_000));
      return [...past, { ...common, time: since, kind: "offline" as const, text: "受信なし", ongoing: true }];
    }
    return list;
  });
  return rows.sort((a, b) => b.time - a.time);
}
