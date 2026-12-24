/**
 * ラインの定義を作る・並べ替える・確かめる（画面を持たない）。
 * ラインは「工程（左から順）→ 号機（並列）→ 個数・間隔のセンサー」で表す。
 *
 * 【誰が使うか】components/line/LineSettingsDialog.tsx と、ラインの部品。
 */
import type { Line, LineItem, LineStage, LineStation, Widget } from "../types";
import { DEFAULT_OFFLINE_SECONDS, DEFAULT_STOP_SECONDS } from "./line-monitor";

export const MAX_LINES = 20;
export const MAX_STAGES = 20;
export const MAX_STATIONS = 8;
export const MAX_ITEMS = 8;
/** 停止とみなす時間は、基準の間隔のこの倍より短くしない */
const STOP_BASE_FACTOR = 2.5;

let serial = 0;
/** 定義の中で重ならない ID（backend は 36 文字まで） */
export const newId = () => `${Date.now().toString(36)}-${(serial++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const newStation = (name: string): LineStation => ({ id: newId(), name, countSensorId: null, cycleSensorId: null, perSignal: 1, baseSeconds: null, items: [] });

export const ITEM_KINDS: Record<LineItem["kind"], string> = { value: "測定値（温度・圧力・電流・電圧など）", run: "運転信号（動いている＝1）", alarm: "異常コード（正常＝0）" };
/** 項目を足したとき・種類を変えたときの、初めの名前 */
export const ITEM_NAMES: Record<LineItem["kind"], string> = { value: "温度", run: "運転信号", alarm: "異常コード" };

export const newItem = (): LineItem => ({ id: newId(), kind: "value", name: ITEM_NAMES.value, sensorId: null, codes: "" });

export const newStage = (name: string): LineStage => ({ id: newId(), name, stations: [newStation(name)] });

export const newLine = (name: string): Line => ({
  id: newId(),
  name,
  baseSeconds: 10,
  tolerancePercent: 10,
  stopSeconds: 30,
  offlineSeconds: 30,
  shiftTarget: null,
  outputStageId: null,
  stages: [newStage("工程1")],
});

/** 複製。ID はすべて新しくする（出口の指定は、複製先の同じ順番の工程） */
export function copyLine(line: Line): Line {
  const stages = line.stages.map((stage) => ({ ...stage, id: newId(), stations: stage.stations.map((station) => ({ ...station, id: newId(), items: station.items.map((item) => ({ ...item, id: newId() })) })) }));
  const output = line.stages.findIndex((stage) => stage.id === line.outputStageId);
  return { ...line, id: newId(), name: `${line.name} の複製`.slice(0, 40), stages, outputStageId: stages[output]?.id ?? null };
}

/** index の要素を delta だけ動かした配列（はみ出すときは、そのまま） */
export function moved<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const next = [...list];
  const to = index + delta;
  if (to >= 0 && to < next.length) [next[index], next[to]] = [next[to], next[index]];
  return next;
}

export const stationBase = (line: Line, station: LineStation) => station.baseSeconds ?? line.baseSeconds;

/** 実際の停止の判定の秒数（「停止とみなす秒数」と「基準の間隔の 2.5 倍」の長い方） */
export const stopLimit = (line: Line, station: LineStation) => Math.max(line.stopSeconds, stationBase(line, station) * STOP_BASE_FACTOR);

export const stationsOf = (line: Line) => line.stages.flatMap((stage) => stage.stations);

/** 工程と号機の名前。号機が 1 つで工程と同じ名前なら、1 回だけ */
export const placeName = (stage: LineStage, station: LineStation) => (stage.name === station.name ? station.name : `${stage.name} ${station.name}`);

/** 秒数の表示（長いときは分・時間） */
export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  if (s >= 3600) return `${Math.floor(s / 3600)}時間${Math.floor((s % 3600) / 60)}分`;
  return s >= 60 ? `${Math.floor(s / 60)}分${s % 60}秒` : `${s}秒`;
}

/** 個数か間隔のセンサーが指定されている号機（削除されたセンサーの指定も含む） */
export const isMeasured = (station: LineStation) => station.countSensorId !== null || station.cycleSensorId !== null;

/** 出口の工程。指定がない・計測していないときは、計測している最後の工程（どれも計測していなければ null） */
export function outputStage(line: Line): LineStage | null {
  const measured = line.stages.filter((stage) => stage.stations.some(isMeasured));
  return measured.find((stage) => stage.id === line.outputStageId) ?? measured.at(-1) ?? null;
}

/** 号機が指しているセンサー（項目の分も含む） */
export const sensorIdsOf = (line: Line): string[] => [...new Set(stationsOf(line).flatMap((s) => [s.countSensorId, s.cycleSensorId, ...s.items.map((item) => item.sensorId)].filter((id): id is string => id !== null)))];

export const hasItems = (line: Line) => stationsOf(line).some((station) => station.items.length > 0);

/**
 * 今の「ラインモニター」部品の設定を、ラインの定義にする（流れる順の地点が、そのまま工程になる）。
 * 削除されたセンサーは外す。間隔のセンサーが 1 つも残らなければ null。
 */
export function lineFromMonitor(widget: Widget, sensorName: (id: string) => string | undefined, name = "生産ライン1"): Line | null {
  const { config } = widget;
  const known = (id: string | undefined) => (id !== undefined && sensorName(id) !== undefined ? id : null);
  const points = (config.sensorIds ?? [])
    .slice(0, 2)
    .map((cycle, i) => ({ cycle, count: known(config.countSensorIds?.[i]) }))
    .filter((point) => known(point.cycle) !== null);
  if (points.length === 0) return null;
  const line = newLine((config.title?.trim() || name).slice(0, 40));
  line.stages = points.map(({ cycle, count }, i) => {
    const stage = newStage((config.seriesNames?.[cycle]?.trim() || sensorName(cycle) || `工程${i + 1}`).slice(0, 40));
    stage.stations[0] = { ...stage.stations[0], cycleSensorId: cycle, countSensorId: count };
    return stage;
  });
  return {
    ...line,
    baseSeconds: config.lineBaseSeconds ?? line.baseSeconds,
    stopSeconds: Math.max(5, Math.round(config.lineStopSeconds ?? DEFAULT_STOP_SECONDS)),
    offlineSeconds: Math.round(config.lineOfflineSeconds ?? DEFAULT_OFFLINE_SECONDS),
    shiftTarget: config.lineTargetCount ?? null,
  };
}

/** 置いてある「ラインモニター」を、ラインの定義にする。同じセンサーの組は 1 本にする（ラインの上限まで） */
export function linesFromMonitors(widgets: readonly Widget[], sensorName: (id: string) => string | undefined): Line[] {
  const found = new Map<string, Line>();
  for (const widget of widgets) {
    if (widget.type !== "LineMonitor" || found.size >= MAX_LINES) continue;
    const line = lineFromMonitor(widget, sensorName, `生産ライン${found.size + 1}`);
    if (!line) continue;
    const key = stationsOf(line).map((s) => `${s.cycleSensorId}/${s.countSensorId}`).join(",");
    if (!found.has(key)) found.set(key, line);
  }
  return [...found.values()];
}

/** 保存する前の確認。問題があれば、直す場所が分かる文を返す */
export function lineProblem(lines: readonly Line[]): string | null {
  for (const line of lines) {
    const label = line.name.trim() || "（名前なしのライン）";
    if (!line.name.trim()) return "ラインの名前を入れてください";
    if (!(line.baseSeconds > 0)) return `${label}: 基準の間隔を入れてください`;
    if (line.stages.some((stage) => !stage.name.trim())) return `${label}: 工程の名前を入れてください`;
    if (stationsOf(line).some((station) => !station.name.trim())) return `${label}: 号機の名前を入れてください`;
    if (stationsOf(line).some((station) => station.items.some((item) => !item.name.trim()))) return `${label}: 項目の名前を入れてください`;
  }
  return null;
}
