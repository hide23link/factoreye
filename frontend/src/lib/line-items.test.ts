import { describe, expect, it } from "vitest";

import type { LineItem } from "../types";
import type { Sample } from "./line-data";
import { codeName, limitsOf, readItem, type ItemSensor, type ItemSource } from "./line-items";

const NOW = 1_000_000;
/** 10 秒ごとの受信。最後が NOW - 10 秒 */
const samples = (...values: number[]): Sample[] => values.map((v, i) => ({ time: NOW - (values.length - i) * 10_000, n: 1, sum: v, min: v, avg: v, max: v }));
const sensor = (over: Partial<ItemSensor> = {}): ItemSensor => ({ unit: "℃", thresholdMinWarning: null, thresholdMinCritical: null, thresholdMaxWarning: null, thresholdMaxCritical: null, ...over });
const item = (kind: LineItem["kind"], codes = ""): LineItem => ({ id: "i", kind, name: "項目", sensorId: "s", codes });
const read = (source: Partial<ItemSource> & { item: LineItem }, lost = false) => readItem({ sensor: sensor(), samples: [], latest: undefined, ...source }, { from: 0, until: lost ? NOW - 10_000 : NOW, lost, width: 10 });

describe("測定値の範囲", () => {
  it("軽故障と重故障の内側を、上限・下限にする", () => {
    expect(limitsOf(sensor({ thresholdMinWarning: 20, thresholdMinCritical: 10, thresholdMaxWarning: 80, thresholdMaxCritical: 90 }))).toEqual({ lo: 20, hi: 80 });
    expect(limitsOf(sensor())).toEqual({ lo: null, hi: null });
  });

  it("範囲外は注意。戻った分も、いちばん外れた値を付けて残す", () => {
    const view = read({ item: item("value"), sensor: sensor({ thresholdMaxWarning: 80 }), samples: samples(70, 85, 90, 75) });
    expect(view).toMatchObject({ bad: false, text: "75℃" });
    expect(view.records).toEqual([{ from: NOW - 30_000, to: NOW - 10_000, key: "high", worst: 90, ongoing: false, recovered: true }]);
  });

  it("通信なしの値は「—」。途切れた範囲外は、復旧にしない", () => {
    const view = read({ item: item("value"), sensor: sensor({ thresholdMinWarning: 50 }), samples: samples(60, 40) }, true);
    expect(view).toMatchObject({ value: null, bad: false, text: "—" });
    expect(view.records).toMatchObject([{ key: "low", ongoing: false, recovered: false }]);
  });

  it("センサーが無ければ「未設定」", () => {
    expect(read({ item: item("value"), sensor: undefined })).toMatchObject({ text: "未設定", records: [] });
  });
});

describe("信号", () => {
  it("異常コードは名前で出し、コードが変われば記録を分ける", () => {
    const view = read({ item: item("alarm", "1＝過負荷、2=扉が開"), samples: samples(0, 1, 2, 2) });
    expect(view).toMatchObject({ bad: true, text: "扉が開" });
    expect(view.records.map((r) => [r.key, r.ongoing])).toEqual([["1", false], ["2", true]]);
    expect(codeName("1=過負荷", 9)).toBe("コード9");
  });

  it("変わったときだけ送る運転信号は、次の値が届くまで続いているとみなす", () => {
    const view = read({ item: item("run"), latest: { time: NOW - 500_000, value: 0 } });
    expect(view).toMatchObject({ bad: true, text: "停止" });
    expect(view.records).toMatchObject([{ from: NOW - 500_000, to: NOW, ongoing: true }]);
  });
});
