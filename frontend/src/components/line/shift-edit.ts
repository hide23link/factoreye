/**
 * 直と休憩の帯で使う時刻の計算（画面を持たない）。帯の目盛りは「0 時からの分」で、翌日は 1440 以上になる。
 *
 * 【誰が使うか】ShiftFields.tsx。
 */
import type { Shift } from "../../types";

export const DAY_MINUTES = 1440;

type Break = Shift["breaks"][number];
export interface Span {
  from: number;
  to: number;
}

const wrap = (minutes: number) => ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;

export const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

export const clockOf = (minutes: number) => [Math.floor(wrap(minutes) / 60), wrap(minutes) % 60].map((n) => String(n).padStart(2, "0")).join(":");

/** 帯に出す時刻。例: 480 → "8:00"、1500 → "翌1:00" */
export function formatAxis(minutes: number): string {
  const clock = clockOf(minutes).replace(/^0/, "");
  return minutes >= DAY_MINUTES ? `翌${clock}` : clock;
}

/** "8:30"・"翌1:00"・"830"・"8"・全角でも読む。読めなければ undefined */
export function parseClock(text: string): number | undefined {
  const found = /^翌?\s*([01]?\d|2[0-3])(?:[:時]([0-5]\d)?分?|([0-5]\d))?$/.exec(text.normalize("NFKC").trim());
  return found ? Number(found[1]) * 60 + Number(found[2] ?? found[3] ?? 0) : undefined;
}

/** 時刻 minutes を、low から 24 時間の範囲の値にする（帯の上で隣のつまみを越えないように） */
export const atOrAfter = (minutes: number, low: number) => low + wrap(minutes - low);

/** 直の時間帯。終了が開始以下なら翌日まで（同じなら 24 時間） */
export function shiftSpan(shift: Shift): Span {
  const from = minutesOf(shift.start);
  const to = atOrAfter(minutesOf(shift.end), from + 1);
  return { from, to };
}

/** 直の帯の上の、休憩の位置。直の少し前に始まる休憩（8:00 の直の 7:50）は、直の前に置く */
export function breakSpan(shift: Shift, rest: Break): Span {
  const { from: start, to: end } = shiftSpan(shift);
  let from = atOrAfter(minutesOf(rest.start), start);
  if (from >= end && from - start > DAY_MINUTES / 2) from -= DAY_MINUTES;
  return { from, to: from + wrap(minutesOf(rest.end) - minutesOf(rest.start)) };
}

/** 直を、休憩ごと delta 分ずらす */
export function moveShift(shift: Shift, delta: number): Shift {
  const move = (clock: string) => clockOf(minutesOf(clock) + delta);
  return { ...shift, start: move(shift.start), end: move(shift.end), breaks: shift.breaks.map((rest) => ({ start: move(rest.start), end: move(rest.end) })) };
}
