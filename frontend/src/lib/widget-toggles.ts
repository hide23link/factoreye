/**
 * 部品に「付ける札」（点・目盛りの線・時間別の実績など）の一覧。札を置くと付き、外へ出すと外れる。
 *
 * 【誰が使うか】下の棚（付ける札）と、選んだ部品に付いている札。
 * 【引数】widgetToggles(widget) = この部品で使える札。isOn は今の状態、on / off は保存する設定の差分。
 */
import type { Widget, WidgetConfig } from "../types";
import { graphDataOptions, graphSensorIds, graphStyle, thresholdMode, type ThresholdMode } from "./graph-config";
import { stripSettingsFromConfig } from "./target-strip";

export interface WidgetToggle {
  id: string;
  label: string;
  isOn: boolean;
  on: Partial<WidgetConfig>;
  off: Partial<WidgetConfig>;
}

/** 初期値が「入」か「切」かは部品ごとに違うので、今の値（isOn）を呼ぶ側が渡す */
const flag = (id: string, label: string, key: keyof WidgetConfig, isOn: boolean): WidgetToggle => ({
  id,
  label,
  isOn,
  on: { [key]: true },
  off: { [key]: false },
});

/** しきい値は「線」と「帯」の 2 枚の札で、thresholdMode の 4 通りを作る */
function thresholdToggles(widget: Widget): WidgetToggle[] {
  const mode = thresholdMode(widget.config);
  const line = mode === "line" || mode === "both";
  const area = mode === "area" || mode === "both";
  const save = (nextLine: boolean, nextArea: boolean): Partial<WidgetConfig> => {
    const next: ThresholdMode = nextLine ? (nextArea ? "both" : "line") : nextArea ? "area" : "off";
    // 古い設定の showThresholds は thresholdMode に置き換わるので消す
    return { thresholdMode: next, showThresholds: undefined };
  };
  return [
    { id: "thresholdLine", label: "しきい値の線", isOn: line, on: save(true, area), off: save(false, area) },
    { id: "thresholdArea", label: "しきい値の帯", isOn: area, on: save(line, true), off: save(line, false) },
  ];
}

function graphToggles(widget: Widget): WidgetToggle[] {
  const config = widget.config;
  const style = graphStyle(config);
  const count = graphSensorIds(widget).length;
  return [
    ...(count === 1 ? thresholdToggles(widget) : []),
    ...(count > 1 ? [flag("legendTable", "凡例の表", "showLegendTable", config.showLegendTable !== false)] : []),
    flag("points", "点", "showPoints", style.showPoints),
    flag("grid", "目盛りの線", "showGrid", style.showGrid),
    // 「札」と呼ぶと、付いている札そのものと紛れて気づかずに外されるので、何が起きるかを名前にする
    flag("tooltip", "マウスで値を表示", "showTooltip", style.showTooltip),
    { id: "reverse", label: "上下を逆に", isOn: config.yReverse === true, on: { yReverse: true }, off: { yReverse: undefined } },
    { id: "ownTime", label: "時間を同期しない", isOn: config.independentTime === true, on: { independentTime: true }, off: { independentTime: undefined } },
  ];
}

function stripToggles(widget: Widget): WidgetToggle[] {
  const settings = stripSettingsFromConfig(widget.config);
  const workOnly = flag("workOnly", "勤務時間だけ", "stripWorkOnly", settings.workOnly);
  // 前後の分との融通は、件数を 1 分ごとに見るときだけ意味がある
  const canEase = settings.judge === "count" && settings.bucketMinutes === 1;
  return canEase ? [workOnly, flag("tolerant", "前後の分と融通する", "stripTolerant", settings.tolerant)] : [workOnly];
}

export function widgetToggles(widget: Widget): WidgetToggle[] {
  switch (widget.type) {
    case "SensorGraph":
    case "MultiSensorComparison":
      return graphToggles(widget);
    case "ProductionPlan":
      return [
        flag("hourly", "時間別の実績", "showHourly", widget.config.showHourly ?? true),
        flag("forecast", "終業時の見込み", "showForecast", widget.config.showForecast ?? true),
        flag("uptime", "稼働率と停止時間", "showUptime", widget.config.showUptime ?? true),
      ];
    case "TargetStrip":
      return stripToggles(widget);
    default:
      return [];
  }
}

/** 積み上げを選べるか（面・棒で、単位が同じセンサーが 2 つ以上） */
export const canStack = (widget: Widget) => graphDataOptions(widget.config, graphSensorIds(widget).length).stackable;
