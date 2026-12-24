/**
 * ウィジェットの種類の一覧（名前・説明・置いたときの大きさ）。
 * ウィジェット棚、設定パネルの見出し、ダッシュボードの型が同じ情報を使う。
 *
 * 【誰が使うか】WidgetShelf、WidgetSettings、widget-sensors、useWidgetActions。
 */
import type { WidgetConfig, WidgetType } from "../types";
import type { SensorKind } from "./sensor-kind";

export interface WidgetKind {
  type: WidgetType;
  label: string;
  description: string;
  /** 置いたときの大きさ（12 列グリッドの列数・行数） */
  width: number;
  height: number;
  /** 編集で小さくできる下限（無指定は 1 列・2 行） */
  minWidth?: number;
  minHeight?: number;
  /** 向いているセンサーの種類（案内にだけ使う。ほかの種類も置ける） */
  suitedSensor: SensorKind | null;
  /** 新しく置くときの設定の初期値 */
  defaultConfig: WidgetConfig;
}

/** 棚に並べる順。MultiSensorComparison はグラフで足りるようになったため棚には出さない */
export const WIDGET_KINDS: readonly WidgetKind[] = [
  {
    type: "SensorGraph",
    label: "グラフ",
    description: "時間の流れで見る。複数センサーを重ねられます",
    width: 6,
    height: 7,
    suitedSensor: "measure",
    defaultConfig: { graphType: "line" },
  },
  {
    type: "StatValue",
    label: "数値",
    description: "いまの値を大きく表示",
    width: 3,
    height: 4,
    suitedSensor: "measure",
    defaultConfig: { timeRangeHours: 1, decimals: 1 },
  },
  {
    type: "TapeGauge",
    label: "計器",
    description: "今の値を四角の数字で出し、目盛りの帯で、しきい値までの余裕と 1 時間の変化を見る",
    width: 3,
    height: 3,
    suitedSensor: "measure",
    defaultConfig: { decimals: 1 },
  },
  {
    type: "FloorPlan",
    label: "配置図",
    description: "部屋の枠の上に機器の札を置いて、全部の状態を 1 枚で見る（管制塔のように）",
    width: 8,
    height: 9,
    suitedSensor: null,
    defaultConfig: {},
  },
  {
    type: "DeviceTree",
    label: "機器の系統",
    description: "サーバーとつながる機器の受信の様子（最後の受信・注意・受信なし）を系統図で見る",
    width: 12,
    height: 6,
    suitedSensor: null,
    defaultConfig: {},
  },
  {
    type: "Gauge",
    label: "ゲージ",
    description: "範囲の中で、いまの値を針で見る。しきい値の色つき",
    width: 4,
    height: 6,
    suitedSensor: "measure",
    defaultConfig: { decimals: 1 },
  },
  {
    type: "AlarmAlert",
    label: "アラーム一覧",
    description: "発生中のアラームを一覧",
    width: 4,
    height: 7,
    suitedSensor: null,
    defaultConfig: {},
  },
  {
    type: "ProductionStatus",
    label: "稼働ステータス",
    description: "動いているか止まっているかを色で表示",
    width: 4,
    height: 4,
    suitedSensor: "state",
    defaultConfig: { onThreshold: 0 },
  },
  {
    type: "ProductionPlan",
    label: "生産管理",
    description: "目標に対する進み具合と遅れ・見込みを表示",
    width: 6,
    height: 9,
    suitedSensor: "count",
    // 目標は未設定で置く（仮の数字が、実際の目標に見えないように）。設定するまでは、設定を促す表示になる
    defaultConfig: {},
  },
  {
    type: "StateTimeline",
    label: "状態の帯",
    description: "センサーごとに、稼働・警報・停止・受信なしの時間を色の帯で並べる。稼働率つき",
    width: 12,
    height: 6,
    suitedSensor: null,
    defaultConfig: {},
  },
  {
    type: "LineMonitor",
    label: "ラインモニター",
    description: "2 地点の生産数・ライン速度・全体図・推移を 1 枚で見る。置いたあと、設定で間隔と通過数のセンサーを選ぶ",
    width: 12,
    height: 16,
    suitedSensor: null,
    defaultConfig: {},
  },
  {
    type: "LineMonitorDetail",
    label: "ラインモニター（詳細）",
    description: "2 地点の間隔グラフ、遅れの記録、通過数の差、間隔の分布を見る。置いたあと、設定でセンサーを選ぶ",
    width: 12,
    height: 16,
    suitedSensor: null,
    defaultConfig: {},
  },
  {
    type: "LineKpi",
    label: "ライン: 数値と状態",
    description: "ラインの状態、生産数と目標、ライン速度、今の間隔、停止・遅れを大きく出す",
    width: 12,
    height: 4,
    minWidth: 3,
    minHeight: 3,
    suitedSensor: null,
    defaultConfig: {},
  },
  {
    type: "LineFlow",
    label: "ライン全体図",
    description: "工程と並列の号機を並べて、号機ごとの状態・間隔・生産数を見る",
    width: 12,
    height: 5,
    minWidth: 4,
    minHeight: 3,
    suitedSensor: null,
    defaultConfig: {},
  },
  {
    type: "LineChart",
    label: "間隔と生産数の推移",
    description: "出口や号機の間隔と生産数の推移。ほかの号機を重ねて比べる",
    width: 8,
    height: 10,
    minWidth: 4,
    minHeight: 5,
    suitedSensor: null,
    defaultConfig: {},
  },
  {
    type: "LineHistory",
    label: "停止・遅れ・異常の履歴",
    description: "この直の停止・遅れ・通信なし・異常・範囲外の記録。地点で絞れる",
    width: 4,
    height: 10,
    minWidth: 3,
    minHeight: 4,
    suitedSensor: null,
    defaultConfig: {},
  },
  {
    type: "LineMeasure",
    label: "測定値と信号",
    description: "号機の温度・電流などの今の値と直近30分の線、運転信号、異常コードを出す",
    width: 4,
    height: 6,
    minWidth: 3,
    minHeight: 3,
    suitedSensor: null,
    defaultConfig: {},
  },
  {
    type: "LineList",
    label: "ライン一覧",
    description: "1ライン1行で状態と生産数を並べる。行を押すと、ほかのラインの部品がそのラインになる",
    width: 12,
    height: 8,
    minWidth: 3,
    minHeight: 4,
    suitedSensor: null,
    defaultConfig: {},
  },
  {
    type: "TargetStrip",
    label: "達成ストリップ",
    description: "一定の間隔ごとに、目標を満たしたかを緑・赤の帯で見る。受信の確認や、生産の目標に",
    width: 8,
    height: 6,
    suitedSensor: null,
    // 初期値は受信の確認（ハートビート: 60 秒に 1 回、前回の受信から 90 秒以内なら緑）。生産の目標にするときは、判定を「件数」にして、1 時間あたりの目標を決める
    defaultConfig: { stripJudge: "interval", stripMaxGapSeconds: 90, stripBucketMinutes: 1 },
  },
];

/** 旧「複数センサー比較」は棚に無いが、既存のウィジェットとして表示・編集できる */
const LEGACY_LABEL: Partial<Record<WidgetType, string>> = { MultiSensorComparison: "複数センサー比較" };

export function widgetKind(type: WidgetType): WidgetKind | undefined {
  return WIDGET_KINDS.find((k) => k.type === type);
}

/** ライン定義を見る部品（センサーを直接は持たない） */
export const isLinePart = (type: WidgetType) => type === "LineKpi" || type === "LineFlow" || type === "LineChart" || type === "LineHistory" || type === "LineMeasure" || type === "LineList";

export function widgetLabel(type: WidgetType): string {
  return widgetKind(type)?.label ?? LEGACY_LABEL[type] ?? type;
}

/**
 * センサーの種類ごとの、置き方の選択肢（先頭が、「＋」やドラッグで置いたときの既定）。
 * 計測値はグラフ・数値・ゲージ、生産数は生産管理・グラフ・数値、稼働は稼働ステータス・グラフ。
 */
export function widgetChoicesFor(kind: SensorKind): WidgetType[] {
  if (kind === "count") return ["ProductionPlan", "SensorGraph", "StatValue"];
  if (kind === "state") return ["ProductionStatus", "SensorGraph"];
  return ["SensorGraph", "TapeGauge", "StatValue", "Gauge"];
}

/** センサーを置いたときに作るウィジェットの種類（計測値→グラフ、生産数→生産管理、稼働→稼働ステータス） */
export function defaultWidgetFor(kind: SensorKind): WidgetType {
  return kind === "count" ? "ProductionPlan" : kind === "state" ? "ProductionStatus" : "SensorGraph";
}
