/**
 * 選んだ部品の下に出る「付いている札」の帯。部品の外へ引くか、Delete で外す。
 * - 線の札（センサー）: 押すと凡例の名前、別の札へ重ねると並べ替え。「隠す」「右の軸へ」「色」の札を重ねられる
 * - ラインの札、付ける札（しきい値の線など）
 *
 * 【誰が使うか】WidgetCard（直すモードで選んだとき）。
 * 【引数（props）】widget=部品、actions=保存の操作。
 */
import { useLineConfig, useSensors } from "../hooks/queries";
import type { useWidgetActions } from "../hooks/useWidgetActions";
import { graphAxisSides, graphColor, graphSensorIds } from "../lib/graph-config";
import { useDropTarget } from "../lib/grab/use-drop-target";
import type { Payload } from "../lib/grab/targets";
import { TRAY_KIND } from "../lib/tray-payload";
import { widgetForms } from "../lib/widget-forms";
import {
  isGraphType,
  moveSensorPatch,
  recolorPatch,
  removeSensorPatch,
  sensorSlots,
  toggleHiddenPatch,
  type SlotName,
} from "../lib/widget-sensor-slots";
import { isLinePart } from "../lib/widget-catalog";
import { widgetToggles } from "../lib/widget-toggles";
import { useEditorStore } from "../store/useEditorStore";
import type { Widget } from "../types";
import { Chip } from "./grab/Chip";
import { useTextPopup } from "./grab/TextPopup";

type Actions = ReturnType<typeof useWidgetActions>;

interface SeriesChipProps {
  widget: Widget;
  actions: Actions;
  slot: SlotName;
  sensorId: string;
  index: number;
  note: string;
}

function SeriesChip({ widget, actions, slot, sensorId, index, note }: SeriesChipProps) {
  const { data: sensors } = useSensors();
  const { ask, popup } = useTextPopup();
  const graph = isGraphType(widget.type);
  const name = sensors?.find((s) => s.id === sensorId)?.name ?? sensorId;
  const seriesName = widget.config.seriesNames?.[sensorId] ?? "";
  const dragId = `${widget.id}|${slot}|${index}`;

  const fromIndex = (payload: Payload) => {
    const [widgetId, fromSlot, from] = payload.id.split("|");
    return widgetId === widget.id && fromSlot === slot ? Number(from) : null;
  };
  const move = (from: number, to: number) => void actions.patchFromLatest(widget, (latest) => moveSensorPatch(latest, slot, from, to));
  const remove = () => void actions.patchFromLatest(widget, (latest) => removeSensorPatch(latest, slot, index));

  const hide = () => {
    void actions.patchFromLatest(widget, (latest) => {
      const patch = toggleHiddenPatch(latest, sensorId);
      if (!patch) useEditorStore.getState().showToast("全部の線は隠せません");
      return patch;
    });
  };
  const flipAxis = () =>
    void actions.patchFromLatest(widget, (latest) => {
      const ids = graphSensorIds(latest);
      const sides = graphAxisSides(latest.config, ids, (id) => sensors?.find((s) => s.id === id)?.unit).sides;
      const next = sides[sensorId] === "right" ? "left" : "right";
      return { config: { ...latest.config, axisSides: { ...latest.config.axisSides, [sensorId]: next } } };
    });

  const drop = useDropTarget({
    accepts: (payload) => {
      if (payload.kind === TRAY_KIND.attachedSensor) return fromIndex(payload) !== null;
      if (!graph) return false;
      return payload.kind === TRAY_KIND.hideLine || payload.kind === TRAY_KIND.rightAxis || payload.kind === TRAY_KIND.color;
    },
    onDrop: (payload) => {
      const from = fromIndex(payload);
      if (payload.kind === TRAY_KIND.attachedSensor && from !== null) move(from, index);
      else if (payload.kind === TRAY_KIND.hideLine) hide();
      else if (payload.kind === TRAY_KIND.rightAxis) flipAxis();
      else if (payload.kind === TRAY_KIND.color) void actions.patchFromLatest(widget, (latest) => recolorPatch(latest, index, payload.id));
    },
  });

  const rename = (element: Element) => {
    const box = element.getBoundingClientRect();
    ask({
      label: `${name} の凡例の名前`,
      value: seriesName,
      point: { x: box.left + box.width / 2, y: box.top },
      onDone: (text) => {
        const next = { ...widget.config.seriesNames, [sensorId]: text };
        if (!text) delete next[sensorId];
        void actions.patchConfig(widget, { seriesNames: next });
      },
    });
  };

  return (
    <span {...drop.props} className={`inline-flex rounded-xl ${drop.className}`}>
      <Chip
        attached
        payload={{ kind: TRAY_KIND.attachedSensor, id: dragId, label: seriesName || name }}
        icon={graph ? <i aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: graphColor(widget, index) }} /> : undefined}
        sub={note || undefined}
        onTap={graph ? (event) => rename(event.currentTarget as Element) : undefined}
        onRemove={remove}
        onDragOut={remove}
        onMove={(step) => move(index, index + step)}
      />
      {popup}
    </span>
  );
}

function LineNameChip({ widget, actions }: { widget: Widget; actions: Actions }) {
  const { data } = useLineConfig();
  const lineId = widget.config.lineId as string;
  const name = data?.definition.lines.find((line) => line.id === lineId)?.name ?? "ライン";
  const clear = () => void actions.patchConfig(widget, { lineId: undefined });
  return <Chip attached payload={{ kind: TRAY_KIND.attached, id: `${widget.id}|line`, label: name }} sub="ライン" onRemove={clear} onDragOut={clear} />;
}

/** 線の札の補足（隠し中・右の軸・どちらの差し込み口か） */
function seriesNote(widget: Widget, sensorId: string, slotTitle: string, rightSides: Record<string, string>): string {
  const notes = [];
  if (widget.type === "LineMonitor" || widget.type === "LineMonitorDetail") notes.push(slotTitle);
  if (widget.config.hiddenSensorIds?.includes(sensorId)) notes.push("隠し中");
  if (rightSides[sensorId] === "right") notes.push("右の軸");
  return notes.join("・");
}

export function CardChips({ widget, actions }: { widget: Widget; actions: Actions }) {
  const { data: sensors } = useSensors();
  const unitOf = (id: string) => sensors?.find((s) => s.id === id)?.unit;
  const sides = isGraphType(widget.type) ? graphAxisSides(widget.config, graphSensorIds(widget), unitOf).sides : {};
  const slots = sensorSlots(widget);
  const toggles = widgetToggles(widget).filter((toggle) => toggle.isOn);
  const forms = widgetForms(widget);
  const lineChosen = isLinePart(widget.type) && widget.type !== "LineList" && !!widget.config.lineId;

  return (
    <div
      data-grab-own
      data-grab-keep
      className="widget-no-drag pointer-events-auto absolute bottom-0 left-0 right-7 z-20 flex items-center gap-2 overflow-x-auto border-t border-blue-200 bg-white/95 px-2 py-1"
    >
      {forms && (
        <span className="shrink-0 text-xs text-gray-500">
          ‹ {forms.labels[forms.index]} ›
        </span>
      )}
      {slots.flatMap((slot) =>
        slot.sensorIds.map((sensorId, index) => (
          <SeriesChip
            key={`${slot.name}-${sensorId}`}
            widget={widget}
            actions={actions}
            slot={slot.name}
            sensorId={sensorId}
            index={index}
            note={seriesNote(widget, sensorId, slot.title, sides)}
          />
        )),
      )}
      {slots.length > 0 && slots.every((slot) => slot.sensorIds.length === 0) && (
        <span className="shrink-0 text-xs text-gray-500">センサーの札を、この部品に重ねてください</span>
      )}
      {lineChosen && <LineNameChip widget={widget} actions={actions} />}
      {toggles.map((toggle) => {
        const off = () => void actions.patchConfig(widget, toggle.off);
        return (
          <Chip
            key={toggle.id}
            attached
            payload={{ kind: TRAY_KIND.attached, id: `${widget.id}|${toggle.id}`, label: toggle.label }}
            onRemove={off}
            onDragOut={off}
          />
        );
      })}
    </div>
  );
}
