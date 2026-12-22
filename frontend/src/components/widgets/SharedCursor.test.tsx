import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

import { act, screen } from "../../test/test-utils";
import { useDragSelect } from "../../hooks/useDragSelect";
import { withSharedCursor } from "../../lib/shared-cursor";
import { cancelPendingCursorTime, releaseCursorOf, requestCursorTime, useCursorTimeStore } from "../../store/useCursorTimeStore";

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

describe("releaseCursorOf（マウスがグラフを出たとき、そのグラフが動かしたカーソルを今に戻す）", () => {
  it("自分（owner）が動かしたカーソルだけ、今（null）に戻す。別のグラフが動かしたものには何もしない", () => {
    useCursorTimeStore.getState().setTime(FROM, "a");
    releaseCursorOf("b");
    expect(useCursorTimeStore.getState().time).toBe(FROM);
    releaseCursorOf("a");
    expect(useCursorTimeStore.getState().time).toBeNull();
    expect(useCursorTimeStore.getState().owner).toBeNull();
  });

  it("動かしていないときは何もしない。出たあとに、遅れて古い時刻が入らない（予約も取り消す）", () => {
    releaseCursorOf("a");
    expect(useCursorTimeStore.getState().time).toBeNull();

    requestCursorTime(FROM, 0, "a");
    releaseCursorOf("a");
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(useCursorTimeStore.getState().time).toBeNull();
  });
});
