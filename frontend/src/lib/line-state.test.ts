import { describe, expect, it } from "vitest";

import type { Line } from "../types";
import { tailRange, toSignals, type Sample } from "./line-data";
import { newItem, newLine, newStation } from "./line-definition";
import type { ItemSource } from "./line-items";
import { historyRows, judgeStation, passedSince, summarizeLine, type StationView } from "./line-state";
import type { ShiftTime } from "./shifts";

const NOW = 10_000_000;
/** 休憩も時間外もない直 */
const WORK: ShiftTime = { start: 0, end: NOW * 2, off: [] };
/** 5 秒ごとの受信。agoSeconds 秒前で終わる */
const samples = (value: number, agoSeconds = 0): Sample[] =>
  Array.from({ length: 60 }, (_, i) => ({ time: NOW - (agoSeconds + (59 - i) * 5) * 1000, n: 1, sum: value, min: value, avg: value, max: value }));

function judge(line: Line, count: Sample[] | null, cycle: Sample[] | null, perSignal = 1): StationView {
  const station = { ...line.stages[0].stations[0], countSensorId: "c", cycleSensorId: "t", perSignal };
  line.stages[0].stations = [station];
  const signals = toSignals(count, cycle);
  return judgeStation({ line, station, stage: line.stages[0], signals, missing: false, lastSeen: signals.receipts.at(-1) ?? null, lastCycleAt: null, work: WORK, now: NOW });
}

describe("号機とラインの状態", () => {
  it("1 信号 4 個の号機で 10 回信号が来ると、生産数は 40", () => {
    const line = newLine("a");
    const view = judge(line, samples(1).slice(-10), null, 4);
    expect(passedSince(view.signals.passes, 0)).toBe(10);
    expect(summarizeLine(line, [view], WORK, NOW).produced).toBe(40);
  });

  it("0 を送り続けていた機器が黙ると通信なし、0 が届いていれば停止", () => {
    const idle = [...samples(1, 100), ...samples(0, 40).slice(-12)];
    expect(judge(newLine("a"), idle, null).state).toBe("offline");
    expect(judge(newLine("a"), [...samples(1, 100), ...samples(0).slice(-20)], null).state).toBe("stop");
  });

  it("並列の一部だけが止まっていれば、一部停止", () => {
    const line = newLine("a");
    const running = judge(line, samples(2), samples(10));
    const stopped = { ...running, station: { ...newStation("2号機"), countSensorId: "x" }, state: "stop" as const, interval: null };
    expect(summarizeLine(line, [running, stopped], WORK, NOW).state).toBe("partial");
  });

  it("並列の出口は、1 台の停止をラインの停止にせず、同じ時間を二重に数えない", () => {
    const line = newLine("a");
    const running = judge(line, samples(2), null);
    const halted = (from: number, to: number) => ({ ...running, stops: [{ from, to, seconds: (to - from) / 1000 }] });
    expect(summarizeLine(line, [halted(0, 600_000), { ...running, stops: [] }], WORK, NOW)).toMatchObject({ troubles: 0, lostSeconds: 0 });
    expect(summarizeLine(line, [halted(0, 600_000), halted(300_000, 900_000)], WORK, NOW)).toMatchObject({ troubles: 1, lostSeconds: 300 });
  });

  it("並列の号機がそろって遅いとき、失った時間は台数で割る", () => {
    const line = newLine("a");
    const view = { ...judge(line, samples(2), null), stops: [], slows: [{ from: 0, to: 600_000, max: 20, lost: 300 }] };
    expect(summarizeLine(line, [view, view], WORK, NOW)).toMatchObject({ troubles: 1, lostSeconds: 300 });
  });
});

describe("期間より前の受信を読む範囲", () => {
  it("読んだ期間に、最後の受信より前が 200 区間分あれば要らない", () => {
    expect(tailRange(5_000_000, 0, 5)).toBeNull();
    expect(tailRange(-90_000_000, 0, 5)).toEqual({ from: -91_000_000, to: -89_995_000 });
  });
});

describe("項目（測定値・信号）", () => {
  const sensor = { unit: "℃", thresholdMinWarning: null, thresholdMinCritical: null, thresholdMaxWarning: 80, thresholdMaxCritical: null };
  const source = (kind: ItemSource["item"]["kind"], list: Sample[]): ItemSource => ({ item: { ...newItem(), kind, name: "温度", sensorId: "s" }, sensor, samples: list, latest: undefined });

  function withItems(counted: boolean, items: ItemSource[], agoSeconds = 0): StationView {
    // 通過は 5 秒ごと
    const line = { ...newLine("a"), baseSeconds: 5 };
    const station = { ...line.stages[0].stations[0], countSensorId: counted ? "c" : null, items: items.map((i) => i.item) };
    line.stages[0].stations = [station];
    const signals = toSignals(counted ? samples(1) : null, null);
    return judgeStation({ line, station, stage: line.stages[0], signals, items, missing: false, lastSeen: NOW - agoSeconds * 1000, lastCycleAt: null, work: WORK, now: NOW });
  }
  const line = newLine("a");

  it("運転信号が 0 なら、通過があっても待たずに停止として記録する", () => {
    const view = withItems(true, [source("run", [...samples(1, 10), ...samples(0).slice(-2)])]);
    expect(view.state).toBe("stop");
    // 1 つ目は、直の始まりから最初の通過までの停止
    expect(view.stops).toHaveLength(2);
    expect(view.stops[1].seconds).toBeLessThan(view.limit);
  });

  it("異常の間は停止になり、復旧した異常も履歴に残る", () => {
    expect(withItems(true, [source("alarm", samples(2))]).state).toBe("alarm");
    const recovered = withItems(true, [source("alarm", [...samples(2, 100), ...samples(0).slice(-19)])]);
    expect(recovered.state).toBe("ok");
    expect(historyRows([recovered]).filter((r) => r.kind === "alarm")).toMatchObject([{ text: "異常: コード2", ongoing: false, recovered: true }]);
  });

  it("終わった停止は、通過が戻れば復旧、通信なしで途切れたら不明", () => {
    const stopsOf = (count: Sample[]) => historyRows([judge(newLine("a"), count, null)]).filter((r) => r.kind === "stop" && !r.ongoing && r.time > 0);
    // 0 を送りながら 100 秒停止 → 通過が戻る
    expect(stopsOf([...samples(1, 300), ...samples(0, 200).slice(-19), ...samples(1).slice(-40)])).toMatchObject([{ recovered: true }]);
    // 停止中に通信が切れ、戻ってから通過する
    const cut = [...samples(1, 500), ...samples(0, 300).slice(-39), ...samples(1).slice(-10)];
    expect(stopsOf(cut)).toMatchObject([{ recovered: false }]);
  });

  it("測定値の範囲外は状態を変えず、注意に出す", () => {
    const view = withItems(true, [source("value", samples(90))]);
    expect(view.state).toBe("ok");
    expect(summarizeLine(line, [view], WORK, NOW).warns).toEqual(["工程1: 温度 90℃"]);
  });

  it("項目だけの号機は「測定のみ」か「運転中」。黙れば「通信なし」で、停止にしない", () => {
    expect(withItems(false, [source("value", samples(20))]).state).toBe("meas");
    const running = withItems(false, [source("run", samples(1))]);
    expect(running.state).toBe("run");
    const lost = withItems(false, [source("run", samples(1, 100))], 100);
    expect(lost).toMatchObject({ state: "offline", stops: [] });
    expect(lost.items[0].text).toBe("—");
  });

  it("項目だけのラインは、並列の出口と同じで、一部だけの通信なし・停止は「一部停止」", () => {
    const running = withItems(false, [source("run", samples(1))]);
    const lost = withItems(false, [source("run", samples(1, 100))], 100);
    const stopped = withItems(false, [source("run", samples(0))]);
    const line = newLine("a");
    const state = (views: StationView[]) => summarizeLine({ ...line, stages: [running.stage] }, views.map((v) => ({ ...v, stage: running.stage })), WORK, NOW).state;
    expect(state([running, lost])).toBe("partial");
    expect(state([running, stopped])).toBe("partial");
    expect(state([stopped, lost])).toBe("stop");
    expect(state([lost, lost])).toBe("offline");
    expect(state([running, running])).toBe("run");
  });

  it("号機が動いていても、別の機器の項目が黙れば、その値は「—」", () => {
    const view = withItems(true, [source("value", samples(20, 100)), source("run", samples(1, 100))]);
    expect(view.state).toBe("ok");
    expect(view.items.map((v) => v.text)).toEqual(["—", "—"]);
  });

  it("変わったときだけ送る信号は、何度か切り替わった後に静かでも、値を保つ", () => {
    const toggles = [1, 0, 1, 0].map((value, i) => ({ ...samples(value)[0], time: NOW - (600 - i * 5) * 1000 }));
    const view = withItems(true, [source("run", toggles)]);
    expect(view.items[0].text).toBe("停止");
    expect(view.state).toBe("stop");
  });
});
