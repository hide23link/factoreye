import { parseClock } from "../components/line/shift-edit";
import { switchSlotPatch } from "./widget-sensor-slots";
import type { Widget } from "../types";
import { describe, expect, it } from "vitest";

import type { Shift } from "../types";
import { toSignals, type Sample } from "./line-data";
import { newLine } from "./line-definition";
import { historyRows, judgeStation, summarizeLine } from "./line-state";
import { freeShift, offRanges, parseBreaks, shiftAt, shiftProblem, shiftTime, workSeconds } from "./shifts";

/** 日本時間の時刻（2026-12-day）。端末の時刻に左右されないように、+09:00 を付けて作る */
const jst = (day: number, clock: string) => Date.parse(`2026-12-${day}T${clock}:00+09:00`);
const shift = (name: string, start: string, end: string, breaks = ""): Shift => ({ name, start, end, breaks: parseBreaks(breaks) ?? [] });
const DAY_SHIFT = [shift("昼勤", "08:00", "17:00", "12:00-13:00")];
const NIGHT = [shift("夜勤", "22:00", "06:00", "23:50-00:20, 02:00-02:45")];

describe("直の時間", () => {
  it("今の直は、日本時間で数える。直の外は、直前に始まった直", () => {
    expect(shiftAt(DAY_SHIFT, jst(24, "10:00"))).toEqual({ start: jst(24, "08:00"), end: jst(24, "17:00") });
    expect(shiftAt(DAY_SHIFT, jst(24, "07:00")).start).toBe(jst(23, "08:00"));
    // 直を保存していなければ、昼勤 08:00〜17:00
    expect(shiftAt([], jst(24, "10:00")).start).toBe(jst(24, "08:00"));
  });

  it("日をまたぐ直は、0 時を過ぎても前の日に始まった直", () => {
    expect(shiftAt(NIGHT, jst(24, "05:10"))).toEqual({ start: jst(23, "22:00"), end: jst(24, "06:00") });
  });

  it("日をまたぐ直と休憩: 働く時間は、休憩と直の外を除く", () => {
    const from = jst(23, "21:00");
    const to = jst(24, "07:00");
    // 8 時間 − 休憩 30 分 − 45 分
    expect(workSeconds(from, to, offRanges(NIGHT, from, to))).toBe(8 * 3600 - 75 * 60);
    expect(workSeconds(jst(23, "23:45"), jst(24, "00:30"), offRanges(NIGHT, from, to))).toBe(15 * 60);
  });

  it("直の開始をまたぐ休憩は、直の頭を削る", () => {
    const shifts = [shift("昼勤", "08:00", "17:00", "07:50-08:10")];
    const off = offRanges(shifts, jst(24, "07:00"), jst(24, "09:00"));
    expect(workSeconds(jst(24, "07:00"), jst(24, "09:00"), off)).toBe(50 * 60);
  });

  it("重なりと名前を確かめ、空いた時間に直を足す", () => {
    expect(shiftProblem([...DAY_SHIFT, ...NIGHT])).toBeNull();
    expect(shiftProblem([...NIGHT, shift("朝", "05:00", "09:00")])).toMatch(/重なって/);
    expect(shiftProblem([shift(" ", "08:00", "17:00")])).toMatch(/名前/);
    expect(freeShift(DAY_SHIFT)).toEqual({ name: "1直", start: "17:00", end: "01:00", breaks: [] });
    expect(freeShift([shift("終日", "00:00", "00:00")])).toBeNull();
  });

  it("休憩の入力は、形が違えば受け付けない", () => {
    expect(parseBreaks("9:00〜9:10、12:00-13:00")).toEqual([{ start: "09:00", end: "09:10" }, { start: "12:00", end: "13:00" }]);
    expect(parseBreaks("")).toEqual([]);
    expect(parseBreaks("12:00")).toBeNull();
    expect(parseBreaks("12:00-12:00")).toBeNull();
  });
});

/** from〜to に、10 秒ごとに 1 個 */
const passing = (from: number, to: number): Sample[] => Array.from({ length: (to - from) / 10_000 + 1 }, (_, i) => ({ time: from + i * 10_000, n: 1, sum: 1, min: 1, avg: 1, max: 1 }));

function read(shifts: Shift[], samples: Sample[], now: number, target: number | null = null) {
  const line = { ...newLine("a"), shiftTarget: target };
  const station = { ...line.stages[0].stations[0], countSensorId: "c" };
  line.stages[0].stations = [station];
  const signals = toSignals(samples, null);
  const work = shiftTime(shifts, now);
  const view = judgeStation({ line, station, stage: line.stages[0], signals, missing: false, lastSeen: signals.receipts.at(-1) ?? null, lastCycleAt: null, work, now });
  return { view, summary: summarizeLine(line, [view], work, now) };
}

describe("休憩・時間外と停止", () => {
  it("休憩中は「休憩・時間外」で、休憩の時間は停止にしない", () => {
    const before = passing(jst(24, "08:00"), jst(24, "12:00"));
    const rest = read(DAY_SHIFT, before, jst(24, "12:30"));
    expect(rest.summary).toMatchObject({ state: "rest", troubles: 0, lostSeconds: 0 });
    // 休憩の直後は、まだ停止ではない。停止の時間は 13:00 から数える
    expect(read(DAY_SHIFT, before, jst(24, "13:00") + 20_000).summary.state).not.toBe("stop");
    const stopped = read(DAY_SHIFT, before, jst(24, "13:05"));
    expect(stopped.summary).toMatchObject({ state: "stop", troubles: 1, lostSeconds: 300 });
    expect(historyRows([stopped.view])[0]).toMatchObject({ time: jst(24, "13:00"), text: "停止 5分0秒", ongoing: true });
  });

  it("日をまたぐ直: 前の日からの生産を数え、休憩をはさんだ停止は、休憩を除いた時間", () => {
    const samples = [...passing(jst(23, "22:00"), jst(23, "23:45")), ...passing(jst(24, "00:25"), jst(24, "00:30"))];
    const { view, summary } = read(NIGHT, samples, jst(24, "00:30"), 1000);
    expect(summary.produced).toBe(samples.length);
    // 23:45〜23:50 と 00:20〜00:25
    expect(view.stops).toEqual([{ from: jst(23, "23:45"), to: jst(24, "00:25"), seconds: 600 }]);
    // 22:00〜00:30 の働く時間 120 分 ÷ 直の 405 分
    expect(summary.planned).toBe(Math.round((1000 * 120) / 405));
  });

  it("始業の直後は、前の直の終わりの分で停止にしない", () => {
    const { summary } = read(DAY_SHIFT, passing(jst(23, "16:00"), jst(23, "16:50")), jst(24, "08:00") + 10_000);
    expect(summary).toMatchObject({ state: "ok", troubles: 0 });
    expect(read(DAY_SHIFT, passing(jst(23, "16:00"), jst(23, "16:50")), jst(24, "08:05")).summary.state).toBe("stop");
  });

  it("続いている直では、切り替わりの直後も停止のまま", () => {
    const shifts = [shift("昼", "08:00", "20:00"), shift("夜", "20:00", "08:00")];
    expect(read(shifts, passing(jst(24, "19:00"), jst(24, "19:30")), jst(24, "20:00") + 10_000).summary.state).toBe("stop");
  });

  it("通信なしも、休憩と直の外の時間は数えない", () => {
    // 通過がない間も 0 を 10 秒ごとに送る機器。12:00 に電源を切り、休憩明け
    const sent = passing(jst(24, "11:00"), jst(24, "12:00")).map((s, i) => (i % 2 ? { ...s, sum: 0, min: 0, avg: 0, max: 0 } : s));
    expect(read(DAY_SHIFT, sent, jst(24, "13:00") + 10_000).summary.state).not.toBe("offline");
    expect(read(DAY_SHIFT, sent, jst(24, "13:01")).summary.state).toBe("offline");
  });

  it("前の直の生産と停止は、この直に数えない", () => {
    const { summary } = read(DAY_SHIFT, passing(jst(23, "16:00"), jst(23, "16:10")), jst(24, "08:00") + 10_000);
    expect(summary).toMatchObject({ produced: 0, troubles: 0 });
  });
});

describe("parseClock", () => {
  it("区切りのない時刻と、時だけの入力も読む", () => {
    expect(["800", "8", "1730", "130", "翌1:00"].map(parseClock)).toEqual([480, 480, 1050, 90, 60]);
    expect(["2500", "8:7", "abc"].map(parseClock)).toEqual([undefined, undefined, undefined]);
  });
});

describe("switchSlotPatch", () => {
  const monitor = (sensorIds: string[], countSensorIds: string[]) => ({ type: "LineMonitor", config: { sensorIds, countSensorIds } }) as unknown as Widget;

  it("間隔と通過数の間で移し、代表のセンサーも直す", () => {
    expect(switchSlotPatch(monitor(["a"], ["b"]), "a")).toEqual({ sensorId: null, config: { sensorIds: [], countSensorIds: ["b", "a"] } });
    expect(switchSlotPatch(monitor([], ["b"]), "b")).toEqual({ sensorId: "b", config: { sensorIds: ["b"], countSensorIds: [] } });
  });

  it("移す先が 2 つ埋まっていれば移さない", () => {
    expect(switchSlotPatch(monitor(["a"], ["b", "c"]), "a")).toBeNull();
  });
});
