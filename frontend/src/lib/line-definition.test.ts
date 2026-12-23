import { describe, expect, it } from "vitest";

import type { Widget } from "../types";
import { copyLine, lineProblem, linesFromMonitors, moved, newLine, stopLimit } from "./line-definition";

describe("ラインの定義", () => {
  it("停止とみなすのは、停止の秒数と基準の間隔の 2.5 倍の長い方（号機の基準があればそれで）", () => {
    const line = { ...newLine("a"), baseSeconds: 10, stopSeconds: 30 };
    const station = line.stages[0].stations[0];
    expect(stopLimit(line, station)).toBe(30);
    expect(stopLimit(line, { ...station, baseSeconds: 60 })).toBe(150);
  });

  it("複製は ID をすべて新しくし、出口の工程は同じ順番にする", () => {
    const line = newLine("a");
    const copy = copyLine({ ...line, outputStageId: line.stages[0].id });
    expect(copy.id).not.toBe(line.id);
    expect(copy.stages[0].stations[0].id).not.toBe(line.stages[0].stations[0].id);
    expect(copy.outputStageId).toBe(copy.stages[0].id);
  });

  it("端では動かさず、名前が空なら保存できない", () => {
    expect(moved([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moved([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(lineProblem([newLine("a")])).toBeNull();
    expect(lineProblem([newLine(" ")])).toMatch(/名前/);
  });
});

describe("今の「ラインモニター」の読み替え", () => {
  const widget = (config: Widget["config"]) => ({ type: "LineMonitor", config }) as Widget;
  const name = (id: string) => (id === "gone" ? undefined : `センサー${id}`);

  it("地点が工程になり、削除されたセンサーは外す。同じセンサーの組は 1 本にする", () => {
    const old = widget({ sensorIds: ["a", "gone"], countSensorIds: ["c"], lineBaseSeconds: 7.5, lineTargetCount: 3000 });
    const lines = linesFromMonitors([old, old, widget({ sensorIds: ["gone"] })], name);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ name: "生産ライン1", baseSeconds: 7.5, stopSeconds: 25, offlineSeconds: 30, shiftTarget: 3000 });
    expect(lines[0].stages.map((s) => [s.name, s.stations[0].cycleSensorId, s.stations[0].countSensorId])).toEqual([["センサーa", "a", "c"]]);
  });
});
