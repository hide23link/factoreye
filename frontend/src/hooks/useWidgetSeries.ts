/**
 * グラフ系ウィジェットの「表」と「CSV」のためのデータ取得。
 * ⚙ の設定ダイアログや表を開いた時点の表示範囲（snapshot）で、グラフと同じ取得（間引き API・区間数 GRAPH_BUCKETS）を取り直す。
 * 新しい API は使わない。開くたびに nonce が変わるので、必ず取り直す（古い値の CSV を作らないため）。
 *
 * 【誰が使うか】WidgetDataTable（表）と GraphActions（CSV の保存）。
 * 【引数】widget = 対象のウィジェット、snapshot = 取得する範囲（null の間は取得しない）。
 * 【戻り値】series = 線ごとの結果、rows = 表の行（古い順）、aggregation = 値の選び方、isLoading・isError・refetch。
 */
import { fetchSpec, withEmptyBuckets } from "../lib/graph-series";
import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";

import { fetchSensorReadingsDownsampled } from "../lib/api";
import { effectiveRange, graphDataOptions, graphSensorIds } from "../lib/graph-config";
import { periodToRange } from "../lib/graph-period";
import { buildTableRows, type TableRow, type TableSeries } from "../lib/widget-table";
import { resolveRange, type ResolvedRange, type TimeRange } from "../lib/timeRange";
import { followsGlobal, ownPeriodKey, useTimeRangeStore } from "../store/useTimeRangeStore";
import type { Widget } from "../types";
import { GRAPH_BUCKETS } from "../components/widgets/graph-parts";
import { useSensors } from "./queries";

/** ダイアログや表を開いた時点の範囲。range = 表示の指定（ファイル名・リンクに使う）、bounds = 実際の開始と終了、nonce = 開いた回を区別する値 */
export interface WidgetSnapshot {
  range: TimeRange;
  bounds: ResolvedRange;
  nonce: number;
}

/** 今の表示範囲を記録する（表・CSV・リンクで共通）。期間の決め方はグラフと同じ（固有の期間か、全体の期間か） */
export function takeSnapshot(widget: Widget): WidgetSnapshot {
  const store = useTimeRangeStore.getState();
  const independent = widget.config.independentTime === true;
  // 同期しないグラフで、そのグラフだけの期間があれば、画面と同じくそれを使う
  const own = independent ? store.ownPeriods[widget.id] : undefined;
  const range =
    own && own.key === ownPeriodKey(store, widget.id)
      ? periodToRange(own.period)
      : effectiveRange(widget, independent ? store.barRange : store.range, followsGlobal(store, widget));
  const now = Date.now();
  return { range, bounds: resolveRange(range, now), nonce: now };
}

export function useWidgetSeries(widget: Widget, snapshot: WidgetSnapshot | null) {
  const { data: sensors } = useSensors();
  const ids = graphSensorIds(widget);
  const options = graphDataOptions(widget.config, ids.length);
  const aggregation = options.aggregation;
  const spec = snapshot ? fetchSpec(options, snapshot.bounds, GRAPH_BUCKETS) : null;
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: ["widget-export", id, snapshot?.nonce ?? 0, spec?.from, spec?.to, spec?.buckets],
      queryFn: () =>
        fetchSensorReadingsDownsampled(
          id,
          new Date((spec as { from: number }).from).toISOString(),
          new Date((spec as { to: number }).to).toISOString(),
          (spec as { buckets: number }).buckets,
        ),
      enabled: snapshot !== null,
      staleTime: 0,
      gcTime: 60_000,
      retry: 1,
    })),
  });

  const isLoading = snapshot !== null && results.some((r) => r.isPending);
  const isError = results.some((r) => r.isError);
  const ready = snapshot !== null && !isLoading && !isError;
  // 取得の結果が変わったときだけ作り直す（描画のたびに行を作り直さない）
  const dataKey = results.map((r) => r.dataUpdatedAt).join(",");
  const { series, rows } = useMemo<{ series: TableSeries[]; rows: TableRow[] }>(() => {
    if (!ready) return { series: [], rows: [] };
    const made = ids.map((id, i) => {
      const sensor = sensors?.find((s) => s.id === id);
      return {
        name: widget.config.seriesNames?.[id]?.trim() || sensor?.name || id,
        unit: sensor?.unit ?? "",
        buckets: spec ? [...withEmptyBuckets(results[i].data?.buckets ?? [], spec, aggregation, Date.now())] : [],
      };
    });
    return { series: made, rows: buildTableRows(made, aggregation) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- results は毎回新しい配列。結果の更新時刻（dataKey）で代わりに見る
  }, [ready, dataKey, ids.join(","), sensors, aggregation, widget.config.seriesNames]);

  return {
    ready,
    isLoading,
    isError,
    series,
    rows,
    refetch: () => results.forEach((r) => void r.refetch()),
  };
}
