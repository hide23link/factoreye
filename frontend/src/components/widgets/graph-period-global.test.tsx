import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useGraphPeriod } from "../../hooks/useGraphPeriod";
import { takeSnapshot } from "../../hooks/useWidgetSeries";
import { effectiveRange } from "../../lib/graph-config";
import { DEFAULT_RANGE, type TimeRange } from "../../lib/timeRange";
import { followBrowserBack, followsGlobal, initTimeRangeFromUrl, keepTimeRangeForNextDashboard, ownPeriodKey, resetTimeRange, useTimeRangeStore } from "../../store/useTimeRangeStore";
import type { Widget } from "../../types";

const HOUR = 60 * 60 * 1000;
const SIX_HOURS: TimeRange = { mode: "relative", durationMs: 6 * HOUR };

/** 同期しないグラフ 1 つ分: 上の帯の期間と、そのグラフだけの期間 */
function useGraph(rangeHours?: number) {
  const widget = { id: "w", config: { independentTime: true } };
  const range = useTimeRangeStore((s) => s.barRange);
  const chosen = useTimeRangeStore((s) => followsGlobal(s, widget));
  const key = useTimeRangeStore((s) => ownPeriodKey(s, "w"));
  return useGraphPeriod(effectiveRange({ config: { rangeHours } }, range, chosen), Date.now(), 14 * 24 * HOUR, null, key);
}

afterEach(() => resetTimeRange());

describe("全体の期間の操作で、すべてのグラフがそろう", () => {
  it("そのグラフだけの期間の操作は、ほかのグラフに効かない。全体で 6 時間を押すと、どれも 6 時間になる", () => {
    const first = renderHook(() => useGraph());
    const second = renderHook(() => useGraph(24));

    act(() => first.result.current.choose(String(HOUR)));
    expect(second.result.current.range).toEqual({ mode: "relative", durationMs: 24 * HOUR });

    act(() => useTimeRangeStore.getState().pushRange(SIX_HOURS));
    expect(first.result.current.range).toEqual(SIX_HOURS);
    expect(first.result.current.choice).toBe("global");
    expect(second.result.current.range).toEqual(SIX_HOURS);
  });

  it("全体が 6 時間のまま、もう一度 6 時間を押しても、そろえる", () => {
    act(() => useTimeRangeStore.getState().pushRange(SIX_HOURS));
    const graph = renderHook(() => useGraph());
    act(() => graph.result.current.choose(String(HOUR)));
    expect(graph.result.current.range).toEqual({ mode: "relative", durationMs: HOUR });

    act(() => useTimeRangeStore.getState().pushRange(SIX_HOURS));
    expect(graph.result.current.range).toEqual(SIX_HOURS);
  });

  it("ダッシュボードを開き直すと、設定の「表示期間の既定」に戻る", () => {
    act(() => useTimeRangeStore.getState().pushRange(SIX_HOURS));
    act(() => {
      resetTimeRange();
      initTimeRangeFromUrl();
    });
    expect(useTimeRangeStore.getState().globalOperations).toBe(0);
    const graph = renderHook(() => useGraph(24));
    expect(graph.result.current.range).toEqual({ mode: "relative", durationMs: 24 * HOUR });
  });

  it("全体を操作したあとで既定を保存すると、新しい既定を使う。次に全体を操作すると、また全体に合わせる。表・CSV も同じ", () => {
    const widget = { id: "w", config: { rangeHours: 24 } } as Widget;
    act(() => useTimeRangeStore.getState().pushRange(SIX_HOURS));
    const graph = renderHook(() => useGraph(24));
    act(() => graph.result.current.choose(String(HOUR)));
    expect(takeSnapshot(widget).range).toEqual(SIX_HOURS);

    act(() => useTimeRangeStore.getState().noteDefaultSaved("w"));
    expect(graph.result.current.range).toEqual({ mode: "relative", durationMs: 24 * HOUR });
    expect(takeSnapshot(widget).range).toEqual({ mode: "relative", durationMs: 24 * HOUR });

    act(() => useTimeRangeStore.getState().pushRange(SIX_HOURS));
    expect(graph.result.current.range).toEqual(SIX_HOURS);
    expect(takeSnapshot(widget).range).toEqual(SIX_HOURS);
  });
});

/** 同期するグラフ 1 つ分 */
function useSyncedGraph(rangeHours?: number) {
  const range = useTimeRangeStore((s) => s.range);
  const chosen = useTimeRangeStore((s) => followsGlobal(s, { id: "s", config: {} }));
  const sync = useTimeRangeStore((s) => s.syncRange);
  return useGraphPeriod(effectiveRange({ config: { rangeHours } }, range, chosen), Date.now(), 14 * 24 * HOUR, null, "", sync);
}

describe("時間を同期するグラフ", () => {
  it("1 つのグラフで期間を選ぶと、ほかの同期するグラフもそろう。同期しないグラフは動かない", () => {
    const first = renderHook(() => useSyncedGraph());
    const second = renderHook(() => useSyncedGraph(24));
    const alone = renderHook(() => useGraph());
    expect(second.result.current.range).toEqual({ mode: "relative", durationMs: 24 * HOUR });

    act(() => first.result.current.choose(String(6 * HOUR)));
    expect(useTimeRangeStore.getState().range).toEqual(SIX_HOURS);
    expect(second.result.current.range).toEqual(SIX_HOURS);
    expect(second.result.current.choice).toBe(String(6 * HOUR));
    expect(alone.result.current.range).toEqual(DEFAULT_RANGE);
  });

  it("同期しないグラフの操作は、そのグラフだけ。上の帯を押すと、どちらもそろう", () => {
    const synced = renderHook(() => useSyncedGraph());
    const alone = renderHook(() => useGraph());
    act(() => alone.result.current.shift(-1));
    expect(synced.result.current.range).toEqual(DEFAULT_RANGE);
    expect(alone.result.current.range.mode).toBe("absolute");

    act(() => useTimeRangeStore.getState().pushRange(SIX_HOURS));
    expect(synced.result.current.range).toEqual(SIX_HOURS);
    expect(alone.result.current.range).toEqual(SIX_HOURS);
  });

  it("ホイールを続けて回したときは、履歴を 1 つにまとめる（間があいたら、また積む）", () => {
    const now = vi.spyOn(Date, "now");
    const length = window.history.length;
    const range = (minutes: number): TimeRange => ({ mode: "relative", durationMs: minutes * 60_000 });
    now.mockReturnValue(10_000_000);
    useTimeRangeStore.getState().syncRange(range(30), "wheel");
    now.mockReturnValue(10_000_200);
    useTimeRangeStore.getState().syncRange(range(15), "wheel");
    expect(window.history.length).toBe(length + 1);
    now.mockReturnValue(10_005_000);
    useTimeRangeStore.getState().syncRange(range(30), "wheel");
    expect(window.history.length).toBe(length + 2);
    now.mockRestore();
  });
});

describe("同期しないグラフは、同期するグラフの操作につられない", () => {
  const widget = { id: "i", config: { independentTime: true } } as Widget;
  const range = (hours: number): TimeRange => ({ mode: "relative", durationMs: hours * HOUR });
  const back = async () => {
    const done = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
    window.history.back();
    await done;
  };
  function useAlone() {
    const barRange = useTimeRangeStore((s) => s.barRange);
    const key = useTimeRangeStore((s) => ownPeriodKey(s, "i"));
    return useGraphPeriod(barRange, Date.now(), 14 * 24 * HOUR, null, key, undefined, "i");
  }

  it("同期グラフの操作を「戻る」しても、帯の期間と自分の期間はそのまま。帯の操作を戻すと合わせる", async () => {
    window.history.replaceState(null, "", "/");
    const stop = followBrowserBack(() => {});
    initTimeRangeFromUrl("d1");
    useTimeRangeStore.getState().pushRange(range(6));
    const alone = renderHook(() => useAlone());
    act(() => alone.result.current.choose(String(HOUR)));
    useTimeRangeStore.getState().syncRange(range(3), "push");
    await act(back);
    expect(useTimeRangeStore.getState().range).toEqual(range(6));
    expect(alone.result.current.range).toEqual(range(1));

    await act(back);
    expect(useTimeRangeStore.getState().barRange).not.toEqual(range(6));
    expect(alone.result.current.period).toBeNull();
    stop();
  });

  it("再読み込み・別のダッシュボードへの切り替えでも、帯の期間のまま", () => {
    window.history.replaceState(null, "", "/");
    initTimeRangeFromUrl("d1");
    useTimeRangeStore.getState().pushRange(range(6));
    useTimeRangeStore.getState().syncRange(range(3), "push");
    initTimeRangeFromUrl("d1");
    expect(useTimeRangeStore.getState().barRange).toEqual(range(6));
    expect(useTimeRangeStore.getState().range).toEqual(range(3));

    keepTimeRangeForNextDashboard();
    resetTimeRange("d1");
    initTimeRangeFromUrl("d2");
    expect(useTimeRangeStore.getState().barRange).toEqual(range(6));
    expect(useTimeRangeStore.getState().range).toEqual(range(3));
  });

  it("表・CSV は、そのグラフに出している自分の期間を使う。作り直しても同じ期間", () => {
    const first = renderHook(() => useAlone());
    act(() => first.result.current.choose(String(12 * HOUR)));
    expect(takeSnapshot(widget).range).toEqual(range(12));
    first.unmount();
    expect(renderHook(() => useAlone()).result.current.range).toEqual(range(12));
  });

  it("同期に切り替えてから戻しても、前の自分の期間は復活しない", () => {
    const hook = renderHook(
      ({ synced }) => useGraphPeriod(range(1), Date.now(), 14 * 24 * HOUR, null, "k", synced ? () => {} : undefined, "i"),
      { initialProps: { synced: false } },
    );
    act(() => hook.result.current.choose(String(6 * HOUR)));
    hook.rerender({ synced: true });
    hook.rerender({ synced: false });
    expect(hook.result.current.period).toBeNull();
  });

  it("ホイールの直後に別の操作をしてから、またホイールしても、その操作の履歴を書き換えない", () => {
    const length = window.history.length;
    useTimeRangeStore.getState().syncRange(range(2), "wheel");
    useTimeRangeStore.getState().syncRange(range(4), "push");
    useTimeRangeStore.getState().syncRange(range(5), "wheel");
    expect(window.history.length).toBe(length + 3);
  });
});
