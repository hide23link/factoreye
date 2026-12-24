/**
 * 部品を選んだときに下の棚に出る行: 付ける札・数字（名前・位置と大きさ・部品ごとの値）・線へ。
 * 変更は、札を置く・つまみを離すたびに保存する（保存ボタンは無い）。
 *
 * 【誰が使うか】DashboardTray。
 * 【引数（props）】widget=選んだ部品、dashboard=属するダッシュボード。
 */
import { useQueryClient } from "@tanstack/react-query";

import { useSensors } from "../../../hooks/queries";
import { useWidgetActions } from "../../../hooks/useWidgetActions";
import { updateSensor } from "../../../lib/api";
import { applyForm } from "../../../lib/apply-form";
import { describeActionError } from "../../../lib/errors";
import { GRAPH_COLORS } from "../../../lib/graph-config";
import { TRAY_KIND } from "../../../lib/tray-payload";
import { widgetForms } from "../../../lib/widget-forms";
import { clampPlacement } from "../../../lib/widget-layout";
import { isGraphType, widgetSensorList } from "../../../lib/widget-sensor-slots";
import { widgetToggles } from "../../../lib/widget-toggles";
import { useEditorStore } from "../../../store/useEditorStore";
import type { DashboardDetail, Widget } from "../../../types";
import { Chip } from "../../grab/Chip";
import { ChoiceDial, Dial } from "../../grab/Dial";
import { TrayRow } from "../../grab/Tray";
import type { SettingProps } from "../settings/shared";
import { TypeDials } from "../settings/TypeDials";
import { TextTag } from "./TextTag";

const COLOR_NAMES = ["青", "桃", "緑", "黄緑", "紫", "青緑", "茶", "灰"];

/** まだ付いていない札。部品に重ねると付く（付いた札は、部品の下の帯に出る） */
function ToggleRow({ widget }: { widget: Widget }) {
  const missing = widgetToggles(widget).filter((toggle) => !toggle.isOn);
  if (missing.length === 0) return null;
  return (
    <TrayRow title="付ける札">
      {missing.map((toggle) => (
        <Chip key={toggle.id} payload={{ kind: TRAY_KIND.toggle, id: toggle.id, label: toggle.label }} />
      ))}
    </TrayRow>
  );
}

/** 位置と大きさ（1 から数える）。キーボードでも、部品を動かして大きさを変えられる */
function PlacementDials({ widget, actions }: SettingProps) {
  const current = { column: widget.gridColumn, row: widget.gridRow, width: widget.gridWidth, height: widget.gridHeight };
  const apply = (change: Partial<typeof current>) => {
    const next = clampPlacement({ ...current, ...change });
    return actions.saveLayout([{ i: widget.id, x: next.column - 1, y: next.row - 1, w: next.width, h: next.height }]);
  };
  return (
    <>
      <Dial label="列" value={current.column} min={1} max={12} onChange={(v) => (v === null ? undefined : apply({ column: v }))} inStrip />
      <Dial label="行" value={current.row} min={1} onChange={(v) => (v === null ? undefined : apply({ row: v }))} inStrip />
      <Dial label="幅" value={current.width} min={1} max={12} onChange={(v) => (v === null ? undefined : apply({ width: v }))} inStrip />
      <Dial label="高さ" value={current.height} min={1} max={40} onChange={(v) => (v === null ? undefined : apply({ height: v }))} inStrip />
    </>
  );
}

/** センサーそのものの名前（変えると、ほかの画面にも出る） */
function SensorNameTags({ widget }: { widget: Widget }) {
  const { data: sensors } = useSensors();
  const queryClient = useQueryClient();
  const rename = async (id: string, text: string) => {
    if (!text) return;
    try {
      await updateSensor(id, { name: text });
      await queryClient.invalidateQueries({ queryKey: ["sensors"] });
    } catch (error) {
      useEditorStore.getState().showToast(describeActionError(error, "センサーの名前の変更"));
    }
  };
  return (
    <>
      {widgetSensorList(widget).map((id) => {
        const name = sensors?.find((s) => s.id === id)?.name ?? id;
        return <TextTag key={id} label="センサーの名前" value={name} onDone={(text) => void rename(id, text)} />;
      })}
    </>
  );
}

/** グラフの線の札に重ねる札: 隠す・右の軸へ・色 */
function LineToolRow() {
  return (
    <TrayRow title="線へ">
      <Chip payload={{ kind: TRAY_KIND.hideLine, id: "hide", label: "隠す" }} />
      <Chip payload={{ kind: TRAY_KIND.rightAxis, id: "right", label: "右の軸へ" }} />
      {GRAPH_COLORS.map((color, index) => (
        <Chip
          key={color}
          payload={{ kind: TRAY_KIND.color, id: color, label: COLOR_NAMES[index] }}
          icon={<i aria-hidden="true" className="h-4 w-4 shrink-0 rounded-full" style={{ backgroundColor: color }} />}
        />
      ))}
    </TrayRow>
  );
}

export function SelectedRows({ widget, dashboard }: { widget: Widget; dashboard: DashboardDetail }) {
  const actions = useWidgetActions(dashboard);
  const forms = widgetForms(widget);
  return (
    <>
      <ToggleRow widget={widget} />
      <TrayRow title="数字">
        <TextTag label="タイトル" value={widget.config.title ?? ""} placeholder="タイトルなし" onDone={(text) => void actions.patchConfig(widget, { title: text || undefined })} />
        {forms && (
          <ChoiceDial
            label="形"
            value={forms.index}
            options={forms.labels.map((label, value) => ({ value, label }))}
            onChange={(index) => applyForm(actions, widget, forms.change(index))}
            inStrip
          />
        )}
        <TypeDials widget={widget} actions={actions} />
        <SensorNameTags widget={widget} />
        <PlacementDials widget={widget} actions={actions} />
      </TrayRow>
      {isGraphType(widget.type) && <LineToolRow />}
    </>
  );
}
