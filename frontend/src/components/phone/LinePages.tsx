/**
 * ラインの一覧と登録。登録は 4 回に分ける: 1 名前と工程 → 2 機械とセンサー → 3 速さと目標 → 4 勤務の時間（直）。
 * 「保存する」まで、画面の部品には反映しない（PC の「ラインの設定」と同じ useLineDraft）。
 *
 * 【誰が使うか】PageView。
 */
import { useCallback, useRef, useState } from "react";

import { useLineConfig, useSensors } from "../../hooks/queries";
import { useLineDraft } from "../../hooks/useLineDraft";
import { useOldMonitorLines } from "../../hooks/useOldMonitorLines";
import {
  ITEM_KINDS,
  ITEM_NAMES,
  MAX_ITEMS,
  MAX_LINES,
  MAX_STAGES,
  MAX_STATIONS,
  copyLine,
  moved,
  newItem,
  newStage,
  newStation,
  outputStage,
  stationsOf,
} from "../../lib/line-definition";
import { MAX_BREAKS, MAX_SHIFTS, freeShift, shiftProblem } from "../../lib/shifts";
import { useEditorStore } from "../../store/useEditorStore";
import type { LineDialogTarget } from "../../store/useLineDialogStore";
import type { Line, LineConfig, LineItem, LineStage, LineStation, Sensor, Shift } from "../../types";
import { ConfirmDialog } from "../ConfirmDialog";
import { ErrorNotice } from "../ErrorNotice";
import { removeStage, replaceStage, withKind } from "../line/line-edit";
import { back, go, useLeaveGuard } from "./nav";
import { Button, Choices, ErrorText, Field, Head, INPUT, Loading, Row, Say, Screen, Stack, Stepper, TextInput } from "./ui";
import { useAsk } from "./useAsk";

export function LinesPage() {
  const { data: config, isError, refetch } = useLineConfig();
  const lines = config?.definition.lines ?? [];
  return (
    <Screen title="ライン">
      <Say>生産ラインを、工程（左から順）と号機（並列）、それぞれのセンサーで登録します。</Say>
      {!config && (isError ? <ErrorNotice message="ラインの定義を取得できませんでした。" onRetry={() => void refetch()} /> : <Loading />)}
      {config && (
        <Stack>
          {lines.map((line) => (
            <Row
              key={line.id}
              title={line.name}
              sub={`工程 ${line.stages.length}・号機 ${stationsOf(line).length}: ${line.stages.map((stage) => stage.name).join(" → ")}`}
              onClick={() => go({ name: "lineEdit", lineId: line.id })}
            />
          ))}
          {lines.length === 0 && <Say>ラインがまだありません。</Say>}
          <Button tone="primary" disabled={lines.length >= MAX_LINES} onClick={() => go({ name: "lineEdit", create: true })}>
            ＋ 新しいラインを登録
          </Button>
        </Stack>
      )}
    </Screen>
  );
}

export function LineEditPage({ lineId, create }: LineDialogTarget) {
  const { data: config, isError, refetch } = useLineConfig();
  // ラインがまだ無いときは、今の「ラインモニター」の設定を読み替えて、初めの入力にする
  const seeds = useOldMonitorLines(Boolean(create && config && config.definition.lines.length === 0));
  if (!config || !seeds) {
    return <Screen title="ラインの登録">{isError ? <ErrorNotice message="定義を取得できませんでした。" onRetry={() => void refetch()} /> : <Loading />}</Screen>;
  }
  return <Wizard config={config} target={{ lineId, create }} seeds={seeds} />;
}

const STEPS = ["名前と工程", "機械とセンサー", "速さと目標", "勤務の時間（直）"];

function Wizard({ config, target, seeds }: { config: LineConfig; target: LineDialogTarget; seeds: Line[] }) {
  // 保存できた・捨てると決めた後は、「戻る」を止めない
  const leaving = useRef(false);
  const leave = () => {
    leaving.current = true;
    back();
  };
  const draft = useLineDraft(config, target, seeds, () => {
    useEditorStore.getState().showToast("保存しました");
    leave();
  });
  const [step, setStep] = useState(0);
  const [discarding, setDiscarding] = useState(false);
  const changed = useRef(false);
  changed.current = draft.changed;
  useLeaveGuard(
    useCallback(() => {
      if (leaving.current || !changed.current) return false;
      setDiscarding(true);
      return true;
    }, []),
  );
  const { ask, dialog } = useAsk();
  const { lines, setLines, shifts, setShifts, selectedId } = draft;
  const line = lines.find((l) => l.id === selectedId);
  if (!line) return <Screen title="ラインの登録"><Say>このラインはありません。</Say></Screen>;
  const change = (next: Line) => setLines(lines.map((l) => (l.id === next.id ? next : l)));
  const index = lines.indexOf(line);
  const askDelete = () =>
    ask({ title: "ラインを削除しますか", message: `「${line.name}」を削除して保存します。`, yes: "削除する", run: () => void draft.save(lines.filter((l) => l.id !== line.id)) });
  const goStep = (next: number) => {
    setStep(next);
    window.scrollTo?.(0, 0);
  };

  return (
    <Screen title={`${step + 1}/4\u3000${STEPS[step]}`}>
      <ErrorText>{draft.message}</ErrorText>
      {draft.conflict && (
        <Stack>
          <Button onClick={() => void draft.reload()}>入力を捨てて読み直す</Button>
        </Stack>
      )}
      {step === 0 && <NameStep line={line} onChange={change} />}
      {step === 1 && <MachineStep line={line} onChange={change} />}
      {step === 2 && <SpeedStep line={line} onChange={change} />}
      {step === 3 && <ShiftStep shifts={shifts} onChange={setShifts} />}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button disabled={step === 0} onClick={() => goStep(step - 1)}>
          ‹ 前へ
        </Button>
        {step < STEPS.length - 1 ? (
          <Button tone="primary" onClick={() => goStep(step + 1)}>
            次へ ›
          </Button>
        ) : (
          <Button tone="primary" disabled={draft.saving} onClick={() => void draft.save()}>
            保存する
          </Button>
        )}
      </div>
      {step < STEPS.length - 1 && draft.changed && (
        <Stack className="mt-2">
          <Button disabled={draft.saving} onClick={() => void draft.save()}>
            ここで保存して終える
          </Button>
        </Stack>
      )}
      {step === 0 && (
        <>
          <Head>このラインの操作</Head>
          <Stack>
            {lines.length > 1 && (
              <>
                <Button disabled={index === 0} onClick={() => setLines(moved(lines, index, -1))}>
                  一覧で上へ
                </Button>
                <Button disabled={index === lines.length - 1} onClick={() => setLines(moved(lines, index, 1))}>
                  一覧で下へ
                </Button>
              </>
            )}
            <Button
              disabled={lines.length >= MAX_LINES}
              onClick={() => {
                const copy = copyLine(line);
                setLines([...lines, copy]);
                draft.setSelected(copy.id);
              }}
            >
              このラインを複製
            </Button>
            <Button tone="danger" disabled={draft.saving} onClick={askDelete}>
              このラインを削除
            </Button>
          </Stack>
        </>
      )}
      {dialog}
      {discarding && <ConfirmDialog title="変更を破棄しますか" message="保存していない変更があります。" confirmLabel="破棄する" onConfirm={leave} onCancel={() => setDiscarding(false)} />}
    </Screen>
  );
}

interface StepProps {
  line: Line;
  onChange: (line: Line) => void;
}

function NameStep({ line, onChange }: StepProps) {
  const exitId = line.outputStageId ?? outputStage(line)?.id ?? line.stages.at(-1)?.id;
  return (
    <>
      <Field label="ラインの名前">
        <input aria-label="ラインの名前" value={line.name} maxLength={40} onChange={(event) => onChange({ ...line, name: event.target.value })} className={INPUT} />
      </Field>
      <Head>工程（作る順）</Head>
      {line.stages.map((stage, i) => (
        <div key={stage.id} className="mb-2 flex items-center gap-1.5">
          <input
            aria-label={`工程 ${i + 1} の名前`}
            value={stage.name}
            maxLength={40}
            onChange={(event) => onChange(replaceStage(line, { ...stage, name: event.target.value }))}
            className={`${INPUT} min-w-0 flex-1`}
          />
          <Button label={`工程 ${i + 1} を上へ`} disabled={i === 0} onClick={() => onChange({ ...line, stages: moved(line.stages, i, -1) })}>
            ↑
          </Button>
          <Button label={`工程 ${i + 1} を下へ`} disabled={i === line.stages.length - 1} onClick={() => onChange({ ...line, stages: moved(line.stages, i, 1) })}>
            ↓
          </Button>
          <Button label={`工程 ${i + 1} を消す`} tone="danger" disabled={line.stages.length === 1} onClick={() => onChange(removeStage(line, stage.id))}>
            ✕
          </Button>
        </div>
      ))}
      <Stack>
        <Button disabled={line.stages.length >= MAX_STAGES} onClick={() => onChange({ ...line, stages: [...line.stages, newStage(`工程${line.stages.length + 1}`)] })}>
          ＋ 工程を足す
        </Button>
      </Stack>
      {line.stages.length > 1 && (
        <Choices label="出口の工程（生産数を数える所）" options={line.stages.map((stage) => ({ value: stage.id, label: stage.name || "（名前なし）" }))} value={exitId ?? null} onChange={(outputStageId) => onChange({ ...line, outputStageId })} />
      )}
    </>
  );
}

function SensorSelect({ label, value, sensors, onChange }: { label: string; value: string | null; sensors: Sensor[] | undefined; onChange: (id: string | null) => void }) {
  return (
    <Field label={label}>
      <select aria-label={label} value={value ?? ""} onChange={(event) => onChange(event.target.value || null)} className={INPUT}>
        <option value="">なし</option>
        {value !== null && sensors && !sensors.some((s) => s.id === value) && <option value={value}>（削除されたセンサー）</option>}
        {sensors?.map((sensor) => (
          <option key={sensor.id} value={sensor.id}>
            {sensor.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

function MachineStep({ line, onChange }: StepProps) {
  const [stageId, setStageId] = useState(line.stages[0]?.id);
  const stage = line.stages.find((s) => s.id === stageId) ?? line.stages[0];
  const changeStage = (next: LineStage) => onChange(replaceStage(line, next));
  return (
    <>
      <Choices label="どの工程の設定？" options={line.stages.map((s) => ({ value: s.id, label: s.name || "（名前なし）" }))} value={stage.id} onChange={setStageId} />
      {stage.stations.map((station, i) => (
        <StationFields
          key={station.id}
          number={i + 1}
          station={station}
          onChange={(next) => changeStage({ ...stage, stations: stage.stations.map((s) => (s.id === next.id ? next : s)) })}
          onRemove={stage.stations.length > 1 ? () => changeStage({ ...stage, stations: stage.stations.filter((s) => s.id !== station.id) }) : undefined}
        />
      ))}
      <Stack>
        <Button disabled={stage.stations.length >= MAX_STATIONS} onClick={() => changeStage({ ...stage, stations: [...stage.stations, newStation(`${stage.name}${stage.stations.length + 1}号機`.slice(0, 40))] })}>
          ＋ 号機（並列の機械）を足す
        </Button>
      </Stack>
    </>
  );
}

function StationFields({ number, station, onChange, onRemove }: { number: number; station: LineStation; onChange: (station: LineStation) => void; onRemove?: () => void }) {
  const { data: sensors } = useSensors();
  const set = (change: Partial<LineStation>) => onChange({ ...station, ...change });
  return (
    <section aria-label={`号機 ${number}`} className="mb-3 rounded-xl border border-gray-300 bg-white p-2.5">
      <Field label={`号機 ${number} の名前`}>
        <input aria-label={`号機 ${number} の名前`} value={station.name} maxLength={40} onChange={(event) => set({ name: event.target.value })} className={INPUT} />
      </Field>
      <SensorSelect label="作った数を数えるセンサー" value={station.countSensorId} sensors={sensors} onChange={(countSensorId) => set({ countSensorId })} />
      <SensorSelect label="間隔を測るセンサー（秒）" value={station.cycleSensorId} sensors={sensors} onChange={(cycleSensorId) => set({ cycleSensorId })} />
      <Stepper label="1 回の信号で何個？" unit="個" value={station.perSignal} min={1} max={10000} required onChange={(v) => v !== null && set({ perSignal: Math.round(v) })} />
      <Stepper label="この号機の基準の間隔" unit="秒" value={station.baseSeconds} min={0.1} max={86400} step={0.5} empty="ラインと同じ" onChange={(baseSeconds) => set({ baseSeconds })} />
      {station.items.map((item) => (
        <ItemFields
          key={item.id}
          item={item}
          sensors={sensors}
          onChange={(next) => set({ items: station.items.map((t) => (t.id === next.id ? next : t)) })}
          onRemove={() => set({ items: station.items.filter((t) => t.id !== item.id) })}
        />
      ))}
      <Stack>
        <Button disabled={station.items.length >= MAX_ITEMS} onClick={() => set({ items: [...station.items, { ...newItem(), name: ITEM_NAMES.value }] })}>
          ＋ 運転の信号・測定値・異常コードを足す
        </Button>
        {onRemove && (
          <Button tone="danger" onClick={onRemove}>
            この号機を消す
          </Button>
        )}
      </Stack>
    </section>
  );
}

function ItemFields({ item, sensors, onChange, onRemove }: { item: LineItem; sensors: Sensor[] | undefined; onChange: (item: LineItem) => void; onRemove: () => void }) {
  const set = (change: Partial<LineItem>) => onChange({ ...item, ...change });
  return (
    <div role="group" aria-label={`項目 ${item.name}`} className="mb-3 border-l-4 border-gray-300 pl-2">
      <Choices
        label="項目の種類"
        options={(Object.keys(ITEM_KINDS) as LineItem["kind"][]).map((value) => ({ value, label: ITEM_KINDS[value].split("（")[0] }))}
        value={item.kind}
        onChange={(kind) => onChange(withKind(item, kind))}
      />
      <TextInput label="項目の名前" value={item.name} maxLength={40} required onDone={(name) => set({ name })} />
      <SensorSelect label="項目のセンサー" value={item.sensorId} sensors={sensors} onChange={(sensorId) => set({ sensorId })} />
      {item.kind === "alarm" && <TextInput label="コードの意味（例 1=過負荷, 2=扉が開）" value={item.codes} maxLength={500} onDone={(codes) => set({ codes })} />}
      <Button tone="danger" onClick={onRemove} className="w-full">
        この項目を消す
      </Button>
    </div>
  );
}

function SpeedStep({ line, onChange }: StepProps) {
  const set = (change: Partial<Line>) => onChange({ ...line, ...change });
  return (
    <>
      <Stepper label="1 個の基準の間隔" unit="秒" value={line.baseSeconds} min={0.1} max={86400} step={0.5} required onChange={(v) => v !== null && set({ baseSeconds: v })} />
      <Stepper label="この幅までは基準内" unit="%" value={line.tolerancePercent} min={1} max={50} required onChange={(v) => v !== null && set({ tolerancePercent: Math.round(v) })} />
      <Stepper label="停止とみなす時間" unit="秒" value={line.stopSeconds} min={5} max={86400} step={5} required onChange={(v) => v !== null && set({ stopSeconds: Math.round(v) })} />
      <Stepper
        label="通信なしとみなす時間（0 は判定しない）"
        unit="秒"
        value={line.offlineSeconds}
        min={0}
        max={3600}
        step={5}
        required
        // 0 は「判定しない」。それ以外は 15 秒より短くしない
        onChange={(v) => set({ offlineSeconds: v !== null && v > 0 ? Math.max(15, Math.round(v)) : 0 })}
      />
      <Stepper label="1 直の目標" unit="個" value={line.shiftTarget} min={1} max={10_000_000} step={50} empty="なし" onChange={(v) => set({ shiftTarget: v === null ? null : Math.round(v) })} />
      <Say>停止は、基準の間隔の 2.5 倍より短くしません。</Say>
    </>
  );
}

function TimeInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field label={label}>
      <input type="time" aria-label={label} value={value} onChange={(event) => event.target.value && onChange(event.target.value)} className={INPUT} />
    </Field>
  );
}

function ShiftStep({ shifts, onChange }: { shifts: Shift[]; onChange: (shifts: Shift[]) => void }) {
  const added = shifts.length < MAX_SHIFTS ? freeShift(shifts) : null;
  return (
    <>
      <Say>勤務時間と休憩は、全部のラインで共通です。時刻は日本時間。終了が開始より前なら、翌日までの直です。</Say>
      <ErrorText>{shiftProblem(shifts)}</ErrorText>
      {shifts.map((shift, i) => (
        // 直には ID が無い。数が変わったら作り直して、入力途中の値を別の直に残さない
        <ShiftFields key={`${shifts.length}-${i}`} number={i + 1} shift={shift} onChange={(next) => onChange(shifts.map((s, j) => (j === i ? next : s)))} onRemove={shifts.length > 1 ? () => onChange(shifts.filter((_, j) => j !== i)) : undefined} />
      ))}
      <Stack>
        <Button disabled={!added} onClick={() => added && onChange([...shifts, added])}>
          ＋ 直を足す
        </Button>
      </Stack>
    </>
  );
}

function ShiftFields({ number, shift, onChange, onRemove }: { number: number; shift: Shift; onChange: (shift: Shift) => void; onRemove?: () => void }) {
  const set = (change: Partial<Shift>) => onChange({ ...shift, ...change });
  const setBreak = (index: number, change: Partial<Shift["breaks"][number]>) => set({ breaks: shift.breaks.map((rest, i) => (i === index ? { ...rest, ...change } : rest)) });
  return (
    <section aria-label={`直${number}`} className="mb-3 rounded-xl border border-gray-300 bg-white p-2.5">
      <TextInput label={`直${number} の名前`} value={shift.name} maxLength={12} required onDone={(name) => set({ name })} />
      <div className="grid grid-cols-2 gap-2">
        <TimeInput label={`直${number} の開始`} value={shift.start} onChange={(start) => set({ start })} />
        <TimeInput label={`直${number} の終了`} value={shift.end} onChange={(end) => set({ end })} />
      </div>
      {shift.breaks.map((rest, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          <TimeInput label={`休憩${i + 1} の開始`} value={rest.start} onChange={(start) => setBreak(i, { start })} />
          <TimeInput label={`休憩${i + 1} の終了`} value={rest.end} onChange={(end) => setBreak(i, { end })} />
          <div className="mb-3.5">
            <Button label={`休憩${i + 1} を消す`} tone="danger" onClick={() => set({ breaks: shift.breaks.filter((_, j) => j !== i) })}>
              ✕
            </Button>
          </div>
        </div>
      ))}
      <Stack>
        <Button disabled={shift.breaks.length >= MAX_BREAKS} onClick={() => set({ breaks: [...shift.breaks, { start: "12:00", end: "13:00" }] })}>
          ＋ 休憩を足す
        </Button>
        {onRemove && (
          <Button tone="danger" onClick={onRemove}>
            この直を消す
          </Button>
        )}
      </Stack>
    </section>
  );
}
