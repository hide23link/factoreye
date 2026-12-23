import { describe, expect, it } from "vitest";

import { assignSensor } from "./widget-sensors";
import type { Sensor, Widget } from "../types";

const widget = { id: "w", type: "LineMonitor", sensorId: null, config: {} } as unknown as Widget;
const sensor = (id: string, unit: string) => ({ id, name: id, unit }) as Sensor;

describe("ラインモニターへのセンサーの割り当て", () => {
  it("単位が秒なら間隔、それ以外は通過数のセンサーにする", () => {
    expect(assignSensor(widget, sensor("a", "秒"), "add")).toMatchObject({ ok: true, sensorId: "a", config: { sensorIds: ["a"] } });
    expect(assignSensor(widget, sensor("b", "個"), "add")).toMatchObject({ ok: true, config: { countSensorIds: ["b"] } });
  });
});
