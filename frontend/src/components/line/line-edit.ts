/**
 * ラインの下書きを、札の操作に合わせて作り直す（画面を持たない）。
 * 工程は 1 つ以上、号機は工程ごとに 1 つ以上（上限は lib/line-definition.ts）。
 *
 * 【誰が使うか】StageLane.tsx。
 */
import { ITEM_NAMES, MAX_ITEMS, newItem } from "../../lib/line-definition";
import { guessSensorKind } from "../../lib/sensor-kind";
import type { Line, LineItem, LineStage, LineStation, Sensor } from "../../types";

/** id の要素を、ほかの要素の中の index 番目へ移す */
export function movedTo<Item extends { id: string }>(list: readonly Item[], id: string, index: number): Item[] {
  const item = list.find((other) => other.id === id);
  if (!item) return [...list];
  const rest = list.filter((other) => other.id !== id);
  return [...rest.slice(0, index), item, ...rest.slice(index)];
}

export const replaceStage = (line: Line, stage: LineStage): Line => ({ ...line, stages: line.stages.map((s) => (s.id === stage.id ? stage : s)) });

export const removeStage = (line: Line, stageId: string): Line => ({
  ...line,
  stages: line.stages.filter((s) => s.id !== stageId),
  outputStageId: line.outputStageId === stageId ? null : line.outputStageId,
});

export const stageOfStation = (line: Line, stationId: string) => line.stages.find((stage) => stage.stations.some((s) => s.id === stationId));

/** 号機を、toStageId の工程の index 番目へ移す（別の工程からでもよい） */
export function moveStation(line: Line, stationId: string, toStageId: string, index: number): Line {
  const station = stageOfStation(line, stationId)?.stations.find((s) => s.id === stationId);
  if (!station) return line;
  const stages = line.stages.map((stage) => {
    const rest = stage.stations.filter((s) => s.id !== stationId);
    if (stage.id !== toStageId) return { ...stage, stations: rest };
    return { ...stage, stations: [...rest.slice(0, index), station, ...rest.slice(index)] };
  });
  return { ...line, stages };
}

export const addItem = (station: LineStation, item: LineItem): LineStation => ({ ...station, items: [...station.items, item] });

/** 名前を変えていなければ、種類に合わせて付け直す */
export const withKind = (item: LineItem, kind: LineItem["kind"]): LineItem => ({ ...item, kind, name: item.name === ITEM_NAMES[item.kind] ? ITEM_NAMES[kind] : item.name });

/**
 * 号機へ置いたセンサーを、合う所に入れる。生産数は「個数」、単位が秒なら「間隔」、ほかは項目。
 * 入れられないときは、理由の文字を返す。
 */
export function assignSensor(station: LineStation, sensor: Sensor): LineStation | string {
  if (guessSensorKind(sensor) === "count") return { ...station, countSensorId: sensor.id };
  if (sensor.unit === "秒" || sensor.unit === "s") return { ...station, cycleSensorId: sensor.id };
  if (station.items.some((item) => item.sensorId === sensor.id)) return "もう入っています";
  if (station.items.length >= MAX_ITEMS) return `項目は ${MAX_ITEMS} 個までです`;
  const kind: LineItem["kind"] = guessSensorKind(sensor) === "state" ? "run" : "value";
  const name = kind === "value" ? sensor.name.slice(0, 40) : ITEM_NAMES[kind];
  return addItem(station, { ...newItem(), kind, name, sensorId: sensor.id });
}
