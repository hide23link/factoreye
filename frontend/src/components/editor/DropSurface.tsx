/**
 * 格子（ウィジェットを並べる場所）を包み、下の棚や一覧から運んだ札を受ける。
 *
 * - 空きの上: 置く場所に点線の枠を出し（ほかの部品と重なるときは、重ならない場所）、離すと部品を作る。
 *   センサーの札なら、種類に合う部品になる。部品の上は、部品の枠（WidgetCard）が受け取る
 * - 道具の札（今すぐ更新・すべて確認・リンク）は、どこに置いても動く
 * - 何もない所を押すと、部品の選択を外す
 * 直すモードでは、列と行の目印（点）も描く。見る・直すで格子の位置と大きさが変わらないよう、飾りは重ねて出す。
 *
 * 【誰が使うか】DashboardView。
 * 【引数（props）】dashboard = 表示中のダッシュボード、editing = 直すモードか、narrow = 縦 1 列の狭い画面か、
 *   onTool = 道具の札を置いたとき、children = 格子。
 */
import { useRef, type ReactNode } from "react";

import { useSensors } from "../../hooks/queries";
import { useElementSize } from "../../hooks/useElementSize";
import { useWidgetActions } from "../../hooks/useWidgetActions";
import { useDropTarget } from "../../lib/grab/use-drop-target";
import { useGrabStore } from "../../lib/grab/store";
import { elementsAt, type Payload } from "../../lib/grab/targets";
import type { Point } from "../../lib/grab/pointer";
import {
  GRID_MARGIN,
  GRID_ROW_HEIGHT,
  columnWidth,
  findFreeSpot,
  pointToCell,
  rectToPixels,
  type GridRect,
} from "../../lib/grid-placement";
import { guessSensorKind } from "../../lib/sensor-kind";
import { TRAY_KIND, type ToolId } from "../../lib/tray-payload";
import { defaultWidgetFor, widgetKind } from "../../lib/widget-catalog";
import { useEditorStore } from "../../store/useEditorStore";
import { useNewSensorStore } from "../../store/useNewSensorStore";
import type { DashboardDetail, Sensor, WidgetType } from "../../types";

const ANYWHERE_TOOLS: readonly string[] = ["refresh", "acknowledge", "link"] satisfies ToolId[];

const isSensorPayload = (payload: Payload) => payload.kind === TRAY_KIND.sensor || payload.kind === TRAY_KIND.news;

export function DropSurface({
  dashboard,
  editing,
  narrow,
  onTool,
  children,
}: {
  dashboard: DashboardDetail;
  editing: boolean;
  narrow: boolean;
  onTool: (tool: ToolId) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { width } = useElementSize(ref);
  const { data: sensors } = useSensors();
  const actions = useWidgetActions(dashboard);
  const metrics = { containerWidth: width, rowHeight: GRID_ROW_HEIGHT, margin: GRID_MARGIN };

  const sensorOf = (payload: Payload): Sensor | undefined => sensors?.find((s) => s.id === payload.id);
  const typeOf = (payload: Payload): WidgetType =>
    payload.kind === TRAY_KIND.part
      ? (payload.id as WidgetType)
      : defaultWidgetFor(guessSensorKind(sensorOf(payload) ?? { name: "", unit: "" }));

  /** その場所に置いたときの枠（ポインターの位置を中心に、重ならない場所を探す） */
  const spotAt = (payload: Payload, point: Point): GridRect | null => {
    const box = ref.current?.getBoundingClientRect();
    const size = widgetKind(typeOf(payload));
    if (!box || !size) return null;
    const cell = pointToCell(metrics, point.x - box.left, point.y - box.top);
    return findFreeSpot(dashboard.widgets, size.width, size.height, cell.column - Math.floor(size.width / 2), cell.row);
  };

  const overWidget = (point: Point) => elementsAt(point).some((element) => element.closest("[data-widget-id]"));

  const place = (payload: Payload, point: Point) => {
    // 部品の上に来たセンサーは、部品が受け取らなかったもの（置けない種類）。裏の空きには置かない
    if (isSensorPayload(payload) && overWidget(point)) {
      useEditorStore.getState().showToast("この部品には、センサーを置けません");
      return;
    }
    const rect = narrow ? null : spotAt(payload, point);
    const position = rect ? { column: rect.column, row: rect.row } : undefined;
    if (payload.kind === TRAY_KIND.part) void actions.addByType(typeOf(payload), position);
    else {
      const sensor = sensorOf(payload);
      if (!sensor) return;
      void actions.addSensor(sensor, position, typeOf(payload));
      if (payload.kind === TRAY_KIND.news) useNewSensorStore.getState().markSeen([sensor.id]);
    }
  };

  const drop = useDropTarget({
    accepts: (payload) => {
      if (payload.kind === TRAY_KIND.tool) return ANYWHERE_TOOLS.includes(payload.id);
      return editing && (payload.kind === TRAY_KIND.part || isSensorPayload(payload));
    },
    onDrop: (payload, { point }) => {
      if (payload.kind === TRAY_KIND.tool) onTool(payload.id as ToolId);
      else place(payload, point);
    },
  });

  const drag = useGrabStore((s) => s.drag);
  const preview =
    drag && drop.state === "over" && !narrow && drag.payload.kind !== TRAY_KIND.tool && !(isSensorPayload(drag.payload) && overWidget(drag.point))
      ? spotAt(drag.payload, drag.point)
      : null;

  // 列と行の目印（点）。react-grid-layout の余白と同じ寸法で並べる
  const cellWidth = width > 0 ? columnWidth(metrics) + GRID_MARGIN : 0;
  const cellHeight = GRID_ROW_HEIGHT + GRID_MARGIN;
  const dotStyle =
    cellWidth > 0
      ? {
          backgroundImage: "radial-gradient(rgb(var(--gray-300)) 1.2px, transparent 1.4px)",
          backgroundSize: `${cellWidth}px ${cellHeight}px`,
          backgroundPosition: `${GRID_MARGIN / 2}px ${GRID_MARGIN / 2}px`,
        }
      : undefined;

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- 何もない所を押して選択を外すだけ。キーボードは Esc
    <div
      ref={ref}
      {...drop.props}
      data-grab-keep
      data-testid="drop-surface"
      onClick={
        editing
          ? (event) => {
              if (!(event.target as Element).closest("[data-widget-id]")) useEditorStore.getState().select(null);
            }
          : undefined
      }
      className={`relative min-h-[320px] flex-1 pb-6 ${drop.className}`}
    >
      {editing && (
        // 列と行の目印と、キャンバスの縁。格子の下に敷く（寸法に影響しない）
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-lg outline-dashed outline-1 outline-slate-300" style={dotStyle} />
      )}
      {children}
      {editing && dashboard.widgets.length === 0 && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center p-4 text-center text-sm text-gray-500">
          <div className="rounded-xl border-2 border-dashed border-gray-300 bg-white/70 px-5 py-4">
            <b className="text-base text-gray-900">下の棚から、部品やセンサーを引き上げてください</b>
            <br />
            センサーは、種類に合うグラフ・計器などになります。札を押してから、ここを押しても置けます。
          </div>
        </div>
      )}
      {preview && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-10 grid place-items-center rounded-lg border-2 border-dashed border-blue-600 bg-blue-50/70 text-sm font-bold text-blue-600"
          style={rectToPixels(metrics, preview)}
        >
          ここに置く
        </div>
      )}
    </div>
  );
}
