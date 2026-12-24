/**
 * 部品の種類ごとの数字の札を選ぶ。数字の無い部品は、ひとことの説明。
 *
 * 【誰が使うか】下の棚の数字の行（SelectedRows）。
 */
import { useSensors } from "../../../hooks/queries";
import { graphSensorIds } from "../../../lib/graph-config";
import { Dial } from "../../grab/Dial";
import { GraphDials } from "./GraphDials";
import { LineMonitorDials, OpenLineSettingsButton } from "./LineDials";
import { PlanDials } from "./PlanDials";
import type { SettingProps } from "./shared";
import { StripDials } from "./StripDials";
import { GaugeDials, ProductionStatusDials, StatValueDials } from "./ValueDials";

/** 状態の帯: 行ごとの「停止とみなす値」。空の行は、停止を判定しない */
function TimelineDials({ widget, actions }: SettingProps) {
  const { data: sensors } = useSensors();
  const stops = widget.config.stateStopValues ?? {};
  const changeStop = (sensorId: string, value: number | null) =>
    void actions.patchFromLatest(widget, (latest) => {
      const next = { ...(latest.config.stateStopValues ?? {}) };
      if (value === null) delete next[sensorId];
      else next[sensorId] = value;
      return { config: { ...latest.config, stateStopValues: next } };
    });
  return (
    <>
      {graphSensorIds(widget).map((id) => (
        <Dial
          key={id}
          label={`${sensors?.find((s) => s.id === id)?.name ?? id} の停止とみなす値`}
          value={stops[id] ?? null}
          allowEmpty
          emptyText="判定しない"
          startValue={0}
          onChange={(value) => changeStop(id, value)}
          inStrip
        />
      ))}
    </>
  );
}

const Note = ({ children }: { children: string }) => <p className="shrink-0 whitespace-nowrap text-xs text-gray-500">{children}</p>;

export function TypeDials({ widget, actions }: SettingProps) {
  const props = { widget, actions };
  switch (widget.type) {
    case "SensorGraph":
    case "MultiSensorComparison":
      return <GraphDials {...props} />;
    case "StatValue":
      return <StatValueDials {...props} />;
    case "Gauge":
    case "TapeGauge":
      return <GaugeDials {...props} />;
    case "ProductionStatus":
      return <ProductionStatusDials {...props} />;
    case "ProductionPlan":
      return <PlanDials {...props} />;
    case "TargetStrip":
      return <StripDials {...props} />;
    case "StateTimeline":
      return <TimelineDials {...props} />;
    case "LineMonitor":
    case "LineMonitorDetail":
      return <LineMonitorDials {...props} />;
    case "LineList":
      return (
        <>
          <OpenLineSettingsButton widget={widget} />
          <Note>すべてのラインを1行ずつ出します。行を押すと、「選択中のライン」の部品がそのラインになります</Note>
        </>
      );
    case "LineKpi":
    case "LineFlow":
    case "LineChart":
    case "LineHistory":
    case "LineMeasure":
      return (
        <>
          <OpenLineSettingsButton widget={widget} />
          <Note>表示するラインや期間は、部品の上の欄でも選べます。工程・号機・センサーは、ラインの設定で変えます</Note>
        </>
      );
    case "FloorPlan":
      return <Note>部屋と機器の置き方は、「見る」にして、配置図の左上の「配置を編集」から変えます</Note>;
    case "DeviceTree":
      return <Note>すべての機器を系統図で表示します。数字の設定はありません</Note>;
    case "AlarmAlert":
      return <Note>発生中・確認待ちのアラームを一覧で表示します。数字の設定はありません</Note>;
    default:
      return <Note>この種類の部品は、ここでは設定できません</Note>;
  }
}
