/**
 * スマホで見せる部品の呼び名と説明（承認したモックの言い方）と、足すときの仲間分け、見本の部品の作り方。
 *
 * 【誰が使うか】足す画面（AddPages）と、部品の画面。
 */
import { widgetKind } from "../../lib/widget-catalog";
import { assignSensor } from "../../lib/widget-sensors";
import type { Line, Sensor, Widget, WidgetConfig, WidgetType } from "../../types";
import type { KindGroup } from "./pages";

export const PHONE_KIND: Record<WidgetType, { label: string; note: string }> = {
  SensorGraph: { label: "グラフ", note: "時間でどう変わったか" },
  MultiSensorComparison: { label: "グラフ", note: "いくつかのセンサーを比べる" },
  StatValue: { label: "大きな数字", note: "今の値を大きく" },
  TapeGauge: { label: "目盛り（計器）", note: "線のどこにいるか" },
  Gauge: { label: "メーター（ゲージ）", note: "針で今の値" },
  StateTimeline: { label: "動き・停止の帯（状態の帯）", note: "いつ止まったかを色で" },
  ProductionStatus: { label: "いま動いているか（稼働ステータス）", note: "動いているかと本日の数" },
  ProductionPlan: { label: "目標とのくらべ（生産管理）", note: "目標に何個足りないか" },
  TargetStrip: { label: "時間ごとの達成（達成ストリップ）", note: "できた時間は緑、だめは赤" },
  LineKpi: { label: "今の数字と調子（数値と状態）", note: "生産数と速さの判定" },
  LineFlow: { label: "工程の流れ（ライン全体図）", note: "どの工程が遅いか" },
  LineMonitor: { label: "間隔と通過数（ラインモニター）", note: "2 地点の間隔と数" },
  LineMonitorDetail: { label: "ラインモニター（詳細）", note: "2 地点の間隔と数の詳細" },
  LineChart: { label: "間隔と生産数のグラフ", note: "速さの変化" },
  LineHistory: { label: "止まった記録（停止の履歴）", note: "いつ何分止まったか" },
  LineMeasure: { label: "温度や信号（測定値と信号）", note: "工程の測定値と運転信号" },
  LineList: { label: "全ラインの一覧（ライン一覧）", note: "全部のラインを 1 行ずつ" },
  AlarmAlert: { label: "アラームの一覧", note: "出ている警報と確認ボタン" },
  FloorPlan: { label: "配置図", note: "部屋の図の上に機器" },
  DeviceTree: { label: "機器のつながり（機器の系統）", note: "どの機器が届いているか" },
};

export const GROUP_TYPES: Record<KindGroup, readonly WidgetType[]> = {
  value: ["StatValue", "SensorGraph", "Gauge", "TapeGauge", "StateTimeline"],
  production: ["ProductionStatus", "ProductionPlan", "TargetStrip"],
  line: ["LineKpi", "LineFlow", "LineMonitor", "LineChart", "LineHistory", "LineMeasure", "LineList"],
  other: ["AlarmAlert", "FloorPlan", "DeviceTree"],
};

/** 置いた部品が、見せ方を替えられる仲間（替えられなければ null） */
export function swappableGroup(type: WidgetType): KindGroup | null {
  if (type === "MultiSensorComparison") return "value";
  if (GROUP_TYPES.value.includes(type)) return "value";
  return GROUP_TYPES.production.includes(type) ? "production" : null;
}

/** ラインモニターは、ラインの定義の号機から、間隔と通過数のセンサー（2 つまで）を入れる */
function lineMonitorConfig(line: Line | undefined): { sensorId: string | null; config: WidgetConfig } {
  const stations = line?.stages.flatMap((stage) => stage.stations).filter((station) => station.cycleSensorId) ?? [];
  const points = stations.slice(0, 2);
  const sensorIds = points.map((station) => station.cycleSensorId as string);
  const countSensorIds = points.map((station) => station.countSensorId).filter((id): id is string => id !== null);
  return { sensorId: sensorIds[0] ?? null, config: { sensorIds, countSensorIds, title: line?.name } };
}

/** 選んだ種類・センサー・ラインから、置く部品の中身を作る */
export function newContent(type: WidgetType, sensor: Sensor | undefined, line: Line | undefined): { sensorId: string | null; config: WidgetConfig } {
  const config = { ...widgetKind(type)?.defaultConfig };
  if (type === "LineMonitor") return lineMonitorConfig(line);
  if (GROUP_TYPES.line.includes(type)) return { sensorId: null, config: type === "LineList" ? config : { ...config, lineId: line?.id } };
  if (!sensor) return { sensorId: null, config };
  const blank: Widget = { id: "", dashboardId: "", sensorId: null, type, gridColumn: 1, gridRow: 1, gridWidth: 1, gridHeight: 1, config, createdAt: "", updatedAt: "" };
  const result = assignSensor(blank, sensor, "replace");
  return result.ok ? { sensorId: result.sensorId, config: result.config } : { sensorId: sensor.id, config };
}
