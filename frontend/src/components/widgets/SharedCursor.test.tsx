import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

import { act, fireEvent, render, screen, within } from "../../test/test-utils";
import { useDragSelect } from "../../hooks/useDragSelect";
import { withSharedCursor } from "../../lib/shared-cursor";
import { cancelPendingCursorTime, useCursorTimeStore } from "../../store/useCursorTimeStore";
import { CursorResetButton } from "./SharedCursor";

const FROM = new Date(2026, 10, 18, 9, 0).getTime();
const TO = new Date(2026, 10, 18, 10, 0).getTime();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "setTimeout", "clearTimeout"] });
  useCursorTimeStore.getState().reset();
});

afterEach(() => {
  cancelPendingCursorTime();
  useCursorTimeStore.getState().reset();
  vi.useRealTimers();
});

describe("CursorResetButton（カーソルを今に戻す）", () => {
  it("動かしていないときは出さない。動かしたあとに出て、押すと現在位置に戻る", () => {
    render(<CursorResetButton widgetId="w1" />);
    expect(screen.queryByRole("button", { name: "カーソルを今に戻す" })).not.toBeInTheDocument();

    act(() => useCursorTimeStore.getState().setTime(FROM));
    fireEvent.click(screen.getByRole("button", { name: "カーソルを今に戻す" }));
    expect(useCursorTimeStore.getState().time).toBeNull();
  });
});

describe("CursorResetButton は、カーソルを動かしたグラフにだけ出る", () => {
  it("別のグラフ（owner が違う）には出さず、動かしたグラフと、動かした人が不明のときには出す", () => {
    render(
      <>
        <div data-testid="a"><CursorResetButton widgetId="a" /></div>
        <div data-testid="b"><CursorResetButton widgetId="b" /></div>
      </>,
    );
    act(() => useCursorTimeStore.getState().setTime(FROM, "a"));
    expect(within(screen.getByTestId("a")).queryByRole("button")).toBeInTheDocument();
    expect(within(screen.getByTestId("b")).queryByRole("button")).not.toBeInTheDocument();

    act(() => useCursorTimeStore.getState().setTime(FROM + 60_000));
    expect(within(screen.getByTestId("b")).queryByRole("button")).toBeInTheDocument();
  });
});

describe("ふつうのグラフ・複数のグラフの操作（withSharedCursor）→ ほかのグラフの連動", () => {
  it("1 つのグラフの上で動かすと、共有の時刻が動く（計器グラフ・凡例の表・リンクの画面の上の数字が、同じ時刻になる）。縦線は描かない", () => {
    const stepMs = (TO - FROM) / 500;
    // グラフ A（ふつうのグラフ）の上で、9:20 にマウスを動かす
    const handlersA = withSharedCursor(true, stepMs, {});
    act(() => {
      handlersA.onMouseMove?.({ activeLabel: new Date(2026, 10, 18, 9, 20).getTime() });
      vi.advanceTimersByTime(20);
    });
    // 時刻は、グラフの 1 区間（stepMs）に丸められる
    expect(Math.abs((useCursorTimeStore.getState().time ?? 0) - new Date(2026, 10, 18, 9, 20).getTime())).toBeLessThanOrEqual(stepMs);
    // 今度は B 側（複数のグラフ）で、タップ（click）して 9:45 に動かす → 共有の時刻も 9:45
    const handlersB = withSharedCursor(true, stepMs, {});
    act(() => {
      handlersB.onClick?.({ activeLabel: new Date(2026, 10, 18, 9, 45).getTime() });
      vi.advanceTimersByTime(20);
    });
    expect(Math.abs((useCursorTimeStore.getState().time ?? 0) - new Date(2026, 10, 18, 9, 45).getTime())).toBeLessThanOrEqual(stepMs);
    expect(screen.queryByTestId("shared-cursor")).not.toBeInTheDocument();
  });

  it("ドラッグで期間を選ぶ操作（元のイベント）と両立する（押して・動かして・離すと選択が通り、動かした位置にカーソルも動く）", () => {
    const selected: Array<[number, number]> = [];
    const { result } = renderHook(() => useDragSelect((from, to) => selected.push([from, to])));
    const handlers = withSharedCursor(true, 1000, result.current.handlers);

    act(() => {
      handlers.onMouseDown?.({ activeLabel: 1_000_000 });
    });
    // 元のイベントの state（anchor）を反映した最新のイベントで続ける
    const moving = withSharedCursor(true, 1000, result.current.handlers);
    act(() => {
      moving.onMouseMove?.({ activeLabel: 1_100_000 });
      vi.advanceTimersByTime(20);
    });
    expect(useCursorTimeStore.getState().time).toBe(1_100_000);
    const ending = withSharedCursor(true, 1000, result.current.handlers);
    act(() => {
      ending.onMouseUp?.();
    });
    expect(selected).toEqual([[1_000_000, 1_100_000]]);
  });
});

describe("CursorResetButton の色", () => {
  it("固定の色ではなく、画面の明るさに合わせた変数の色（暗い画面で白く浮かない）", () => {
    render(<CursorResetButton widgetId="w1" />);
    act(() => useCursorTimeStore.getState().setTime(FROM));
    const button = screen.getByRole("button", { name: "カーソルを今に戻す" });
    const style = button.getAttribute("style") ?? "";
    expect(style).toContain("var(--fe-line)");
    expect(style).toContain("var(--fe-chrome)");
    expect(style).toContain("var(--fe-ink)");
    expect(button.className).not.toMatch(/gray|white/);
  });
});
