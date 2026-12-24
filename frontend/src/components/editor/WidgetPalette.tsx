/**
 * ウィジェットの部品バー。「＋ ウィジェット」を押すと、種類が横に並ぶ。
 * 種類にマウスを合わせると見本の吹き出しが出る。キャンバスにドラッグして置ける。クリックでも追加できる（ドラッグできない人のため）。
 * センサー棚とは別の窓で、キャンバスの上に重ねて出す（キャンバスの大きさを変えないため）。
 *
 * 【誰が使うか】DashboardView（編集モードの上部）。
 * 【引数（props）】dashboard = 編集中のダッシュボード。
 */
import { useWidgetActions } from "../../hooks/useWidgetActions";
import { WIDGET_KINDS } from "../../lib/widget-catalog";
import { widgetPreview } from "../../lib/widget-preview";
import { useEditorStore } from "../../store/useEditorStore";
import type { DashboardDetail, WidgetType } from "../../types";
import { PreviewTip } from "./PreviewTip";
import { WidgetIcon } from "./WidgetIcon";

export function WidgetPalette({ dashboard }: { dashboard: DashboardDetail }) {
  const setDragging = useEditorStore((s) => s.setDragging);
  const setPartsOpen = useEditorStore((s) => s.setPartsOpen);
  const actions = useWidgetActions(dashboard);
  const add = (type: WidgetType) => {
    setPartsOpen(false);
    void actions.addByType(type);
  };

  return (
    <div
      role="group"
      data-preview-bound
      aria-label="ウィジェットの種類"
      className="flex w-[min(780px,calc(100vw-1rem))] flex-wrap gap-2 rounded-xl border border-gray-200 bg-white p-2.5 shadow-lg"
    >
      <p className="w-full text-xs text-gray-500">種類をキャンバスにドラッグ。置いた場所に入ります。クリックでも追加できます。</p>
      {WIDGET_KINDS.map((kind) => (
        <PreviewTip key={kind.type} preview={widgetPreview(kind.type)} onConfirm={() => add(kind.type)} boundary="[data-preview-bound]" className="flex">
          <div
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData("text/plain", kind.label);
              e.dataTransfer.effectAllowed = "copy";
              setDragging({ kind: "widgetType", type: kind.type });
            }}
            onDragEnd={() => setDragging(null)}
          >
            <button
              type="button"
              onClick={() => add(kind.type)}
              className="flex w-36 cursor-grab items-center gap-2 rounded-lg border border-gray-200 bg-white p-2 text-left hover:border-blue-500"
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-600">
                <WidgetIcon type={kind.type} size={18} />
              </span>
              <span className="min-w-0">
                <b className="block truncate text-sm">
                  {kind.label}
                  {/* NEW の印は、新しい種類を足したときに付け替える（前は生産管理、いまはゲージ） */}
                  {kind.type === "Gauge" && (
                    <em className="ml-1 rounded bg-blue-600 px-1 py-px align-[1px] text-[10px] font-bold not-italic text-white">NEW</em>
                  )}
                </b>
                <span className="line-clamp-2 text-[11px] leading-tight text-gray-500">{kind.description}</span>
              </span>
            </button>
          </div>
        </PreviewTip>
      ))}
    </div>
  );
}
