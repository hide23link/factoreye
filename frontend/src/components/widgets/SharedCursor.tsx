/**
 * ふつうのグラフ（SensorGraph）・複数のグラフ（MultiSensorComparison）の、共有のカーソル（useCursorTimeStore）の部品。
 * 共有の時刻そのもの（計器グラフ・凡例の表・リンクの画面の上の数字と連動する）は残している。
 * グラフの上に縦線と時刻の札を描くのはやめた（2026-12-22）。重ねた点の値は PointValueLabel が出す。
 *
 * - CursorResetButton: カーソルを動かしたあとだけ出る「今に戻す」ボタン
 *
（マウスを動かしたときに共有の時刻を更新するイベントは、lib/shared-cursor.ts の withSharedCursor）
 *
 * 【誰が使うか】SensorGraphWidget・MultiSensorComparisonWidget。
 */
import { useCursorTimeStore } from "../../store/useCursorTimeStore";

/**
 * カーソルを動かしたあとだけ出る「今に戻す」ボタン（共有の時刻を、現在位置に戻す）。
 * グラフの右上に重ねて置く（親は relative にする）。カーソルを動かしたグラフ（widgetId）にだけ出す。
 */
export function CursorResetButton({ widgetId }: { widgetId: string }) {
  const moved = useCursorTimeStore((s) => s.time !== null && (s.owner === null || s.owner === widgetId));
  const reset = useCursorTimeStore((s) => s.reset);
  if (!moved) return null;
  return (
    <button
      type="button"
      onClick={reset}
      title="すべてのグラフのカーソルを、現在位置（右端）に戻す"
      // 色は画面の明るさに合わせた変数（暗い画面でも白く浮かない）
      style={{ borderColor: "var(--fe-line)", background: "var(--fe-chrome)", color: "var(--fe-ink)" }}
      className="absolute right-0 top-0 z-10 rounded border px-1.5 py-0.5 text-[10px] font-bold hover:opacity-80"
    >
      カーソルを今に戻す
    </button>
  );
}
