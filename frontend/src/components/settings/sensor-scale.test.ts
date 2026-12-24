import { describe, expect, it } from "vitest";

import type { Sensor } from "../../types";
import { addLimits, sensorScale } from "./sensor-scale";

const sensor: Sensor = {
  id: "s1",
  name: "CO2",
  ingestKey: "co2",
  unit: "ppm",
  thresholdMinWarning: null,
  thresholdMinCritical: null,
  thresholdMaxWarning: null,
  thresholdMaxCritical: null,
  thresholdDeadBand: 0,
  enabled: true,
  createdAt: "",
  updatedAt: "",
};

describe("addLimits（「上限」「下限」の札を置いたときの値）", () => {
  // 目盛りの 75% に決め打ちすると、今の値を下回って、置いた瞬間にアラームになる
  it.each([594, 0.728, 80.2, 165, -22, 0])("今の値 %d の外側に付ける", (value) => {
    const scale = sensorScale(sensor, value);
    const upper = addLimits(sensor, "upper", scale, value);
    const lower = addLimits(sensor, "lower", scale, value);
    expect(upper?.thresholdMaxWarning).toBeGreaterThan(value);
    expect(upper?.thresholdMaxCritical).toBeGreaterThanOrEqual(upper?.thresholdMaxWarning ?? Infinity);
    expect(lower?.thresholdMinWarning).toBeLessThan(value);
    expect(lower?.thresholdMinCritical).toBeLessThanOrEqual(lower?.thresholdMinWarning ?? -Infinity);
  });
});
