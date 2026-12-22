import { describe, expect, it } from "vitest";

import { Y_AXIS_WIDTH, axisName, axisNameLabel, formatAxisTick, formatTooltipValue, formatYTick, renderGraphGrid } from "./graph-parts";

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

describe("axisName（縦軸の名前の文字）", () => {
  it("データが 1 つなら「温度 (℃)」、複数で単位が同じなら「温度・湿度 (%)」、単位が違う（空）なら名前だけ", () => {
    expect(axisName(["温度"], "℃")).toBe("温度 (℃)");
    expect(axisName(["温度", "湿度"], "%")).toBe("温度・湿度 (%)");
    expect(axisName(["温度", "湿度"], "")).toBe("温度・湿度");
  });
});

describe("axisNameLabel（縦軸の名前を、左右の端に縦書きにする指定）", () => {
  it("左は下から上（-90 度）、右は上から下（90 度）。色は画面の明るさに合わせた変数", () => {
    const left = axisNameLabel("温度 (℃)", "left")!;
    const right = axisNameLabel("湿度 (%)", "right")!;
    expect(left).toMatchObject({ value: "温度 (℃)", angle: -90, position: "insideLeft" });
    expect(right).toMatchObject({ value: "湿度 (%)", angle: 90, position: "insideRight" });
    expect(left.style.fill).toBe("var(--fe-ink)");
  });
  it("名前が空なら何も出さない。名前を置く分を含めた縦軸の幅がある", () => {
    expect(axisNameLabel("", "left")).toBeUndefined();
    expect(axisNameLabel(undefined, "right")).toBeUndefined();
    expect(Y_AXIS_WIDTH).toBeGreaterThan(52);
  });
});

describe("renderGraphGrid（目盛りの線）", () => {
  const HOUR = 3_600_000;
  it("横と主の縦の線（濃い）と、副の縦の線（薄い）の 2 つの CartesianGrid を返す。破線にしない", () => {
    const [major, minor] = renderGraphGrid({ from: 0, to: 6 * HOUR });
    expect(major.props.stroke).toBe("var(--fe-grid-major)");
    expect(minor.props.stroke).toBe("var(--fe-grid)");
    expect(minor.props.horizontal).toBe(false);
    expect(major.props.strokeDasharray).toBeUndefined();
    expect(minor.props.strokeDasharray).toBeUndefined();
  });
  it("副の縦線は、主の縦線の真ん中にある（範囲の外は引かない）", () => {
    const from = Date.UTC(2026, 11, 22, 0, 0);
    const [major, minor] = renderGraphGrid({ from, to: from + 6 * HOUR });
    const majors = major.props.verticalValues as number[];
    const minors = minor.props.verticalValues as number[];
    expect(majors.length).toBeGreaterThanOrEqual(2);
    const step = majors[1] - majors[0];
    for (const time of minors) {
      expect(time).toBeGreaterThanOrEqual(from);
      expect(time).toBeLessThanOrEqual(from + 6 * HOUR);
      expect(((time - majors[0]) % step + step) % step).toBe(step / 2);
    }
  });
});
