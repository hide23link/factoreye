/**
 * データがそろったら CSV を保存して、すぐ消える（画面には何も出さない）。「CSV」の札を部品に重ねたときに使う。
 *
 * 【誰が使うか】WidgetCard。
 * 【引数（props）】widget=対象、onDone=終わったとき（失敗は message に理由が入る）。
 */
import { useEffect, useState } from "react";

import { useSensors } from "../hooks/queries";
import { takeSnapshot, useWidgetSeries } from "../hooks/useWidgetSeries";
import { buildCsv, csvFileName, downloadCsv } from "../lib/csv";
import { graphName } from "../lib/graph-link";
import { buildCsvRows, periodLabel } from "../lib/widget-table";
import type { Widget } from "../types";

export function CsvDownload({ widget, onDone }: { widget: Widget; onDone: (message: string) => void }) {
  const { data: sensors } = useSensors();
  const [snapshot] = useState(() => takeSnapshot(widget));
  const { ready, isError, series, rows } = useWidgetSeries(widget, snapshot);

  useEffect(() => {
    if (isError) onDone("CSV のデータを取得できませんでした");
    if (isError || !ready) return;
    downloadCsv(
      csvFileName(graphName(widget, sensors), periodLabel(snapshot.range, snapshot.bounds)),
      buildCsv(buildCsvRows(series, rows)),
    );
    onDone("CSV を保存しました");
    // 保存は 1 回だけ（onDone で、この部品が消える）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, isError]);

  return null;
}
