import { describe, expect, it } from "vitest";
import { Line, LineChart, XAxis, YAxis } from "recharts";

import { act, render, screen } from "../../test/test-utils";
import { PointerTracker } from "../../hooks/usePointerTracker";
import { PointValueLabel, type PointSeries } from "./PointValueLabel";

const FROM = new Date(2026, 10, 18, 9, 0).getTime();
const TO = new Date(2026, 10, 18, 10, 0).getTime();

/**
 * 固定の大きさ（600×200）のグラフ。縦軸は 0〜3 に固定。
 * 余白 5px・縦軸の幅 60px・横軸の高さ 30px なので、プロット領域は x が 65〜595、y が 5〜165。
 * 値 v の高さは y = 165 - v / 3 × 160。例: 値 2 → y ≈ 58、値 1 → y ≈ 112。時刻 TO は x = 595、FROM は x = 65。
 */
function Chart({ tracker, series, spanMs = TO - FROM, bar = false }: { tracker: PointerTracker; series: PointSeries[]; spanMs?: number; bar?: boolean }) {
  return (
    <LineChart width={600} height={200} data={[{ time: FROM, value: 1 }, { time: TO, value: 2 }]}>
      <XAxis dataKey="time" type="number" domain={[FROM, TO]} />
      <YAxis domain={[0, 3]} width={60} />
      <Line dataKey="value" isAnimationActive={false} />
      <PointValueLabel tracker={tracker} series={series} spanMs={spanMs} bar={bar} />
    </LineChart>
  );
}

const one: PointSeries = {
  name: "温度",
  color: "#2f80ed",
  unit: "℃",
  points: [
    { time: FROM, plotted: 1, shown: 1 },
    { time: TO, plotted: 2, shown: 2 },
  ],
};

function hover(tracker: PointerTracker, x: number, y: number) {
  act(() => tracker.set({ x, y }));
}

describe("PointValueLabel（重ねた点の横の値の札）", () => {
  it("マウスを重ねた点の、値・単位・時刻を出す。縦線は描かない", () => {
    const tracker = new PointerTracker();
    render(<Chart tracker={tracker} series={[one]} />);
    expect(screen.queryByTestId("point-value-label")).not.toBeInTheDocument();

    hover(tracker, 590, 60);
    const label = screen.getByTestId("point-value-label");
    expect(label.textContent).toContain("2 ℃");
    expect(label.textContent).toContain("10:00");
    // 縦線（マウス位置の線）は無い
    expect(label.querySelector("line")).toBeNull();
    expect(screen.queryByTestId("shared-cursor")).not.toBeInTheDocument();
  });

  it("線が 1 本のときは、線の名前を出さない。複数のときは名前も添える", () => {
    const tracker = new PointerTracker();
    const { rerender } = render(<Chart tracker={tracker} series={[one]} />);
    hover(tracker, 590, 60);
    expect(screen.getByTestId("point-value-label").textContent).not.toContain("温度");

    const other: PointSeries = { ...one, name: "湿度", unit: "%", points: [{ time: TO, plotted: 1, shown: 50 }] };
    rerender(<Chart tracker={tracker} series={[one, other]} />);
    expect(screen.getByTestId("point-value-label").textContent).toContain("温度");
  });

  it("複数の線が近いときは、マウスにいちばん近い 1 本だけを出す", () => {
    const tracker = new PointerTracker();
    const lower: PointSeries = { name: "下", color: "#d6409f", unit: "V", points: [{ time: TO, plotted: 1, shown: 11 }] };
    const upper: PointSeries = { name: "上", color: "#2fa84f", unit: "V", points: [{ time: TO, plotted: 2, shown: 22 }] };
    render(<Chart tracker={tracker} series={[lower, upper]} />);
    hover(tracker, 590, 112);
    const text = screen.getByTestId("point-value-label").textContent ?? "";
    expect(text).toContain("11 V");
    expect(text).not.toContain("22 V");
    hover(tracker, 590, 58);
    expect(screen.getByTestId("point-value-label").textContent).toContain("22 V");
  });

  it("線から離れた所・グラフの外（位置なし）では出さない", () => {
    const tracker = new PointerTracker();
    render(<Chart tracker={tracker} series={[one]} />);
    hover(tracker, 590, 150);
    expect(screen.queryByTestId("point-value-label")).not.toBeInTheDocument();
    hover(tracker, 590, 60);
    expect(screen.getByTestId("point-value-label")).toBeInTheDocument();
    act(() => tracker.set(null));
    expect(screen.queryByTestId("point-value-label")).not.toBeInTheDocument();
  });

  it("表示範囲が 1 時間より短いときだけ、時刻を秒まで出す", () => {
    const tracker = new PointerTracker();
    render(<Chart tracker={tracker} series={[one]} spanMs={10 * 60_000} />);
    hover(tracker, 590, 60);
    expect(screen.getByTestId("point-value-label").textContent).toContain("10:00:00");
  });

  it("札に出す値（shown）と、線が描かれる高さ（plotted）は別。0〜100% にそろえたときは換算前の値を出す", () => {
    const tracker = new PointerTracker();
    const normalized: PointSeries = { ...one, points: [{ time: TO, plotted: 2, shown: 1234 }] };
    render(<Chart tracker={tracker} series={[normalized]} />);
    hover(tracker, 590, 60);
    expect(screen.getByTestId("point-value-label").textContent).toContain("1234 ℃");
  });

  it("棒グラフは、棒の高さから離れた所に重ねても出す", () => {
    const tracker = new PointerTracker();
    render(<Chart tracker={tracker} series={[one]} bar />);
    hover(tracker, 590, 150);
    expect(screen.getByTestId("point-value-label").textContent).toContain("2 ℃");
  });

  it("札の色は固定の色ではなく、画面の明るさに合わせた変数（暗い画面でも読める）", () => {
    const tracker = new PointerTracker();
    render(<Chart tracker={tracker} series={[one]} />);
    hover(tracker, 590, 60);
    const rect = screen.getByTestId("point-value-label").querySelector("rect") as SVGRectElement;
    expect(rect.getAttribute("style")).toContain("var(--fe-panel)");
    const text = screen.getByTestId("point-value-label").querySelector("text") as SVGTextElement;
    expect(text.getAttribute("style")).toContain("var(--fe-");
  });
});
