/**
 * センサー 1 つの画面: 今の値と 24 時間のグラフ、アラームを出す値、名前と単位、画面に置く、つなぎ方、休ませる、削除。
 * 保存は PC の「センサー」と同じ useSensorEdit。
 *
 * 【誰が使うか】PageView。
 */
import { useState } from "react";

import { useSensors } from "../../hooks/queries";
import { formatAge } from "../../lib/overview";
import { CHANGE_KEY_NOTE, UNSAFE_KEY_MESSAGE, hasUnsafeKeyLetters } from "../../lib/sensor-validation";
import { displayUnit } from "../../lib/units";
import { useEditorStore } from "../../store/useEditorStore";
import { useUiStore } from "../../store/useUiStore";
import type { Sensor } from "../../types";
import { SensorAddForm } from "../settings/SensorAddForm";
import { ConnectSnippets, SensorConnectGuide } from "../settings/SensorConnectGuide";
import { DetailChart } from "../settings/SensorDetailPane";
import { sensorScale, startLimit } from "../settings/sensor-scale";
import { useSensorEdit } from "../settings/useSensorEdit";
import { UnitSelect } from "../UnitSelect";
import { WidgetFrameContext } from "../widgets/WidgetFrameContext";
import { back, go } from "./nav";
import { SensorSub } from "./SensorSub";
import { valueText } from "./sensor-status";
import { Button, ErrorText, Field, INPUT, Loading, Row, Say, Screen, Stack, Stepper } from "./ui";
import { useAsk } from "./useAsk";
import { useDraftGuard } from "./useDraftGuard";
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

const limitsOf = (sensor: Sensor) => ({
  thresholdMaxCritical: sensor.thresholdMaxCritical,
  thresholdMaxWarning: sensor.thresholdMaxWarning,
  thresholdMinWarning: sensor.thresholdMinWarning,
  thresholdMinCritical: sensor.thresholdMinCritical,
  thresholdDeadBand: sensor.thresholdDeadBand,
});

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
  const { liveOf } = useSensorLives();
  const value = liveOf(sensor).latest?.value ?? null;
  const { save, error } = useSensorEdit(sensor, () => undefined);
  // 「保存する」まで送らない（押した瞬間に、意図しないアラームを出さないため）
  const [draft, setDraft] = useState(() => limitsOf(sensor));
  const [saving, setSaving] = useState(false);
  const changed = JSON.stringify(draft) !== JSON.stringify(limitsOf(sensor));
  const { leave, dialog } = useDraftGuard(changed);
  const unit = displayUnit(sensor.unit) || undefined;
  // −＋ の刻みは、値の大きさに合わせる（0.7 MPa を 1 刻みで動かさない）
  const step = sensorScale(sensor, value).step;
  const set = (change: Partial<ReturnType<typeof limitsOf>>) => setDraft((current) => ({ ...current, ...change }));
  const submit = async () => {
    if (!changed) return leave();
    setSaving(true);
    const saved = await save(draft);
    setSaving(false);
    if (!saved) return;
    useEditorStore.getState().showToast("保存しました");
    leave();
  };
  return (
    <Screen title="アラームを出す値">
      <Say>この値をこえると知らせます。使わない所は空にします。直したら「保存する」を押してください。</Say>
      {value !== null && <Say>今の値：{valueText(sensor, liveOf(sensor))}</Say>}
      {LIMITS.map(([key, label]) => (
        <Stepper key={key} label={label} unit={unit} step={step} value={draft[key]} start={startLimit({ ...sensor, ...draft }, key, value)} onChange={(next) => set({ [key]: next })} />
      ))}
      <Stepper label="アラームが消えるまでの余裕（不感帯）" unit={unit} step={step} value={draft.thresholdDeadBand} min={0} required onChange={(next) => set({ thresholdDeadBand: next ?? 0 })} />
      <ErrorText>{error}</ErrorText>
      <Stack>
        <Button tone="primary" disabled={saving} onClick={() => void submit()}>
          保存する
        </Button>
      </Stack>
      {dialog}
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
  const [name, setName] = useState(sensor.name);
  const [unit, setUnit] = useState(sensor.unit);
  const [saving, setSaving] = useState(false);
  // 保存中は、先に画面の一覧が書き換わる（失敗すると戻る）ので、開いたときの値と比べる
  const [base] = useState(() => ({ name: sensor.name, unit: sensor.unit }));
  const { leave, dialog } = useDraftGuard(name !== base.name || unit !== base.unit);
  const submit = async () => {
    if (name === base.name && unit === base.unit) return leave();
    setSaving(true);
    const saved = await save({ name: name.trim(), unit });
    setSaving(false);
    if (!saved) return;
    useEditorStore.getState().showToast("保存しました");
    leave();
  };
  return (
    <Screen title="名前と単位">
      <Field label="名前">
        <input aria-label="名前" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} className={INPUT} />
      </Field>
      <div className="phone-form">
        <Field label="単位">
          <UnitSelect value={unit} onChange={setUnit} className="flex w-full" />
        </Field>
      </div>
      <ErrorText>{error}</ErrorText>
      <Stack>
        <Button tone="primary" disabled={saving} onClick={() => void submit()}>
          保存する
        </Button>
      </Stack>
      {dialog}
    </Screen>
  );
}

export const SensorKeyPage = ({ id }: { id: string }) => (
  <WithSensor id={id} title="受信キーを直す">
    {(sensor) => <KeyBody sensor={sensor} />}
  </WithSensor>
);

function KeyBody({ sensor }: { sensor: Sensor }) {
  const { save, error } = useSensorEdit(sensor, () => undefined);
  // 保存中は、先に画面の一覧が書き換わる（失敗すると戻る）ので、開いたときの値と比べる
  const [base] = useState(sensor.ingestKey);
  const [key, setKey] = useState(base);
  const [saving, setSaving] = useState(false);
  const { leave, dialog } = useDraftGuard(key !== base);
  const submit = async () => {
    if (key.trim() === base) return leave();
    setSaving(true);
    const saved = await save({ ingestKey: key.trim() });
    setSaving(false);
    if (!saved) return;
    useEditorStore.getState().showToast("保存しました。機器のキーも書き直してください");
    leave();
  };
  return (
    <Screen title="受信キーを直す">
      <Say>{CHANGE_KEY_NOTE}</Say>
      <Field label="新しい受信キー">
        <input aria-label="新しい受信キー" value={key} maxLength={100} autoCapitalize="off" autoComplete="off" autoCorrect="off" spellCheck={false} onChange={(event) => setKey(event.target.value)} className={INPUT} />
      </Field>
      {hasUnsafeKeyLetters(key) && <Say>{UNSAFE_KEY_MESSAGE}</Say>}
      <ErrorText>{error}</ErrorText>
      <Stack>
        <Button tone="primary" disabled={saving} onClick={() => void submit()}>
          保存する
        </Button>
      </Stack>
      {dialog}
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
        <Button onClick={() => go({ name: "sensorKey", id: sensor.id })}>受信キーを直す ›</Button>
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
        {created ? (
          <>
            <SensorConnectGuide sensor={created} onClose={back} />
            <Stack className="mt-3">
              <Button tone="primary" onClick={() => setCreated(null)}>
                ＋ 続けてもう 1 つ追加する
              </Button>
              <Button onClick={back}>センサーの一覧へ戻る</Button>
            </Stack>
          </>
        ) : <SensorAddForm startUnit="°C" onCreated={setCreated} />}
      </div>
    </Screen>
  );
}
