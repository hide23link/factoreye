/**
 * ふつうのグラフ・複数のグラフの、見出し帯の「期間のプルダウン」「◀ ▶」「ドラッグで指定」の計算（画面に描かない部分）。
 *
 * そのグラフだけの期間（GraphPeriod）を、ダッシュボード全体の期間より優先する。保存はしない（画面を開き直すと、全体の期間に戻る）。
 * 期間は 2 つの形を取る:
 * - 直近: end が null。右端は今で、時間が進んでも今に追従する
 * - 固定: end に右端の時刻（ミリ秒）。◀ で送った期間・ドラッグで指定した期間
 *
 * 【誰が使うか】hooks/useGraphPeriod.ts（SensorGraphWidget・MultiSensorComparisonWidget）、components/widgets/GraphBand.tsx。
 */
import { panRange, resolveRange, type TimeRange } from "./timeRange";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** そのグラフだけの期間。durationMs = 期間の長さ、end = 右端の時刻（null は今に追従）、custom = ドラッグで指定した期間か */
export interface GraphPeriod {
  durationMs: number;
  end: number | null;
  custom: boolean;
}

/** 期間のプルダウンの選択肢（ユーザー指定 2026-12-22）。長さは ms */
export const PERIOD_OPTIONS: ReadonlyArray<{ label: string; durationMs: number }> = [
  { label: "10分", durationMs: 10 * MINUTE },
  { label: "1時間", durationMs: HOUR },
  { label: "3時間", durationMs: 3 * HOUR },
  { label: "6時間", durationMs: 6 * HOUR },
  { label: "12時間", durationMs: 12 * HOUR },
  { label: "24時間", durationMs: DAY },
  { label: "2日", durationMs: 2 * DAY },
  { label: "7日", durationMs: 7 * DAY },
];

/** ドラッグで指定できる最短の期間（これより短い範囲は無視する） */
export const MIN_PERIOD_MS = MINUTE;

/** 期間を、グラフが読む TimeRange にする（直近は relative、固定は absolute） */
export function periodToRange(period: GraphPeriod): TimeRange {
  if (period.end === null) return { mode: "relative", durationMs: period.durationMs };
  return { mode: "absolute", from: period.end - period.durationMs, to: period.end };
}

/** プルダウンで選んだ期間（直近）。例: selectPeriod(3600000) → { durationMs: 3600000, end: null, custom: false } */
export function selectPeriod(durationMs: number): GraphPeriod {
  return { durationMs, end: null, custom: false };
}

/**
 * ◀（direction = -1）・▶（1）。いま表示している範囲の長さだけ、過去・未来へ送る。
 * 送った先の右端が今に届いたら、直近（今に追従）に戻す。送ると、プルダウンの選択（custom）は、そのまま保つ。
 * current は、いま画面に出している範囲（そのグラフだけの期間か、全体の期間）。
 */
export function shiftPeriod(current: TimeRange, direction: -1 | 1, now: number, maxMs: number, custom: boolean): GraphPeriod {
  const next = panRange(current, direction, now, maxMs);
  const { from, to } = resolveRange(next, now);
  const durationMs = to - from;
  if (to >= now) return { durationMs, end: null, custom };
  return { durationMs, end: to, custom };
}

/** 範囲の右端が今か（直近。固定でも、右端が今に届いているなら今）。▶ を押せるかの判定に使う */
export function isAtLatest(range: TimeRange, now: number): boolean {
  return range.mode === "relative" || range.to >= now;
}

/**
 * 範囲の左端が、これ以上過去へ送れない所か（◀ を押せるかの判定）。モックと同じく「左端 <= データの先頭」で止める。
 * 先頭 = max(earliestMs（データのいちばん古い時刻の目安）, 今 - 保持期間 maxMs)。どちらも無ければ止めない。
 */
export function isAtEarliest(range: TimeRange, now: number, maxMs: number, earliestMs: number | null): boolean {
  const limit = Math.max(earliestMs ?? Number.NEGATIVE_INFINITY, Number.isFinite(maxMs) ? now - maxMs : Number.NEGATIVE_INFINITY);
  return Number.isFinite(limit) && resolveRange(range, now).from <= limit;
}

/** センサー（ids）のうち、いちばん古い登録日時（ミリ秒）。◀ を止める「データの先頭」の目安。センサーが見つからない・日時が読めないときは null */
export function earliestCreatedMs(sensors: ReadonlyArray<{ id: string; createdAt: string }> | undefined, ids: readonly string[]): number | null {
  const times = (sensors ?? []).filter((sensor) => ids.includes(sensor.id)).map((sensor) => Date.parse(sensor.createdAt)).filter(Number.isFinite);
  return times.length > 0 ? Math.min(...times) : null;
}

/** ドラッグで、表示している期間のこの割合に満たない動きは、誤操作として無視する（幅 700px のグラフの約 8px） */
export const MIN_DRAG_FRACTION = 0.012;

/**
 * グラフの上のドラッグで指定した範囲を、期間にする。分に丸める。
 * 1 分に満たない範囲、または表示している期間（visibleMs）の 1.2%（約 8px）に満たない動きは null（無視する）。
 * 例: dragPeriod(10:00:20, 10:02:40, 6時間) → 10:00〜10:03（3 分、固定）。クリックのわずかな揺れは、期間を変えない
 */
export function dragPeriod(from: number, to: number, visibleMs: number): GraphPeriod | null {
  if (!Number.isFinite(from) || !Number.isFinite(to) || !Number.isFinite(visibleMs)) return null;
  if (Math.abs(to - from) < visibleMs * MIN_DRAG_FRACTION) return null;
  const start = Math.round(Math.min(from, to) / MINUTE) * MINUTE;
  const end = Math.round(Math.max(from, to) / MINUTE) * MINUTE;
  if (end - start < MIN_PERIOD_MS) return null;
  return { durationMs: end - start, end, custom: true };
}

/** どんな TimeRange も、ドラッグで指定したのと同じ形（固定・custom）の期間にする（Ctrl/⌘＋ホイールの拡大・縮小で使う） */
export function periodFromRange(range: TimeRange, now: number): GraphPeriod {
  const { from, to } = resolveRange(range, now);
  return { durationMs: to - from, end: range.mode === "relative" ? null : to, custom: true };
}

/** 範囲を、選択欄に出す形にする。長さが選択肢と同じならその選択肢、違えば「指定」。例: 直近 15 分 → 指定（15分） */
export function shownPeriod(range: TimeRange, now: number): GraphPeriod {
  const period = periodFromRange(range, now);
  return { ...period, custom: !PERIOD_OPTIONS.some((option) => option.durationMs === period.durationMs) };
}

/** 期間の長さの文字（プルダウンの「指定（2時間25分）」に使う）。例: 8700000 → 「2時間25分」、172800000 → 「2日」 */
export function describeDuration(durationMs: number): string {
  const minutes = Math.round(durationMs / MINUTE);
  if (minutes >= 2 * 24 * 60 && minutes % (24 * 60) === 0) return `${minutes / (24 * 60)}日`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}分`;
  return rest === 0 ? `${hours}時間` : `${hours}時間${rest}分`;
}

/** プルダウンの選択値の文字。"global"（全体に合わせる）・"custom"（ドラッグで指定）・選択肢の長さ（ミリ秒の文字） */
export type PeriodChoice = "global" | "custom" | string;

/**
 * いまのプルダウンの選択。そのグラフだけの期間が無ければ "global"、ドラッグで指定したなら "custom"、
 * 選択肢の長さと同じなら、その長さ（文字）。送った（◀ ▶）あとも、長さが選択肢と同じなら、その選択肢のまま。
 */
export function currentChoice(period: GraphPeriod | null): PeriodChoice {
  if (period === null) return "global";
  if (period.custom) return "custom";
  return PERIOD_OPTIONS.some((option) => option.durationMs === period.durationMs) ? String(period.durationMs) : "custom";
}
