/**
 * グラフの下に開く「データの表」と、そのためのデータ取得。表を開いている間だけ描く。
 *
 * 【誰が使うか】WidgetCard（⚙ の「データを表で見る」で開く）。
 * 【引数（props）】widget = 対象のグラフ、snapshot = 表を開いた時点の表示範囲、onClose = 表を閉じる。
 */
import { useWidgetSeries, type WidgetSnapshot } from "../hooks/useWidgetSeries";
import type { Widget } from "../types";
import { WidgetTable } from "./WidgetTable";

export function WidgetDataTable({ widget, snapshot, onClose }: { widget: Widget; snapshot: WidgetSnapshot; onClose: () => void }) {
  const data = useWidgetSeries(widget, snapshot);
  return <WidgetTable series={data.series} rows={data.rows} loading={data.isLoading} error={data.isError} onRetry={data.refetch} onClose={onClose} />;
}
