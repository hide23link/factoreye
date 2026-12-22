import { describe, expect, it } from "vitest";

import { axisSensorNames, sensorKindLabel } from "./axis-kind";

describe("sensorKindLabel（単位 → 種類名）", () => {
  it("単位から決まるもの: ℃・°C → 温度、hPa → 気圧、dBm → 電波強度、V → 電圧、A → 電流、lx → 照度", () => {
    expect(sensorKindLabel("°C")).toBe("温度");
    expect(sensorKindLabel("℃")).toBe("温度");
    expect(sensorKindLabel("hPa")).toBe("気圧");
    expect(sensorKindLabel("dBm")).toBe("電波強度");
    expect(sensorKindLabel("V")).toBe("電圧");
    expect(sensorKindLabel("A")).toBe("電流");
    expect(sensorKindLabel("lx")).toBe("照度");
  });
  it("単位から決まらないもの（% など・単位なし）は null。名前の言葉では決めない", () => {
    expect(sensorKindLabel("%")).toBeNull();
    expect(sensorKindLabel("rpm")).toBeNull();
    expect(sensorKindLabel("")).toBeNull();
  });
});

describe("axisSensorNames（縦軸の名前に使う名前）", () => {
  it("単位が同じで種類名が決まるなら、種類名 1 つ（1 本でも、電波強度 6 本でも）", () => {
    expect(axisSensorNames(["°C"], ["atom01-temp"])).toEqual(["温度"]);
    expect(axisSensorNames(Array(6).fill("dBm"), ["a", "b", "c", "d", "e", "f"])).toEqual(["電波強度"]);
  });
  it("単位が同じで種類名が決まらない（%）なら、空（軸の名前は単位だけになる）", () => {
    expect(axisSensorNames(["%"], ["atom01-humi"])).toEqual([]);
    expect(axisSensorNames(["%", "%"], ["a", "b"])).toEqual([]);
  });
  it("単位が混ざる・単位が無いときは、表示名の一覧にもどる", () => {
    expect(axisSensorNames(["°C", "%"], ["a", "b"])).toEqual(["a", "b"]);
    expect(axisSensorNames([""], ["稼働率"])).toEqual(["稼働率"]);
  });
});
