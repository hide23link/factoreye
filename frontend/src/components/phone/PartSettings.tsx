/**
 * 部品の「名前や細かい設定」。変えるとすぐ保存する（通知の「元に戻す」は、画面の操作から）。
 * 部品の種類ごとの項目は、PC の下の棚（editor/settings）と同じ設定のキーを使う。
 *
 * 【誰が使うか】PageView。
 */
import { useSensors } from "../../hooks/queries";
import {
  GRAPH_COLORS,
  graphAxisSides,
  graphColor,
  graphDataOptions,
  graphSensorIds,
  graphStyle,
  MAX_LINE_WIDTH,
  REFRESH_SECONDS_OPTIONS,
  thresholdMode,
} from "../../lib/graph-config";
import { GRAPH_KINDS, kindOf, kindPatch } from "../../lib/graph-settings";
import { DEFAULT_OFFLINE_SECONDS, MIN_OFFLINE_SECONDS } from "../../lib/line-monitor";
import { scheduleFromConfig } from "../../lib/production-plan";
import { STRIP_BUCKET_OPTIONS, stripSettingsFromConfig } from "../../lib/target-strip";
import { isLinePart } from "../../lib/widget-catalog";
import { isGraphType, moveSensorPatch, recolorPatch, removeSensorPatch, sensorSlots, toggleHiddenPatch, type Slot } from "../../lib/widget-sensor-slots";
import { widgetToggles } from "../../lib/widget-toggles";
import { useEditorStore } from "../../store/useEditorStore";
import { useLineSelectStore } from "../../store/useLineSelectStore";
import type { Widget, WidgetConfig } from "../../types";
import { back, go } from "./nav";
import { Button, Choices, Field, Head, INPUT, Say, Screen, Stack, Stepper, TextInput } from "./ui";
import { useBoard } from "./useBoard";

const COLOR_NAMES = ["青", "桃", "緑", "黄緑", "紫", "青緑", "茶", "灰"];
const ATTACH = [
  { value: true, label: "付ける" },
  { value: false, label: "付けない" },
];
const ON_OFF = [
  { value: true, label: "出す" },
  { value: false, label: "出さない" },
];

interface SettingsProps {
  widget: Widget;
  save: (change: Partial<WidgetConfig>) => void;
}

export function PartSettingsPage({ id }: { id: string }) {
  const { dashboard, actions } = useBoard();
  const widget = dashboard?.widgets.find((w) => w.id === id);
  if (!dashboard || !widget) {
    return (
      <Screen title="名前や細かい設定">
        <Say>この表示はありません。</Say>
      </Screen>
    );
  }
  const save = (change: Partial<WidgetConfig>) => void actions.patchConfig(widget, change);
  return (
    <Screen title="名前や細かい設定">
      <TextInput label="表示の名前" value={widget.config.title ?? ""} maxLength={40} placeholder="空ならセンサーの名前" onDone={(title) => save({ title: title || undefined })} />
      <SensorSettings widget={widget} />
      <TypeSettings widget={widget} save={save} />
      <ToggleSettings widget={widget} save={save} />
      <Stack className="mt-4">
        <Button tone="primary" onClick={back}>
          これでよい
        </Button>
      </Stack>
    </Screen>
  );
}

function TypeSettings(props: SettingsProps) {
  const { widget } = props;
  switch (widget.type) {
    case "SensorGraph":
    case "MultiSensorComparison":
      return <GraphSettings {...props} />;
    case "StatValue":
      return (
        <>
          <Decimals {...props} />
          <Stepper label="下の小さなグラフの時間" unit="時間" value={widget.config.timeRangeHours ?? 1} min={1} max={720} required onChange={(v) => props.save({ timeRangeHours: v ?? 1 })} />
        </>
      );
    case "Gauge":
    case "TapeGauge":
      return (
        <>
          {/* 両方があるときだけ、手で決めた範囲になる */}
          <Stepper label="目盛りの左端（下の端）" value={widget.config.gaugeMin ?? null} empty="自動" onChange={(v) => props.save({ gaugeMin: v ?? undefined })} />
          <Stepper label="目盛りの右端（上の端）" value={widget.config.gaugeMax ?? null} start={100} empty="自動" onChange={(v) => props.save({ gaugeMax: v ?? undefined })} />
          <Decimals {...props} />
        </>
      );
    case "ProductionStatus":
      return (
        <>
          <Stepper label="この値より大きいと稼働" value={widget.config.onThreshold ?? 0} required onChange={(v) => props.save({ onThreshold: v ?? 0 })} />
          <Stepper label="本日の目標" unit="個" value={widget.config.dailyTarget ?? null} min={0} step={10} empty="未設定" onChange={(v) => props.save({ dailyTarget: v ?? undefined })} />
        </>
      );
    case "ProductionPlan":
      return (
        <>
          <Stepper label="1 日の目標" unit="個" value={widget.config.dailyTarget ?? null} min={0} step={50} empty="未設定" onChange={(v) => props.save({ dailyTarget: v ?? undefined })} />
          <WorkHours {...props} />
        </>
      );
    case "TargetStrip":
      return <StripSettings {...props} />;
    case "StateTimeline":
      return <TimelineSettings {...props} />;
    case "LineMonitor":
    case "LineMonitorDetail":
      return <MonitorSettings {...props} />;
    case "FloorPlan":
      return <Say>部屋と機器の置き方は、「大きく見る」の「配置を編集」で変えます。</Say>;
    case "DeviceTree":
    case "AlarmAlert":
      return <Say>この表示には、名前のほかに決める項目はありません。</Say>;
    default:
      return isLinePart(widget.type) ? <LineRegistration widget={widget} /> : null;
  }
}

function LineRegistration({ widget }: { widget: Widget }) {
  const picked = useLineSelectStore((s) => s.picked[widget.dashboardId]);
  return (
    <Stack>
      <Say>工程・号機・センサー・目標は、ラインの登録で変えます。</Say>
      <Button onClick={() => go({ name: "lineEdit", lineId: widget.config.lineId ?? picked })}>ラインの登録を直す</Button>
    </Stack>
  );
}

function Decimals({ widget, save }: SettingsProps) {
  return <Stepper label="小数の桁" value={widget.config.decimals ?? null} start={1} empty="自動" min={0} max={6} onChange={(v) => save({ decimals: v ?? undefined })} />;
}

function WorkHours({ widget, save }: SettingsProps) {
  const schedule = scheduleFromConfig(widget.config);
  return (
    <>
      <Stepper
        label="仕事の開始"
        unit="時"
        value={schedule.startHour}
        min={0}
        max={23}
        required
        // 開始を終了以降にしたときは、終了を 1 時間後に直す
        onChange={(v) => save({ workStartHour: v ?? 8, workEndHour: Math.max(schedule.endHour, (v ?? 8) + 1) })}
      />
      <Stepper label="仕事の終了" unit="時" value={schedule.endHour} min={schedule.startHour + 1} max={24} required onChange={(v) => save({ workEndHour: v ?? 17 })} />
      <Choices
        label="昼休み（12:00〜）"
        options={[
          { value: 0, label: "なし" },
          { value: 45, label: "45分" },
          { value: 60, label: "60分" },
        ]}
        value={schedule.breakMinutes}
        onChange={(breakMinutes) => save({ breakMinutes })}
      />
    </>
  );
}

function StripSettings({ widget, save }: SettingsProps) {
  const settings = stripSettingsFromConfig(widget.config);
  return (
    <>
      <Choices label="1 マスの長さ" options={STRIP_BUCKET_OPTIONS.map((value) => ({ value: value as number, label: `${value}分` }))} value={settings.bucketMinutes} onChange={(v) => save({ stripBucketMinutes: v })} />
      <Choices
        label="良し悪しの決め方"
        options={[
          { value: "count" as const, label: "数で" },
          { value: "interval" as const, label: "届く間隔で" },
        ]}
        value={settings.judge}
        onChange={(stripJudge) => save({ stripJudge })}
      />
      {settings.judge === "interval" ? (
        <Stepper label="最大の間隔" unit="秒" value={settings.maxGapSeconds} min={10} max={3600} step={10} required onChange={(v) => v !== null && save({ stripMaxGapSeconds: v })} />
      ) : (
        <Stepper label="1 時間の目標" unit="個" value={settings.hourlyTarget} min={1} step={10} required onChange={(v) => v !== null && save({ stripHourlyTarget: v })} />
      )}
      {settings.workOnly && <WorkHours widget={widget} save={save} />}
    </>
  );
}

function TimelineSettings({ widget, save }: SettingsProps) {
  const { data: sensors } = useSensors();
  const stops = widget.config.stateStopValues ?? {};
  return graphSensorIds(widget).map((id) => (
    <Stepper
      key={id}
      label={`${sensors?.find((s) => s.id === id)?.name ?? id} の、停止とみなす値`}
      value={stops[id] ?? null}
      empty="判定しない"
      onChange={(value) => {
        const next = { ...stops };
        if (value === null) delete next[id];
        else next[id] = value;
        save({ stateStopValues: next });
      }}
    />
  ));
}

function MonitorSettings({ widget, save }: SettingsProps) {
  const config = widget.config;
  return (
    <>
      <Stepper label="基準の間隔" unit="秒" value={config.lineBaseSeconds ?? null} min={0} empty="未設定" onChange={(v) => save({ lineBaseSeconds: v ?? undefined })} />
      <Stepper label="停止とみなす時間" unit="秒" value={config.lineStopSeconds ?? 25} min={1} step={5} required onChange={(v) => save({ lineStopSeconds: v ?? undefined })} />
      {widget.type === "LineMonitor" && (
        <>
          <Stepper
            label="通信なしとみなす時間（0 は判定しない）"
            unit="秒"
            value={config.lineOfflineSeconds ?? DEFAULT_OFFLINE_SECONDS}
            min={0}
            step={5}
            required
            onChange={(v) => save({ lineOfflineSeconds: v === null ? undefined : v > 0 ? Math.max(MIN_OFFLINE_SECONDS, v) : 0 })}
          />
          <Stepper label="本日の目標" unit="個" value={config.lineTargetCount ?? null} min={1} step={50} onChange={(v) => save({ lineTargetCount: v ?? undefined })} />
        </>
      )}
    </>
  );
}

/** 手で決める縦の目盛り（自動に戻すと、両方を消す） */
function AxisRange({ widget, save, twoAxes }: SettingsProps & { twoAxes: boolean }) {
  const config = widget.config;
  const keys = ["yAxisMin", "yAxisMax", "yAxisRightMin", "yAxisRightMax"] as const;
  const manual = keys.some((key) => config[key] !== undefined);
  const sides = twoAxes ? ["左の", "右の"] : [""];
  return (
    <>
      <Choices
        label="縦の目盛り"
        options={[
          { value: false, label: "自動" },
          { value: true, label: "手で決める" },
        ]}
        value={manual}
        onChange={(next) => save(next ? { yAxisMin: 0, yAxisMax: 100 } : Object.fromEntries(keys.map((key) => [key, undefined])))}
      />
      {manual &&
        sides.map((side, i) => (
          <div key={side} className="grid grid-cols-1">
            <Stepper label={`${side}縦軸の下の端`} value={config[keys[i * 2]] ?? null} empty="自動" onChange={(v) => save({ [keys[i * 2]]: v ?? undefined })} />
            <Stepper label={`${side}縦軸の上の端`} value={config[keys[i * 2 + 1]] ?? null} start={100} empty="自動" onChange={(v) => save({ [keys[i * 2 + 1]]: v ?? undefined })} />
          </div>
        ))}
    </>
  );
}

function GraphSettings({ widget, save }: SettingsProps) {
  const { data: sensors } = useSensors();
  const config = widget.config;
  const ids = graphSensorIds(widget);
  const options = graphDataOptions(config, ids.length);
  const style = graphStyle(config);
  const axis = graphAxisSides(config, ids, (sensorId) => sensors?.find((s) => s.id === sensorId)?.unit);
  const kind = kindOf(config);
  const axisIsFixed = options.axisMode === "normalized" || options.stack === "percent";
  return (
    <>
      <Choices label="線の形" options={GRAPH_KINDS.filter((one) => !one.stacked || options.stackable || ids.length > 1).map(({ value, label }) => ({ value, label }))} value={kind} onChange={(next) => save(kindPatch(next))} />
      {!axisIsFixed && <AxisRange widget={widget} save={save} twoAxes={axis.dual && options.axisMode === "shared" && options.stack === "none"} />}
      {ids.length === 1 ? (
        <Choices
          label="注意・危険の線（しきい値）"
          options={[
            { value: "off" as const, label: "出さない" },
            { value: "line" as const, label: "線" },
            { value: "area" as const, label: "帯" },
            { value: "both" as const, label: "両方" },
          ]}
          value={thresholdMode(config)}
          onChange={(mode) => save({ thresholdMode: mode, showThresholds: undefined })}
        />
      ) : (
        <>
          <Choices
            label="凡例"
            options={[
              { value: "bottom" as const, label: "下" },
              { value: "right" as const, label: "右" },
              { value: "off" as const, label: "出さない" },
            ]}
            value={style.legendPosition}
            onChange={(legendPosition) => save({ legendPosition })}
          />
          <Choices
            label="縦軸のそろえ方"
            options={[
              { value: "shared" as const, label: "実際の値" },
              { value: "normalized" as const, label: "0〜100%" },
            ]}
            value={options.axisMode}
            onChange={(axisMode) => save({ axisMode })}
          />
        </>
      )}
      <Choices label="値の札（押した点の値）" options={ON_OFF} value={style.showTooltip} onChange={(showTooltip) => save({ showTooltip })} />
      <Choices
        label="期間をほかのグラフとそろえる"
        options={[
          { value: false, label: "そろえる" },
          { value: true, label: "そろえない" },
        ]}
        value={config.independentTime === true}
        onChange={(own) => save({ independentTime: own || undefined })}
      />
      <Choices
        label="このグラフの期間の初期値"
        options={[
          { value: 0, label: "全体に合わせる" },
          { value: 1, label: "1時間" },
          { value: 6, label: "6時間" },
          { value: 24, label: "24時間" },
        ]}
        value={config.rangeHours ?? 0}
        onChange={(hours) => save({ rangeHours: hours || undefined })}
      />
      <Choices
        label="まとめ方（集計）"
        options={[
          { value: "avg" as const, label: "平均" },
          { value: "max" as const, label: "最大" },
          { value: "min" as const, label: "最小" },
          { value: "sum" as const, label: "合計" },
        ]}
        value={options.aggregation}
        onChange={(aggregation) => save({ aggregation })}
      />
      {options.aggregation === "sum" && (
        <Choices
          label="合計する区間"
          options={[1, 5, 10, 60].map((value) => ({ value, label: value === 60 ? "1時間" : `${value}分` }))}
          value={options.sumMinutes}
          onChange={(sumMinutes) => save({ sumMinutes })}
        />
      )}
      <Choices
        label="更新間隔"
        options={REFRESH_SECONDS_OPTIONS.map((value) => ({ value: value as number, label: value < 60 ? `${value}秒` : `${value / 60}分` }))}
        value={options.refreshMs / 1000}
        onChange={(refreshSeconds) => save({ refreshSeconds })}
      />
      <Stepper label="線の太さ" unit="px" value={style.lineWidth} min={0.5} max={MAX_LINE_WIDTH} step={0.5} required onChange={(v) => save({ lineWidth: v ?? undefined })} />
    </>
  );
}

/** 付ける・外す（点・目盛りの線・時間別の実績など）。値の札・しきい値・期間の同期は、上の項目にあるので出さない */
function ToggleSettings({ widget, save }: SettingsProps) {
  const above = new Set(["tooltip", "thresholdLine", "thresholdArea", "ownTime"]);
  return widgetToggles(widget)
    .filter((toggle) => !above.has(toggle.id))
    .map((toggle) => <Choices key={toggle.id} label={toggle.label} options={ATTACH} value={toggle.isOn} onChange={(on) => save(on ? toggle.on : toggle.off)} />);
}

/** この部品に出ているセンサー: 足す・外す・順番。グラフは、隠す・軸の左右・色・凡例の名前も */
function SensorSettings({ widget }: { widget: Widget }) {
  const slots = sensorSlots(widget).filter((slot) => slot.name !== "single");
  return slots.map((slot) => <SlotSettings key={slot.name} widget={widget} slot={slot} />);
}

function SlotSettings({ widget, slot }: { widget: Widget; slot: Slot }) {
  const { actions, sensors } = useBoard();
  const rest = (sensors ?? []).filter((sensor) => !slot.sensorIds.includes(sensor.id));
  const add = async (sensorId: string) => {
    const sensor = sensors?.find((s) => s.id === sensorId);
    if (!sensor) return;
    if (slot.name === "sensors") return actions.assign(widget, sensor, "add");
    // ラインモニターは、選んだ差し込み口（間隔・通過数）に足す
    const key = slot.name === "cycle" ? "sensorIds" : "countSensorIds";
    await actions.patchFromLatest(widget, (latest) => {
      const next = [...(latest.config[key] ?? []), sensor.id].slice(-2);
      return { sensorId: slot.name === "cycle" ? next[0] : latest.sensorId, config: { ...latest.config, [key]: next } };
    });
  };
  return (
    <section aria-label={slot.title}>
      <Head>{slot.name === "sensors" ? "出しているセンサー" : `${slot.title}のセンサー`}</Head>
      {slot.sensorIds.map((sensorId, index) => (
        <SeriesRow key={sensorId} widget={widget} slot={slot} sensorId={sensorId} index={index} />
      ))}
      <Field label="重ねて比べるセンサーを足す">
        <select aria-label={`${slot.title}を足す`} value="" onChange={(event) => void add(event.target.value)} className={INPUT}>
          <option value="">足さない</option>
          {rest.map((sensor) => (
            <option key={sensor.id} value={sensor.id}>
              {sensor.name}
            </option>
          ))}
        </select>
      </Field>
    </section>
  );
}

function SeriesRow({ widget, slot, sensorId, index }: { widget: Widget; slot: Slot; sensorId: string; index: number }) {
  const { actions, sensors } = useBoard();
  const sensor = sensors?.find((s) => s.id === sensorId);
  const name = sensor?.name ?? sensorId;
  const graph = isGraphType(widget.type);
  const hidden = widget.config.hiddenSensorIds?.includes(sensorId) === true;
  const side = graphAxisSides(widget.config, graphSensorIds(widget), (id) => sensors?.find((s) => s.id === id)?.unit).sides[sensorId];
  // 保存を待つ間に並びが変わるので、番号は保存の直前に、センサーから引く
  const indexIn = (latest: Widget) => sensorSlots(latest).find((one) => one.name === slot.name)?.sensorIds.indexOf(sensorId) ?? -1;
  const move = (step: -1 | 1) => void actions.patchFromLatest(widget, (latest) => moveSensorPatch(latest, slot.name, indexIn(latest), indexIn(latest) + step));
  const remove = async () => {
    const removed = await actions.patchFromLatest(widget, (latest) => (indexIn(latest) < 0 ? null : removeSensorPatch(latest, slot.name, indexIn(latest))));
    if (!removed) return;
    useEditorStore.getState().showToast(`「${name}」を外しました`, { label: "元に戻す", run: () => void actions.undo() });
  };
  const hide = () =>
    void actions.patchFromLatest(widget, (latest) => {
      const patch = toggleHiddenPatch(latest, sensorId);
      if (!patch) useEditorStore.getState().showToast("全部の線は隠せません");
      return patch;
    });
  return (
    <div className="mb-2 rounded-[10px] border border-gray-300 bg-white p-2">
      <p className="mb-1.5 flex items-center gap-2 [overflow-wrap:anywhere]">
        {graph && <i aria-hidden="true" className="h-3 w-3 flex-none rounded-full" style={{ backgroundColor: graphColor(widget, index) }} />}
        <span className="min-w-0 flex-1">
          {name}
          {hidden ? "（隠し中）" : ""}
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        <Button label={`${name}を前へ`} disabled={index === 0} onClick={() => move(-1)}>
          ↑
        </Button>
        <Button label={`${name}を後ろへ`} disabled={index === slot.sensorIds.length - 1} onClick={() => move(1)}>
          ↓
        </Button>
        {graph && slot.sensorIds.length > 1 && (
          <>
            <Button label={`${name}の線を${hidden ? "出す" : "隠す"}`} onClick={hide}>
              {hidden ? "出す" : "隠す"}
            </Button>
            <Button
              label={`${name}の軸を${side === "right" ? "左" : "右"}へ`}
              onClick={() => void actions.patchConfig(widget, { axisSides: { ...widget.config.axisSides, [sensorId]: side === "right" ? "left" : "right" } })}
            >
              {side === "right" ? "左の軸へ" : "右の軸へ"}
            </Button>
          </>
        )}
        <Button label={`${name}を外す`} tone="danger" onClick={() => void remove()}>
          外す
        </Button>
      </div>
      {graph && (
        <div className="mt-2">
          <Field label="線の色">
            <select
              aria-label={`${name}の線の色`}
              value={graphColor(widget, index)}
              onChange={(event) => void actions.patchFromLatest(widget, (latest) => recolorPatch(latest, indexIn(latest), event.target.value))}
              className={INPUT}
            >
              {GRAPH_COLORS.map((color, i) => (
                <option key={color} value={color}>
                  {COLOR_NAMES[i]}
                </option>
              ))}
            </select>
          </Field>
          <TextInput
            label="凡例の名前"
            value={widget.config.seriesNames?.[sensorId] ?? ""}
            maxLength={40}
            placeholder="空ならセンサーの名前"
            onDone={(text) => {
              const next = { ...widget.config.seriesNames, [sensorId]: text };
              if (!text) delete next[sensorId];
              void actions.patchConfig(widget, { seriesNames: next });
            }}
          />
        </div>
      )}
    </div>
  );
}
