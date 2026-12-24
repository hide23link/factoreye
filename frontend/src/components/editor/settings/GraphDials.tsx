/**
 * グラフの部品の数字の札: 期間・まとめ方・更新間隔・線の見た目・凡例・縦軸・複数センサーの重ね方。
 *
 * 【誰が使うか】下の棚（グラフの部品を選んだとき）。
 */
import { useSensors } from "../../../hooks/queries";
import {
  DEFAULT_LINE_SHAPE,
  MAX_LINE_WIDTH,
  REFRESH_SECONDS_OPTIONS,
  graphAxisSides,
  graphDataOptions,
  graphSensorIds,
  graphStyle,
  type Aggregation,
  type AxisMode,
  type LegendPosition,
  type LineShape,
  type StackMode,
} from "../../../lib/graph-config";
import type { WidgetConfig } from "../../../types";
import { ChoiceDial, Dial } from "../../grab/Dial";
import { TextTag } from "../tray/TextTag";
import { saver, type SettingProps } from "./shared";

const RANGE_OPTIONS = [
  { value: 0, label: "全体" },
  { value: 1, label: "1時間" },
  { value: 6, label: "6時間" },
  { value: 24, label: "24時間" },
];
const LINE_SHAPE_OPTIONS: { value: LineShape; label: string }[] = [
  { value: "smooth", label: "なめらか" },
  { value: "linear", label: "直線" },
  { value: "step", label: "階段" },
];
const LEGEND_OPTIONS: { value: LegendPosition; label: string }[] = [
  { value: "bottom", label: "下" },
  { value: "right", label: "右" },
  { value: "off", label: "なし" },
];
const AGGREGATION_OPTIONS: { value: Aggregation; label: string }[] = [
  { value: "avg", label: "平均" },
  { value: "max", label: "最大" },
  { value: "min", label: "最小" },
  { value: "sum", label: "合計" },
];
const SUM_MINUTES_OPTIONS = [
  { value: 1, label: "1分" },
  { value: 5, label: "5分" },
  { value: 10, label: "10分" },
  { value: 60, label: "1時間" },
];
const REFRESH_LABEL: Record<(typeof REFRESH_SECONDS_OPTIONS)[number], string> = { 10: "10秒", 30: "30秒", 60: "1分", 300: "5分" };
const REFRESH_OPTIONS: { value: number; label: string }[] = REFRESH_SECONDS_OPTIONS.map((seconds) => ({ value: seconds, label: REFRESH_LABEL[seconds] }));
const AXIS_MODE_OPTIONS: { value: AxisMode; label: string }[] = [
  { value: "shared", label: "実際の値" },
  { value: "normalized", label: "0〜100%" },
];
const STACK_OPTIONS: { value: StackMode; label: string }[] = [
  { value: "none", label: "しない" },
  { value: "normal", label: "積み上げ" },
  { value: "percent", label: "100%" },
];

type AxisKey = "yAxisMin" | "yAxisMax" | "yAxisRightMin" | "yAxisRightMax";

/** 縦軸の最小・最大の札。空（Delete・空欄）にすると、自動に戻る */
function AxisRange({ widget, actions, twoAxes }: SettingProps & { twoAxes: boolean }) {
  const save = saver({ widget, actions });
  const dial = (key: AxisKey, label: string) => (
    <Dial
      label={label}
      value={widget.config[key] ?? null}
      onChange={(value) => save({ [key]: value ?? undefined })}
      allowEmpty
      startValue={0}
      inStrip
    />
  );
  const keys: AxisKey[] = ["yAxisMin", "yAxisMax", "yAxisRightMin", "yAxisRightMax"];
  return (
    <>
      {dial("yAxisMin", twoAxes ? "左の縦軸の最小" : "縦軸の最小")}
      {dial("yAxisMax", twoAxes ? "左の縦軸の最大" : "縦軸の最大")}
      {twoAxes && dial("yAxisRightMin", "右の縦軸の最小")}
      {twoAxes && dial("yAxisRightMax", "右の縦軸の最大")}
      {keys.some((key) => widget.config[key] !== undefined) && (
        <button
          type="button"
          onClick={() => save(Object.fromEntries(keys.map((key) => [key, undefined])) as Partial<WidgetConfig>)}
          className="min-h-[2.625rem] shrink-0 rounded-xl border border-gray-300 bg-white px-3 text-sm font-semibold"
        >
          縦軸を自動に戻す
        </button>
      )}
    </>
  );
}

function LineLook({ widget, actions }: SettingProps) {
  const config = widget.config;
  const style = graphStyle(config);
  const shape = config.graphType ?? "line";
  const save = saver({ widget, actions });
  return (
    <>
      {shape !== "bar" && (
        <ChoiceDial label="線の形" value={config.lineShape ?? DEFAULT_LINE_SHAPE} options={LINE_SHAPE_OPTIONS} onChange={(lineShape) => save({ lineShape })} inStrip />
      )}
      <Dial
        label="線の太さ"
        value={style.lineWidth}
        min={0.5}
        max={MAX_LINE_WIDTH}
        step={0.5}
        unit="px"
        onChange={(value) => save({ lineWidth: value ?? undefined })}
        inStrip
      />
      {shape === "area" && (
        <Dial
          label="塗りの濃さ"
          value={Math.round(style.fillOpacity * 100)}
          min={0}
          max={100}
          step={10}
          unit="%"
          onChange={(value) => save({ fillOpacity: value === null ? undefined : value / 100 })}
          inStrip
        />
      )}
    </>
  );
}

export function GraphDials({ widget, actions }: SettingProps) {
  const { data: sensors } = useSensors();
  const config = widget.config;
  const ids = graphSensorIds(widget);
  const options = graphDataOptions(config, ids.length);
  const unitOf = (id: string) => sensors?.find((s) => s.id === id)?.unit;
  const axis = graphAxisSides(config, ids, unitOf);
  // 0〜100% と 100% 積み上げは、軸の範囲が決まっている
  const axisIsFixed = options.axisMode === "normalized" || options.stack === "percent";
  const twoAxes = axis.dual && options.axisMode === "shared" && options.stack === "none";
  const save = saver({ widget, actions });
  const saveUnit = (side: "left" | "right") => (text: string) => save({ axisUnits: { ...config.axisUnits, [side]: text.trim() || undefined } });

  return (
    <>
      <ChoiceDial label="期間" value={config.rangeHours ?? 0} options={RANGE_OPTIONS} onChange={(hours) => save({ rangeHours: hours === 0 ? undefined : hours })} inStrip />
      <ChoiceDial label="まとめ方" value={options.aggregation} options={AGGREGATION_OPTIONS} onChange={(aggregation) => save({ aggregation })} inStrip />
      {options.aggregation === "sum" && (
        <ChoiceDial label="合計する区間" value={options.sumMinutes} options={SUM_MINUTES_OPTIONS} onChange={(sumMinutes) => save({ sumMinutes })} inStrip />
      )}
      <ChoiceDial label="更新間隔" value={options.refreshMs / 1000} options={REFRESH_OPTIONS} onChange={(refreshSeconds) => save({ refreshSeconds })} inStrip />
      <LineLook widget={widget} actions={actions} />
      {ids.length > 1 && (
        <>
          <ChoiceDial label="凡例の場所" value={graphStyle(config).legendPosition} options={LEGEND_OPTIONS} onChange={(legendPosition) => save({ legendPosition })} inStrip />
          <ChoiceDial label="縦軸のモード" value={options.axisMode} options={AXIS_MODE_OPTIONS} onChange={(axisMode) => save({ axisMode })} inStrip />
          {options.stackable && <ChoiceDial label="積み上げ" value={options.stack} options={STACK_OPTIONS} onChange={(stack) => save({ stack })} inStrip />}
        </>
      )}
      {!axisIsFixed && <AxisRange widget={widget} actions={actions} twoAxes={twoAxes} />}
      {ids.length > 1 && options.axisMode === "shared" && (
        <>
          <TextTag label="左の軸の単位" value={config.axisUnits?.left ?? ""} placeholder={axis.leftUnit || "自動"} onDone={saveUnit("left")} />
          <TextTag label="右の軸の単位" value={config.axisUnits?.right ?? ""} placeholder={axis.rightUnit || "自動"} onDone={saveUnit("right")} />
        </>
      )}
    </>
  );
}
