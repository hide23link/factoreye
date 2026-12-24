/**
 * 時間の帯（ダッシュボード上部のつまみ）の目盛りと、値と期間の読み替え。
 * つまみの値は「帯の右端から何時間前か」を負の数で表す（0 = 右端、-6 = 6 時間前）。
 *
 * 【誰が使うか】TimeRangeControls。
 */
import { absoluteRange, type ResolvedRange, type TimeRange } from "./timeRange";

const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
/** 上限の無い構成（self-hosted）で、長い帯の幅と、日付の札でさかのぼれる日数 */
const LONG_RAIL_MS = 30 * DAY;
export const DAY_CHOICES = 90;

export interface TimeScale {
  /** 帯の右端の時刻 */
  end: number;
  /** 帯の幅（時間） */
  hours: number;
  /** つまみの刻み（時間） */
  step: number;
  /** 右端が今か（今なら、右のつまみを端に置くと「動かす」になる） */
  endsNow: boolean;
}

/** 表示の終わりが何日前か（0 = この 24 時間の中） */
export const daysAgo = (bounds: ResolvedRange, now: number) => Math.max(0, Math.floor((now - bounds.to) / DAY));

/** 幅が 1 日以内なら「その日の 24 時間」、それより長ければ保持期間の全体（上限が無ければ 30 日か、表示中の期間まで）を帯にする */
export function timeScale(bounds: ResolvedRange, now: number, maxMs: number): TimeScale {
  if (bounds.to - bounds.from <= DAY) {
    const day = daysAgo(bounds, now);
    return { end: now - day * DAY, hours: 24, step: 1 / 12, endsNow: day === 0 };
  }
  const railMs = Number.isFinite(maxMs) ? maxMs : Math.max(LONG_RAIL_MS, now - bounds.from);
  return { end: now, hours: Math.ceil(railMs / HOUR), step: 1, endsNow: true };
}

export const hoursFromEnd = (time: number, scale: TimeScale) => (time - scale.end) / HOUR;

/** つまみの位置から期間を作る。右端が「今」なら、直近の期間（動き続ける）にする。幅が無ければ null */
export function rangeFromKnobs(from: number, to: number, scale: TimeScale): TimeRange | null {
  if (to <= from) return null;
  if (scale.endsNow && to > -scale.step / 2) return { mode: "relative", durationMs: Math.round((-from * HOUR) / 60_000) * 60_000 };
  return absoluteRange(scale.end + from * HOUR, scale.end + to * HOUR);
}

/** 同じ幅のまま、終わりを days 日前にする（今より先には行かない） */
export function rangeOnDay(bounds: ResolvedRange, days: number, now: number): TimeRange | null {
  const to = Math.min(now, bounds.to - (days - daysAgo(bounds, now)) * DAY);
  return absoluteRange(to - (bounds.to - bounds.from), to);
}
