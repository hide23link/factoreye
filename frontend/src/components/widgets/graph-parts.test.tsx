import { describe, expect, it } from "vitest";

import { formatAxisTick, formatTooltipValue, formatYTick } from "./graph-parts";

describe("formatTooltipValue", () => {
  it("長い小数は有効数字 4 桁に丸め、単位を付ける", () => {
    expect(formatTooltipValue(83.60231701333902, "℃")).toBe("83.6 ℃");
  });
  it("単位が無ければ、数字だけ", () => {
    expect(formatTooltipValue(5.991, undefined)).toBe("5.991");
    expect(formatTooltipValue(5.991, "")).toBe("5.991");
  });
  it("数値にならない値は、そのまま文字にする", () => {
    expect(formatTooltipValue("abc", "℃")).toBe("abc ℃");
  });
  it("整数や大きな値も壊れない", () => {
    expect(formatTooltipValue(1234, "個")).toBe("1234 個");
    expect(formatTooltipValue(1234567, "個")).toBe("1234567 個");
    // 100 以上は小数 2 桁まで出す（1028.3 と 1028.5 を区別できるように）
    expect(formatTooltipValue(1028.349, "hPa")).toBe("1028.35 hPa");
  });
});

describe("formatAxisTick（縦軸の目盛りの文字）", () => {
  it("3 桁区切りを付ける。値の札・表の formatYTick は区切らない", () => {
    expect(formatAxisTick(76500)).toBe("76,500");
    expect(formatAxisTick(1028.25)).toBe("1,028.25");
    expect(formatAxisTick(-90)).toBe("-90");
    expect(formatAxisTick(0.5)).toBe("0.5");
    expect(formatYTick(76500)).toBe("76500");
  });
});
