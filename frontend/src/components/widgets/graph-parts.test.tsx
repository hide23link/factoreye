import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";

import { Y_AXIS_WIDTH, axisName, axisNameLabel, fitAxisName, formatAxisTick, formatTooltipValue, formatYTick, renderGraphGrid } from "./graph-parts";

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
  it("センサーの単位「°C」は、モックと同じ「℃」にそろえる", () => {
    expect(axisName(["atom01-temp"], "°C")).toBe("atom01-temp (℃)");
  });
  it("名前が空（単位から種類名が決まらない）なら、単位だけ", () => {
    expect(axisName([], "%")).toBe("%");
  });
  it("同じ名前は 1 つにまとめ、3 つ以上は「A・B ほか N 本」に縮める", () => {
    expect(axisName(["電波強度", "電波強度"], "dBm")).toBe("電波強度 (dBm)");
    expect(axisName(["A", "B", "C", "D", "E", "F"], "dBm")).toBe("A・B ほか 4 本 (dBm)");
  });
});

describe("formatTooltipValue（値の札の文字）", () => {
  it("単位の「°C」は「℃」で出す", () => {
    expect(formatTooltipValue(83.6, "°C")).toBe("83.6 ℃");
    expect(formatTooltipValue(51, "dBm")).toBe("51 dBm");
  });
});

describe("fitAxisName（軸の高さに収まる名前にする）", () => {
  it("収まるならそのまま、収まらなければ末尾を「…」にして切る（12px / 文字）", () => {
    expect(fitAxisName("温度 (℃)", 120)).toBe("温度 (℃)");
    expect(fitAxisName("リビング 電波強度・洋室 電波強度", 120)).toBe("リビング 電波強度…");
    expect(fitAxisName("ABCDEFGHIJKL", 12)).toBe("…");
  });
});

describe("axisNameLabel（縦軸の名前を、左右の端に縦書きにする指定）", () => {
  const draw = (side: "left" | "right", height: number) => {
    const label = axisNameLabel("リビング 電波強度・洋室 電波強度", side)!;
    return render(<svg>{label.content({ viewBox: { x: 5, y: 10, width: 72, height } } as never)}</svg>);
  };
  it("左は下から上（-90 度）、右は上から下（90 度）に回す。色は画面の明るさに合わせた変数", () => {
    const left = draw("left", 600).container.querySelector("text")!;
    expect(left.getAttribute("transform")).toMatch(/^rotate\(-90,/);
    expect(left.getAttribute("fill")).toBe("var(--fe-ink)");
    expect(draw("right", 600).container.querySelector("text")!.getAttribute("transform")).toMatch(/^rotate\(90,/);
  });
  it("軸の高さを超える名前は「…」で切る。全文は title に残す", () => {
    const { container } = draw("left", 120);
    expect(container.querySelector("text")!.textContent).toBe("リビング 電波強度…");
    expect(container.querySelector("title")!.textContent).toBe("リビング 電波強度・洋室 電波強度");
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
