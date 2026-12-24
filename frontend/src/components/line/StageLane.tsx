/**
 * 「ラインの設定」の窓の中の、工程を左から順に並べる欄。工程の中に号機の枠、号機の枠の中に個数・間隔・項目の置き場がある。
 *
 * 操作: 札を引き上げて置く・並べ替える・下へ運んで片付ける。帯の札は、押すと名前を直せる。
 * 置くもの: 新しい工程（欄へ）、新しい号機（工程へ）、⚑ 出口（工程へ）、センサー（号機へ）、項目の札（号機・項目へ）。
 *
 * 【誰が使うか】LineSettingsDialog.tsx。
 * 【引数（props）】line = 下書きのライン、sensors = センサー（読み込み中は undefined）、onChange = 直したラインを返す先。
 */
import { useRef, type KeyboardEvent, type MouseEvent } from "react";

import { useDropTarget } from "../../lib/grab/use-drop-target";
import { insertIndexAt } from "../../lib/grab/targets";
import { ITEM_KINDS, ITEM_NAMES, MAX_ITEMS, MAX_STAGES, MAX_STATIONS, moved, newItem, newStage, newStation, outputStage } from "../../lib/line-definition";
import { limitsOf, rangeText } from "../../lib/line-items";
import type { Line, LineItem, LineStage, LineStation, Sensor } from "../../types";
import { Chip } from "../grab/Chip";
import { Dial } from "../grab/Dial";
import { useTextPopup } from "../grab/TextPopup";
import { addItem, assignSensor, movedTo, moveStation, removeStage, replaceStage, stageOfStation, withKind } from "./line-edit";
import { pointOf } from "./tap-point";

interface LaneProps {
  line: Line;
  sensors: Sensor[] | undefined;
  onChange: (line: Line) => void;
}

/** 帯を押して、名前をその場で直す */
function useRename(label: string, value: string, maxLength: number, commit: (name: string) => void) {
  const { ask, popup } = useTextPopup();
  const rename = (event: MouseEvent | KeyboardEvent) => ask({ label, value, point: pointOf(event), onDone: (name) => commit(name.slice(0, maxLength)) });
  return { rename, popup };
}

export function StageLane({ line, sensors, onChange }: LaneProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const full = line.stages.length >= MAX_STAGES;
  const drop = useDropTarget({
    accepts: (payload) => {
      if (payload.kind === "new-stage") return full ? `工程は ${MAX_STAGES} 個までです` : true;
      return payload.kind === "stage";
    },
    onDrop: (payload, { point }) => {
      const list = listRef.current;
      if (!list) return;
      if (payload.kind === "stage") return onChange({ ...line, stages: movedTo(line.stages, payload.id, insertIndexAt(list, point, payload.id)) });
      const at = insertIndexAt(list, point);
      const stages = [...line.stages];
      stages.splice(at, 0, newStage(`工程${line.stages.length + 1}`));
      onChange({ ...line, stages });
    },
  });
  // 出口の指定がなければ、計測している最後の工程が出口（どれも計測していなければ、最後の工程）
  const exitId = line.stages.some((stage) => stage.id === line.outputStageId) ? line.outputStageId : (outputStage(line) ?? line.stages.at(-1))?.id;
  return (
    <div {...drop.props} role="group" aria-label="工程の並び" className={`mt-3 overflow-x-auto rounded-xl p-1 ${drop.className}`}>
      <div ref={listRef} className="flex items-start gap-3">
        {line.stages.map((stage, i) => (
          <StageCard key={stage.id} number={i + 1} stage={stage} line={line} isExit={stage.id === exitId} sensors={sensors} onChange={onChange} />
        ))}
      </div>
    </div>
  );
}

interface StageProps extends LaneProps {
  number: number;
  stage: LineStage;
  isExit: boolean;
}

/** 出口の札。ほかの工程へ運べる。外へ出すと「自動（最後の計測工程）」に戻る */
function ExitFlag({ line, onChange }: { line: Line; onChange: (line: Line) => void }) {
  const automatic = line.outputStageId === null;
  const reset = () => onChange({ ...line, outputStageId: null });
  return (
    <div data-grab-own>
      <Chip attached payload={{ kind: "flag", id: "exit", label: automatic ? "⚑ 出口（自動）" : "⚑ 出口" }} onDragOut={automatic ? undefined : reset} onRemove={automatic ? undefined : reset} />
    </div>
  );
}

function StageCard({ number, stage, line, isExit, sensors, onChange }: StageProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const { rename, popup } = useRename("工程の名前", stage.name, 40, (name) => onChange(replaceStage(line, { ...stage, name })));
  const full = stage.stations.length >= MAX_STATIONS;
  const drop = useDropTarget({
    accepts: (payload) => {
      if (payload.kind === "flag") return true;
      if (payload.kind === "new-station") return full ? `号機は ${MAX_STATIONS} 台までです` : true;
      if (payload.kind !== "station") return false;
      const from = stageOfStation(line, payload.id);
      if (!from || from.id === stage.id) return true;
      if (from.stations.length === 1) return "工程には、号機が 1 台は必要です";
      return full ? `号機は ${MAX_STATIONS} 台までです` : true;
    },
    onDrop: (payload, { point }) => {
      if (payload.kind === "flag") onChange({ ...line, outputStageId: stage.id });
      else if (payload.kind === "new-station") onChange(replaceStage(line, { ...stage, stations: [...stage.stations, newStation(`${stage.name}${stage.stations.length + 1}号機`.slice(0, 40))] }));
      else if (listRef.current) onChange(moveStation(line, payload.id, stage.id, insertIndexAt(listRef.current, point, payload.id)));
    },
  });
  const stepBy = (step: -1 | 1) => onChange({ ...line, stages: moved(line.stages, number - 1, step) });
  return (
    <div data-grab-item={stage.id} {...drop.props} role="group" aria-label={`工程 ${number}`} className={`min-w-[15rem] max-w-[20rem] flex-[1_0_15rem] rounded-xl border border-gray-200 bg-gray-50 p-2 ${drop.className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Chip
          attached
          payload={{ kind: "stage", id: stage.id, label: stage.name || "（名前なし）" }}
          sub={`工程 ${number}`}
          onTap={rename}
          onMove={stepBy}
          onRemove={line.stages.length > 1 ? () => onChange(removeStage(line, stage.id)) : undefined}
        />
        {isExit && <ExitFlag line={line} onChange={onChange} />}
      </div>
      <div ref={listRef} className="mt-2 flex flex-col gap-2">
        {stage.stations.map((station, j) => (
          <StationCard
            key={station.id}
            station={station}
            sensors={sensors}
            onChange={(next) => onChange(replaceStage(line, { ...stage, stations: stage.stations.map((s) => (s.id === next.id ? next : s)) }))}
            onMove={(step) => onChange(replaceStage(line, { ...stage, stations: moved(stage.stations, j, step) }))}
            onRemove={stage.stations.length > 1 ? () => onChange(replaceStage(line, { ...stage, stations: stage.stations.filter((s) => s.id !== station.id) })) : undefined}
          />
        ))}
      </div>
      {popup}
    </div>
  );
}

interface StationProps {
  station: LineStation;
  sensors: Sensor[] | undefined;
  onChange: (station: LineStation) => void;
  onMove: (step: -1 | 1) => void;
  onRemove?: () => void;
}

function StationCard({ station, sensors, onChange, onMove, onRemove }: StationProps) {
  const set = (change: Partial<LineStation>) => onChange({ ...station, ...change });
  const { rename, popup } = useRename("号機の名前", station.name, 40, (name) => set({ name }));
  const drop = useDropTarget({
    accepts: (payload) => {
      if (payload.kind === "new-item") return station.items.length >= MAX_ITEMS ? `項目は ${MAX_ITEMS} 個までです` : true;
      const sensor = payload.kind === "sensor" ? sensors?.find((s) => s.id === payload.id) : undefined;
      if (!sensor) return false;
      const result = assignSensor(station, sensor);
      return typeof result === "string" ? result : true;
    },
    onDrop: (payload) => {
      if (payload.kind === "new-item") {
        const kind = payload.id as LineItem["kind"];
        return onChange(addItem(station, { ...newItem(), kind, name: ITEM_NAMES[kind] }));
      }
      const sensor = sensors?.find((s) => s.id === payload.id);
      const result = sensor ? assignSensor(station, sensor) : null;
      if (result && typeof result !== "string") onChange(result);
    },
  });
  return (
    <div data-grab-item={station.id} {...drop.props} role="group" aria-label={`号機 ${station.name}`} className={`flex flex-col gap-2 rounded-lg border border-gray-200 bg-white p-2 ${drop.className}`}>
      <Chip attached payload={{ kind: "station", id: station.id, label: station.name || "（名前なし）" }} onTap={rename} onMove={onMove} onRemove={onRemove} />
      <SensorSlot label="個数のセンサー" slotId={`${station.id}|count`} sensorId={station.countSensorId} sensors={sensors} onChange={(countSensorId) => set({ countSensorId })} />
      <SensorSlot label="間隔のセンサー（秒）" slotId={`${station.id}|cycle`} sensorId={station.cycleSensorId} sensors={sensors} onChange={(cycleSensorId) => set({ cycleSensorId })} />
      {station.items.map((item) => (
        <ItemRow
          key={item.id}
          item={item}
          sensors={sensors}
          onChange={(next) => set({ items: station.items.map((t) => (t.id === next.id ? next : t)) })}
          onRemove={() => set({ items: station.items.filter((t) => t.id !== item.id) })}
        />
      ))}
      <div className="flex flex-wrap gap-2">
        <Dial label="1信号の個数" value={station.perSignal} min={1} max={10000} onChange={(v) => v !== null && set({ perSignal: Math.round(v) })} />
        <Dial label="この号機の基準の間隔" unit="秒" value={station.baseSeconds} min={0.1} max={86400} step={0.5} allowEmpty emptyText="ラインと同じ" onChange={(baseSeconds) => set({ baseSeconds })} />
      </div>
      {popup}
    </div>
  );
}

/** センサーの置き場。置いたセンサーは札になり、外へ出すと外れる */
function SensorSlot({ label, slotId, sensorId, sensors, onChange }: { label: string; slotId: string; sensorId: string | null; sensors: Sensor[] | undefined; onChange: (id: string | null) => void }) {
  const drop = useDropTarget({ accepts: (payload) => payload.kind === "sensor", onDrop: (payload) => onChange(payload.id) });
  const sensor = sensors?.find((s) => s.id === sensorId);
  const missing = sensors ? "未設定（削除されたセンサー）" : "読み込み中...";
  const clear = () => onChange(null);
  return (
    <div {...drop.props} role="group" aria-label={label} data-grab-own className={`flex min-h-12 flex-wrap items-center gap-2 rounded-lg border-2 border-dashed border-gray-300 px-2 py-1 text-xs text-gray-500 ${drop.className}`}>
      <span>{label}</span>
      {sensorId === null ? (
        <span>センサーをここへ</span>
      ) : (
        <Chip attached payload={{ kind: "slot-sensor", id: slotId, label: sensor?.name ?? missing }} sub={sensor?.unit} onDragOut={clear} onRemove={clear} />
      )}
    </div>
  );
}

/** 範囲はセンサーのしきい値を使うので、ここでは入力せず、今の値を見せる */
function itemNote(item: LineItem, sensor: Sensor | undefined): string | null {
  if (item.kind !== "value" || !sensor) return null;
  return `範囲: ${rangeText({ ...limitsOf(sensor), unit: sensor.unit === "-" ? "" : sensor.unit })}（センサーの設定のアラームしきい値）`;
}

const KIND_SHORT: Record<LineItem["kind"], string> = { value: "測定値", run: "運転信号", alarm: "異常コード" };

function ItemRow({ item, sensors, onChange, onRemove }: { item: LineItem; sensors: Sensor[] | undefined; onChange: (item: LineItem) => void; onRemove: () => void }) {
  const set = (change: Partial<LineItem>) => onChange({ ...item, ...change });
  const { rename, popup } = useRename("項目の名前", item.name, 40, (name) => set({ name }));
  const codes = useRename("コードの意味（例 1=過負荷, 2=扉が開）", item.codes, 500, (text) => set({ codes: text }));
  const drop = useDropTarget({
    accepts: (payload) => payload.kind === "new-item" || payload.kind === "sensor",
    onDrop: (payload) => (payload.kind === "sensor" ? set({ sensorId: payload.id }) : onChange(withKind(item, payload.id as LineItem["kind"]))),
  });
  const note = itemNote(item, sensors?.find((s) => s.id === item.sensorId));
  return (
    <div {...drop.props} role="group" aria-label={`項目 ${item.name}`} className={`flex flex-col gap-1 border-l-4 border-gray-200 pl-2 ${drop.className}`}>
      <div data-grab-own className="flex flex-wrap items-center gap-2">
        <Chip attached payload={{ kind: "item", id: item.id, label: item.name || "（名前なし）" }} sub={<span title={ITEM_KINDS[item.kind]}>{KIND_SHORT[item.kind]}</span>} onTap={rename} onDragOut={onRemove} onRemove={onRemove} />
        {item.kind === "alarm" && (
          <button type="button" onClick={codes.rename} className="min-h-10 max-w-full truncate rounded-lg border border-gray-300 px-2 text-xs">
            コードの意味: {item.codes || "未入力"}
          </button>
        )}
      </div>
      <SensorSlot label="項目のセンサー" slotId={`${item.id}|item`} sensorId={item.sensorId} sensors={sensors} onChange={(sensorId) => set({ sensorId })} />
      {note && <p className="text-xs text-gray-500">{note}</p>}
      {popup}
      {codes.popup}
    </div>
  );
}
