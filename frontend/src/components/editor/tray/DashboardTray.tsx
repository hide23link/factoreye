/**
 * ダッシュボードの下の棚。
 * - 見る: 新着・道具の札
 * - 直す: 部品・センサー・道具。部品を選ぶと、付ける札と数字の札に変わる
 *
 * 【誰が使うか】DashboardView。
 * 【引数（props）】dashboard=表示中のダッシュボード、editing=直すモードか、onTool=押すだけで動く道具、
 *   footer=直すモードで何も選んでいないときの、この画面の行（説明・削除）。
 */
import { useEffect, type ReactNode } from "react";

import { guessSensorKind } from "../../../lib/sensor-kind";
import { isLinePart } from "../../../lib/widget-catalog";
import { TRAY_KIND, type ToolId } from "../../../lib/tray-payload";
import { useEditorStore } from "../../../store/useEditorStore";
import { useNewSensorStore } from "../../../store/useNewSensorStore";
import type { DashboardDetail, Widget } from "../../../types";
import { Chip } from "../../grab/Chip";
import { Tray, TrayRow } from "../../grab/Tray";
import { LineChips } from "./LineChips";
import { PartChips } from "./PartChips";
import { SelectedRows } from "./SelectedRows";
import { SensorChips } from "./SensorChips";
import { ToolChips } from "./ToolChips";

const VIEW_TOOLS: ToolId[] = ["fullscreen", "table", "csv", "link", "refresh", "acknowledge"];
const EDIT_TOOLS: ToolId[] = ["duplicate", "remove", ...VIEW_TOOLS];

/** 届いたばかりのセンサー。画面に置くとグラフになり、下の「片付け」へ運ぶと「あとで」 */
function NewsChips({ editing }: { editing: boolean }) {
  const sensors = useNewSensorStore((s) => s.sensors);
  const markSeen = useNewSensorStore((s) => s.markSeen);
  return (
    <>
      {sensors.map((sensor) => (
        <Chip
          key={sensor.id}
          payload={{ kind: TRAY_KIND.news, id: sensor.id, label: sensor.name }}
          sub="新着"
          // 見るモードで押したら、置けるように直すモードにする
          onTap={editing ? undefined : () => useEditorStore.getState().startEditing()}
          onRemove={() => markSeen([sensor.id])}
        />
      ))}
    </>
  );
}

/** 選んだ部品に向くセンサーの種類（向き先が決まっていなければ null） */
function suitedKind(widget: Widget | undefined) {
  if (widget?.type === "ProductionStatus") return "state" as const;
  if (widget?.type === "ProductionPlan") return "count" as const;
  return widget ? guessSensorKind({ name: "", unit: "℃" }) : null;
}

export function DashboardTray({
  dashboard,
  editing,
  onTool,
  footer,
}: {
  dashboard: DashboardDetail;
  editing: boolean;
  onTool: (tool: ToolId) => void;
  footer?: ReactNode;
}) {
  const selectedId = useEditorStore((s) => s.selectedWidgetId);
  const selected = editing ? dashboard.widgets.find((w) => w.id === selectedId) : undefined;
  const hasNews = useNewSensorStore((s) => s.sensors.length > 0);
  useEffect(() => {
    useNewSensorStore.setState({ trayShown: true });
    return () => useNewSensorStore.setState({ trayShown: false });
  }, []);

  return (
    <Tray label="下の棚">
      {hasNews && (
        <TrayRow title="新着">
          <NewsChips editing={editing} />
        </TrayRow>
      )}
      {selected && <SelectedRows key={selected.id} widget={selected} dashboard={dashboard} />}
      {editing && !selected && (
        <TrayRow title="部品">
          <PartChips />
        </TrayRow>
      )}
      {editing && (
        <SensorChips suited={suitedKind(selected)}>
          {selected && isLinePart(selected.type) && selected.type !== "LineList" && <LineChips />}
        </SensorChips>
      )}
      <TrayRow title="道具">
        {selected && (
          <button
            type="button"
            onClick={() => useEditorStore.getState().select(null)}
            className="min-h-[2.625rem] shrink-0 whitespace-nowrap rounded-xl border border-gray-300 bg-white px-3 text-sm font-semibold"
          >
            ‹ 部品の一覧に戻る
          </button>
        )}
        <ToolChips tools={editing ? EDIT_TOOLS : VIEW_TOOLS} onTap={onTool} />
      </TrayRow>
      {editing && !selected && footer}
    </Tray>
  );
}
