/**
 * センサー 1 つの画面: 今の値と 24 時間のグラフ、アラームを出す値、名前と単位、画面に置く、つなぎ方、休ませる、削除。
 * 保存は PC の「センサー」と同じ useSensorEdit。
 *
 * 【誰が使うか】PageView。
 */
import { useState } from "react";

import { useSensors } from "../../hooks/queries";
import { formatAge } from "../../lib/overview";
import { displayUnit } from "../../lib/units";
import { useEditorStore } from "../../store/useEditorStore";
import { useUiStore } from "../../store/useUiStore";
import type { Sensor } from "../../types";
import { SensorAddForm } from "../settings/SensorAddForm";
import { ConnectSnippets, SensorConnectGuide } from "../settings/SensorConnectGuide";
import { DetailChart } from "../settings/SensorDetailPane";
import { useSensorEdit, type SensorChange } from "../settings/useSensorEdit";
import { UnitSelect } from "../UnitSelect";
import { WidgetFrameContext } from "../widgets/WidgetFrameContext";
import { back, go } from "./nav";
import { SensorSub } from "./SensorSub";
import { Button, ErrorText, Field, Loading, Row, Say, Screen, Stack, Stepper, TextInput } from "./ui";
import { useAsk } from "./useAsk";
import { useSensorLives } from "./useSensorLives";

/** id のセンサーがあれば children に渡す。無ければ、その旨 */
function WithSensor({ id, title, children }: { id: string; title: string; children: (sensor: Sensor) => JSX.Element }) {
  const { data: sensors } = useSensors();
  const sensor = sensors?.find((s) => s.id === id);
  if (!sensor) return <Screen title={title}>{sensors ? <Say>このセンサーはありません。</Say> : <Loading />}</Screen>;
  return children(sensor);
}

export const SensorPage = ({ id }: { id: string }) => (
  <WithSensor id={id} title="センサー">
    {(sensor) => <SensorBody sensor={sensor} />}
  </WithSensor>
);

function limitSummary(sensor: Sensor): string {
  const parts = [
    ["危険（上）", sensor.thresholdMaxCritical],
    ["注意（上）", sensor.thresholdMaxWarning],
    ["注意（下）", sensor.thresholdMinWarning],
    ["危険（下）", sensor.thresholdMinCritical],
  ].filter(([, value]) => value !== null);
  return parts.length === 0 ? "まだ決めていません" : parts.map(([label, value]) => `${label} ${value}`).join("・");
}

function SensorBody({ sensor }: { sensor: Sensor }) {
  const { liveOf } = useSensorLives();
  const live = liveOf(sensor);
  const { save, remove, error } = useSensorEdit(sensor, () => {
    useEditorStore.getState().showToast("削除しました");
    back();
  });
  const { ask, dialog } = useAsk();
  const hasBoard = useUiStore((s) => s.selectedDashboardId !== null);
  const confirmRemove = () => ask({ title: "センサーを削除しますか？", message: `「${sensor.name}」を削除します。記録した値も消え、元に戻せません。`, yes: "削除する", run: remove });
  return (
    <Screen title={sensor.name}>
      <p className="mb-1">
        <SensorSub sensor={sensor} live={live} />
      </p>
      <p className="mb-2 text-xs text-gray-500">最後の受信: {live.ageMs === null ? "まだありません" : formatAge(live.ageMs)}</p>
      <WidgetFrameContext.Provider value={{ plain: true }}>
        <DetailChart sensor={sensor} />
      </WidgetFrameContext.Provider>
      <Stack className="mt-2">
        <Row icon="⚠" title="アラームを出す値" sub={limitSummary(sensor)} onClick={() => go({ name: "limits", id: sensor.id })} />
        <Row icon="✎" title="名前と単位" sub={`${sensor.name}（${displayUnit(sensor.unit)}）`} onClick={() => go({ name: "sensorName", id: sensor.id })} />
        {hasBoard && <Row icon="＋" title="この値を画面に置く" sub="見せ方を選びます" onClick={() => go({ name: "samples", group: "value", sensorId: sensor.id })} />}
        <Row icon="⇩" title="機器のつなぎ方" sub="受信キーと送り方の見本" onClick={() => go({ name: "connect", id: sensor.id })} />
        <Row
          icon={sensor.enabled ? "⏸" : "▶"}
          title={sensor.enabled ? "受信を休ませる" : "受信を再開する"}
          sub={sensor.enabled ? "値を受け付けなくします" : "今は休み中"}
          onClick={() => save({ enabled: !sensor.enabled })}
        />
        <Row icon="✕" title="このセンサーを削除" sub="確かめてから消します" tone="danger" onClick={confirmRemove} />
      </Stack>
      <ErrorText>{error}</ErrorText>
      {dialog}
    </Screen>
  );
}

export const LimitsPage = ({ id }: { id: string }) => (
  <WithSensor id={id} title="アラームを出す値">
    {(sensor) => <LimitsBody sensor={sensor} />}
  </WithSensor>
);

const LIMITS = [
  ["thresholdMaxCritical", "■ 危険：これより上（重故障の上限）"],
  ["thresholdMaxWarning", "▲ 注意：これより上（軽故障の上限）"],
  ["thresholdMinWarning", "▲ 注意：これより下（軽故障の下限）"],
  ["thresholdMinCritical", "■ 危険：これより下（重故障の下限）"],
] as const;

function LimitsBody({ sensor }: { sensor: Sensor }) {
  const { save, error } = useSensorEdit(sensor, () => undefined);
  const unit = displayUnit(sensor.unit) || undefined;
  return (
    <Screen title="アラームを出す値">
      <Say>この値をこえると知らせます。使わない所は空にします。直すと、すぐ保存します。</Say>
      <ErrorText>{error}</ErrorText>
      {LIMITS.map(([key, label]) => (
        <Stepper key={key} label={label} unit={unit} value={sensor[key]} onChange={(value) => save({ [key]: value } as SensorChange)} />
      ))}
      <Stepper label="アラームが消えるまでの余裕（不感帯）" unit={unit} value={sensor.thresholdDeadBand} min={0} required onChange={(value) => save({ thresholdDeadBand: value ?? 0 })} />
      <Stack>
        <Button tone="primary" onClick={back}>
          これでよい
        </Button>
      </Stack>
    </Screen>
  );
}

export const SensorNamePage = ({ id }: { id: string }) => (
  <WithSensor id={id} title="名前と単位">
    {(sensor) => <NameBody sensor={sensor} />}
  </WithSensor>
);

function NameBody({ sensor }: { sensor: Sensor }) {
  const { save, error } = useSensorEdit(sensor, () => undefined);
  // 単位は「その他」で 1 文字ずつ打つので、ボタンを押してから保存する
  const [unit, setUnit] = useState(sensor.unit);
  return (
    <Screen title="名前と単位">
      <TextInput label="名前" value={sensor.name} required onDone={(name) => save({ name })} />
      <div className="phone-form">
        <Field label="単位">
          <UnitSelect value={unit} onChange={setUnit} className="flex w-full" />
        </Field>
      </div>
      <ErrorText>{error}</ErrorText>
      <Stack>
        <Button
          tone="primary"
          onClick={() => {
            if (unit !== sensor.unit) save({ unit });
            if (unit.trim()) back();
          }}
        >
          これでよい
        </Button>
      </Stack>
    </Screen>
  );
}

export const ConnectPage = ({ id }: { id: string }) => (
  <WithSensor id={id} title="機器のつなぎ方">
    {(sensor) => <ConnectBody sensor={sensor} />}
  </WithSensor>
);

function ConnectBody({ sensor }: { sensor: Sensor }) {
  const copy = async () => {
    const toast = useEditorStore.getState().showToast;
    try {
      await navigator.clipboard.writeText(sensor.ingestKey);
      toast("コピーしました");
    } catch {
      toast("コピーできませんでした。キーを長く押して選んでください");
    }
  };
  return (
    <Screen title="機器のつなぎ方">
      <Say>
        受信キー（ingestKey）：<code>{sensor.ingestKey}</code>
      </Say>
      <Stack>
        <Button onClick={() => void copy()}>受信キーをコピー</Button>
      </Stack>
      <div className="phone-form">
        <ConnectSnippets ingestKey={sensor.ingestKey} />
      </div>
    </Screen>
  );
}

/** 追加できたら、そのまま「つなぎ方」を出して、最初の値を待つ */
export function NewSensorPage() {
  const [created, setCreated] = useState<Sensor | null>(null);
  return (
    <Screen title="センサーを追加">
      <div className="phone-form">
        {created ? <SensorConnectGuide sensor={created} onClose={back} /> : <SensorAddForm startUnit="°C" onCreated={setCreated} />}
      </div>
    </Screen>
  );
}
