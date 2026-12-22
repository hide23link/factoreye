import { describe, expect, it, vi } from "vitest";

import { fireEvent, render, screen } from "../../test/test-utils";
import type { GraphPeriodControl } from "../../hooks/useGraphPeriod";
import { GraphBand } from "./GraphBand";
import { WidgetFrameContext } from "./WidgetFrameContext";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 22, 10, 0, 0);

function control(overrides: Partial<GraphPeriodControl> = {}): GraphPeriodControl {
  return {
    range: { mode: "relative", durationMs: HOUR },
    period: null,
    choice: "global",
    atLatest: true,
    atEarliest: false,
    choose: vi.fn(),
    shift: vi.fn(),
    drag: vi.fn(),
    setRange: vi.fn(),
    ...overrides,
  };
}

const renderBand = (c: GraphPeriodControl, extra: Partial<Parameters<typeof GraphBand>[0]> = {}) =>
  render(<GraphBand title="atom01-temp" control={c} rangeFrom={NOW - HOUR} rangeTo={NOW} {...extra} />);

describe("GraphBand（見出し帯）", () => {
  it("左にグラフ名。期間のプルダウンは「全体に合わせる」と、10分〜7日の 8 つ（ご指定）", () => {
    renderBand(control());
    expect(screen.getByText("atom01-temp")).toBeInTheDocument();
    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["全体に合わせる", "10分", "1時間", "3時間", "6時間", "12時間", "24時間", "2日", "7日"]);
    expect(screen.getByRole("combobox", { name: "表示する期間" })).toHaveValue("global");
  });

  it("データの先頭（atEarliest）では ◀ を押せない。先頭でなければ押せる", () => {
    renderBand(control({ atEarliest: true }));
    expect(screen.getByRole("button", { name: "前の期間へ送る" })).toBeDisabled();
  });

  it("先頭でなければ ◀ を押せる", () => {
    renderBand(control({ atEarliest: false }));
    expect(screen.getByRole("button", { name: "前の期間へ送る" })).toBeEnabled();
  });

  it("プルダウンを選ぶと choose に値が渡る。◀ ▶ は shift に向きが渡る", () => {
    const c = control({ atLatest: false });
    renderBand(c);
    fireEvent.change(screen.getByRole("combobox", { name: "表示する期間" }), { target: { value: String(6 * HOUR) } });
    expect(c.choose).toHaveBeenCalledWith(String(6 * HOUR));
    fireEvent.click(screen.getByRole("button", { name: "前の期間へ送る" }));
    fireEvent.click(screen.getByRole("button", { name: "次の期間へ送る" }));
    expect(c.shift).toHaveBeenNthCalledWith(1, -1);
    expect(c.shift).toHaveBeenNthCalledWith(2, 1);
  });

  it("いちばん新しい所（atLatest）では ▶ は押せない。◀ は押せる", () => {
    renderBand(control({ atLatest: true }));
    expect(screen.getByRole("button", { name: "次の期間へ送る" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "前の期間へ送る" })).toBeEnabled();
  });

  it("ドラッグで指定した期間は、「指定（2時間25分）」と出て、選ばれている。期間の範囲の文字も出る", () => {
    const period = { durationMs: 2 * HOUR + 25 * 60_000, end: NOW, custom: true };
    renderBand(control({ choice: "custom", period, atLatest: false }));
    expect(screen.getByRole("option", { name: "指定（2時間25分）" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "表示する期間" })).toHaveValue("custom");
    expect(screen.getByText(/〜/)).toBeInTheDocument();
  });

  it("期間の文字の行は、「全体に合わせる」のときも出る。日本時間で「（JST）」が付く", () => {
    renderBand(control({ period: null, choice: "global" }));
    expect(screen.getByText(/〜.*（JST）/)).toBeInTheDocument();
  });

  it("ボタンとプルダウンは 40px、グラフ名は 15px。帯は折り返さない（モックと同じ）", () => {
    const { container } = renderBand(control(), { onOpenSettings: vi.fn() });
    expect(screen.getByRole("button", { name: "設定" }).className).toMatch(/\bh-10\b.*\bmin-w-10\b.*\brounded-md\b/);
    expect(screen.getByRole("combobox", { name: "表示する期間" }).className).toMatch(/\bh-10\b/);
    expect(screen.getByText("atom01-temp").className).toContain("text-[15px]");
    expect(container.querySelector(".flex-nowrap")).not.toBeNull();
  });

  it("⚙ は、開く関数があるときだけ出る（編集できる人だけ）。押すと呼ばれる", () => {
    const { unmount } = renderBand(control());
    expect(screen.queryByRole("button", { name: "設定" })).not.toBeInTheDocument();
    unmount();
    const onOpen = vi.fn();
    renderBand(control(), { onOpenSettings: onOpen });
    fireEvent.click(screen.getByRole("button", { name: "設定" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("⤢（全画面）は、枠が入口を渡したときだけ出る。押すと呼ばれる", () => {
    const { unmount } = renderBand(control());
    expect(screen.queryByRole("button", { name: "全画面で見る" })).not.toBeInTheDocument();
    unmount();
    const onFullscreen = vi.fn();
    render(
      <WidgetFrameContext.Provider value={{ onFullscreen }}>
        <GraphBand title="t" control={control()} rangeFrom={NOW - HOUR} rangeTo={NOW} />
      </WidgetFrameContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "全画面で見る" }));
    expect(onFullscreen).toHaveBeenCalledTimes(1);
  });

  it("編集モード（locked）では、場所は残して中身を隠す（見えず、操作できない）", () => {
    const { container } = renderBand(control(), { locked: true });
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("invisible");
    expect(root.getAttribute("aria-hidden")).toBe("true");
  });
});
