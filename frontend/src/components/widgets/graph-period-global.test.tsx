import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useGraphPeriod } from "../../hooks/useGraphPeriod";
import { takeSnapshot } from "../../hooks/useWidgetSeries";
import { effectiveRange } from "../../lib/graph-config";
import type { TimeRange } from "../../lib/timeRange";
import { followsGlobal, initTimeRangeFromUrl, ownPeriodKey, resetTimeRange, useTimeRangeStore } from "../../store/useTimeRangeStore";
import type { Widget } from "../../types";

const HOUR = 60 * 60 * 1000;
const SIX_HOURS: TimeRange = { mode: "relative", durationMs: 6 * HOUR };

/** グラフ 1 つ分: 全体の期間と、そのグラフだけの期間 */
function useGraph(rangeHours?: number) {
  const range = useTimeRangeStore((s) => s.range);
  const chosen = useTimeRangeStore((s) => followsGlobal(s, "w"));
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
