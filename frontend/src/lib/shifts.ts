/**
 * 直と休憩の計算（画面を持たない）。今の直の始まりと、休憩・時間外の範囲を出す。
 * 直の時刻 "HH:MM" は、端末の時刻に関係なく日本時間。終了が開始より前なら日をまたぐ（同じなら 24 時間）。
 * 休日は区別しない（毎日、同じ直とする）。
 *
 * 【誰が使うか】hooks/useLineData.ts、lib/line-state.ts、ラインの部品と設定の窓。
 */
import type { Shift } from "../types";
import { excludeRanges, type Range } from "./line-monitor";

export const MAX_SHIFTS = 4;
export const MAX_BREAKS = 8;

/** 直をまだ保存していないときの値 */
export const DEFAULT_SHIFTS: Shift[] = [{ name: "昼勤", start: "08:00", end: "17:00", breaks: [{ start: "12:00", end: "13:00" }] }];

export const effectiveShifts = (shifts: Shift[]): Shift[] => (shifts.length > 0 ? shifts : DEFAULT_SHIFTS);

const MINUTE = 60_000;
const DAY_MINUTES = 1440;
const DAY = DAY_MINUTES * MINUTE;
/** 日本は夏時間がないので、固定の差でよい */
const JST_OFFSET = 9 * 3_600_000;

const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
const clockOf = (minutes: number) => [Math.floor(minutes / 60) % 24, minutes % 60].map((n) => String(n).padStart(2, "0")).join(":");
/** from の時刻から to の時刻までの分（日をまたいでもよい） */
const minutesBetween = (from: string, to: string) => (minutesOf(to) - minutesOf(from) + DAY_MINUTES) % DAY_MINUTES;
const lengthOf = (shift: Shift) => minutesBetween(shift.start, shift.end) || DAY_MINUTES;
const jstMidnight = (time: number) => Math.floor((time + JST_OFFSET) / DAY) * DAY - JST_OFFSET;

/** 今の直。直の外なら、直前の直（いちばん最近に始まった直） */
export function shiftAt(shifts: Shift[], now: number): { start: number; end: number } {
  const windows = effectiveShifts(shifts).map((shift) => {
    const today = jstMidnight(now) + minutesOf(shift.start) * MINUTE;
    const start = today > now ? today - DAY : today;
    return { start, end: start + lengthOf(shift) * MINUTE };
  });
  return windows.reduce((latest, next) => (next.start > latest.start ? next : latest));
}

/** その日に始まる直の、働く時間（休憩を除いた範囲） */
function workRanges(shift: Shift, midnight: number): Range[] {
  const start = midnight + minutesOf(shift.start) * MINUTE;
  const breaks = shift.breaks.flatMap((rest) => {
    const from = start + minutesBetween(shift.start, rest.start) * MINUTE;
    const length = minutesBetween(rest.start, rest.end) * MINUTE;
    // 直の開始より前に始まる休憩（例: 8:00 の直に 7:50〜8:10）も、直の頭を削れるように、1 日前の分も引く
    return [from - DAY, from].map((at) => ({ from: at, to: at + length }));
  });
  return excludeRanges([{ from: start, to: start + lengthOf(shift) * MINUTE }], breaks);
}

/** from〜to のうち、休憩と直の外の範囲 */
export function offRanges(shifts: Shift[], from: number, to: number): Range[] {
  const work: Range[] = [];
  for (let day = jstMidnight(from) - DAY; day <= to; day += DAY) work.push(...effectiveShifts(shifts).flatMap((shift) => workRanges(shift, day)));
  return excludeRanges([{ from, to }], work);
}

export const isOff = (off: readonly Range[], time: number) => off.some((r) => r.from <= time && time < r.to);

/** 停止や通信なしの範囲。seconds は、休憩と直の外を除いた秒数 */
export interface Trouble extends Range {
  seconds: number;
}

/** range のうち働く時間。始まりと終わりは働く時間まで詰める。働く時間が無ければ null */
export function workPart(range: Range, off: readonly Range[]): Trouble | null {
  // 24 時間分の間隔を 1 秒ごとに測るので、重ならない範囲は先に省く
  const pieces = excludeRanges([range], off.filter((o) => o.from < range.to && o.to > range.from));
  if (pieces.length === 0) return null;
  return { from: pieces[0].from, to: pieces[pieces.length - 1].to, seconds: pieces.reduce((sum, p) => sum + (p.to - p.from), 0) / 1000 };
}

export const workSeconds = (from: number, to: number, off: readonly Range[]) => workPart({ from, to }, off)?.seconds ?? 0;

/** 画面の計算に使う、今の直と、休憩・時間外の範囲（前日より前の受信も測れるように、2 日前から直の終わりまで） */
export interface ShiftTime {
  start: number;
  end: number;
  off: Range[];
}

export function shiftTime(shifts: Shift[], now: number): ShiftTime {
  const { start, end } = shiftAt(shifts, now);
  return { start, end, off: offRanges(shifts, now - 2 * DAY, Math.max(end, now) + 1000) };
}

/** 休憩の入力（例: "12:00-13:00, 15:00-15:10"）。形が違う・長さがない・多すぎるときは null */
export function parseBreaks(text: string): Shift["breaks"] | null {
  const parts = text.split(/[,、]/).map((part) => part.trim()).filter(Boolean);
  const breaks = parts.flatMap((part) => {
    const found = /^([01]?\d|2[0-3]):([0-5]\d)\s*[-〜~]\s*([01]?\d|2[0-3]):([0-5]\d)$/.exec(part);
    if (!found) return [];
    const [start, end] = [`${found[1].padStart(2, "0")}:${found[2]}`, `${found[3].padStart(2, "0")}:${found[4]}`];
    return start === end ? [] : [{ start, end }];
  });
  return breaks.length === parts.length && parts.length <= MAX_BREAKS ? breaks : null;
}

export const formatBreaks = (breaks: Shift["breaks"]) => breaks.map((rest) => `${rest.start}-${rest.end}`).join(", ");

const usedMinutes = (shift: Shift) => Array.from({ length: lengthOf(shift) }, (_, i) => (minutesOf(shift.start) + i) % DAY_MINUTES);

export function shiftsOverlap(shifts: readonly Shift[]): boolean {
  const all = shifts.flatMap(usedMinutes);
  return all.length !== new Set(all).size;
}

/** 追加する直。空いている時間の先頭から、長くて 8 時間。空きがなければ null */
export function freeShift(shifts: readonly Shift[]): Shift | null {
  const used = new Set(shifts.flatMap(usedMinutes));
  const free = (minute: number) => !used.has(minute % DAY_MINUTES);
  const all = Array.from({ length: DAY_MINUTES }, (_, i) => i);
  const start = used.size === 0 ? 0 : all.find((m) => free(m) && !free(m + DAY_MINUTES - 1));
  if (start === undefined) return null;
  let length = 1;
  while (length < 480 && free(start + length)) length++;
  let number = 1;
  while (shifts.some((shift) => shift.name === `${number}直`)) number++;
  return { name: `${number}直`, start: clockOf(start), end: clockOf(start + length), breaks: [] };
}

/** 保存する前の確認。問題があれば、直す場所が分かる文を返す */
export function shiftProblem(shifts: readonly Shift[]): string | null {
  if (shifts.some((shift) => !shift.name.trim())) return "直の名前を入れてください";
  return shiftsOverlap(shifts) ? "直の時間が重なっています。開始と終了を直してください" : null;
}
