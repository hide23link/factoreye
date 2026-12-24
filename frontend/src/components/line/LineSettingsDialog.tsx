/**
 * ラインの設定の窓。ラインの追加・削除・並べ替えと、ラインごとの基準、工程と号機、号機のセンサーと項目（測定値・信号）、
 * 工場の直と休憩（全ライン共通）を入力する。
 * 入力は下書きで、「保存」を押すまで画面の部品には反映しない（ほかの画面が先に保存していたら、保存できない）。
 *
 * 【誰が使うか】LineSettingsHost。【引数（props）】target = 開いたときに選ぶラインなど（store/useLineDialogStore.ts）。
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useLineConfig, useSensors } from "../../hooks/queries";
import { useOldMonitorLines } from "../../hooks/useOldMonitorLines";
import { saveLineConfig } from "../../lib/api";
import { describeActionError, errorStatus } from "../../lib/errors";
import { ITEM_KINDS, ITEM_NAMES, MAX_ITEMS, MAX_LINES, MAX_STAGES, MAX_STATIONS, copyLine, formatDuration, lineProblem, moved, newItem, newLine, newStage, newStation, placeName, stopLimit } from "../../lib/line-definition";
import { effectiveShifts, shiftProblem } from "../../lib/shifts";
import { useLineDialogStore, type LineDialogTarget } from "../../store/useLineDialogStore";
import { limitsOf, rangeText } from "../../lib/line-items";
import type { Line, LineConfig, LineItem, LineStage, LineStation, Sensor } from "../../types";
import { ConfirmDialog } from "../ConfirmDialog";
import { NumberField } from "../editor/controls";
import { ShiftFields } from "./ShiftFields";

const INPUT = "min-h-10 w-full min-w-0 rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-gray-800 sm:min-h-8";
const BUTTON = "min-h-10 rounded-md border border-gray-300 px-2.5 py-1 text-sm hover:bg-gray-50 disabled:opacity-40 sm:min-h-8";

export function LineSettingsDialog({ target }: { target: LineDialogTarget }) {
  const { data: config, isError, refetch } = useLineConfig();
  const close = useLineDialogStore((s) => s.close);
  // ラインがまだ無いときは、今の「ラインモニター」の設定を読み替えて、初めの入力にする
  const seeds = useOldMonitorLines(Boolean(target.create && config && config.definition.lines.length === 0));
  if (!config || !seeds) {
    return (
      <Frame onClose={close}>
        <div className="p-4 text-sm">
          {isError ? (
            <button type="button" className={BUTTON} onClick={() => void refetch()}>
              定義を取得できませんでした。もう一度読み込む
            </button>
          ) : (
            "読み込み中..."
          )}
        </div>
      </Frame>
    );
  }
  return <Editor config={config} target={target} seeds={seeds} />;
}

function Frame({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  // 開いたら窓にフォーカスを移す（Esc が効き、Tab が後ろの画面ではなく窓の中から始まる）
  useEffect(() => dialogRef.current?.focus(), []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 sm:p-4">
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- ダイアログの Esc は、中の入力欄から伝わるキー入力をここで受ける */}
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="ラインの設定" onKeyDown={(e) => e.key === "Escape" && onClose()} className="flex h-full w-full max-w-4xl flex-col overflow-hidden bg-white shadow-xl sm:h-[min(720px,92vh)] sm:rounded-lg">
        {children}
      </div>
    </div>
  );
}

/** 開いたときの下書き。「作る」で開いたときは、読み替えたライン（あれば）か、空の 1 本を足して選ぶ */
function startDraft(config: LineConfig, target: LineDialogTarget, seeds: Line[]): { lines: Line[]; selected: string | undefined } {
  const lines = config.definition.lines;
  // 指定のラインが削除されていたら、先頭を選ぶ（一覧の選択は、削除しても残る）
  const wanted = lines.find((l) => l.id === target.lineId) ?? lines[0];
  if (!target.create || lines.length >= MAX_LINES) return { lines, selected: wanted?.id };
  const added = seeds.length > 0 ? seeds : [newLine(`ライン${lines.length + 1}`)];
  return { lines: [...lines, ...added], selected: added[0].id };
}

/** 選んでいるラインが、一覧の隠れた所にあれば見える所まで送る（スマホは一覧が低い） */
const showSelected = (element: HTMLButtonElement | null) => element?.scrollIntoView?.({ block: "nearest" });

function Editor({ config, target, seeds }: { config: LineConfig; target: LineDialogTarget; seeds: Line[] }) {
  // 開いた時点の内容と番号を持ち続ける（途中の取り直しで、下書きを失わないように）
  const [base, setBase] = useState(config);
  const [initial] = useState(() => startDraft(config, target, seeds));
  const [lines, setLines] = useState(initial.lines);
  const [shifts, setShifts] = useState(() => effectiveShifts(config.definition.shifts));
  const [selectedId, setSelected] = useState(initial.selected);
  const [message, setMessage] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const close = useLineDialogStore((s) => s.close);
  const queryClient = useQueryClient();
  const index = lines.findIndex((l) => l.id === selectedId);
  const line = lines[index];
  const changed = lines !== base.definition.lines || shifts !== effectiveShifts(base.definition.shifts);
  const leave = () => (changed ? setDiscarding(true) : close());

  const save = async () => {
    // 読めない休憩の欄は下書きに入っていないので、画面の印で確かめる
    const badBreak = document.querySelector('[aria-invalid="true"]') ? "休憩の入力を直してください" : null;
    const problem = lineProblem(lines) ?? shiftProblem(shifts) ?? badBreak;
    if (problem) return setMessage(problem);
    setSaving(true);
    setMessage(null);
    try {
      const saved = await saveLineConfig({ definition: { lines, shifts }, revision: base.revision });
      queryClient.setQueryData(["line-config"], saved);
      close();
    } catch (error) {
      setSaving(false);
      setConflict(errorStatus(error) === 409);
      setMessage(errorStatus(error) === 409 ? "ほかの画面で先に保存されたため、保存できませんでした。" : describeActionError(error, "ラインの保存"));
    }
  };

  const reload = async () => {
    await queryClient.invalidateQueries({ queryKey: ["line-config"] });
    const latest = queryClient.getQueryData<LineConfig>(["line-config"]);
    if (!latest) return;
    setBase(latest);
    setLines(latest.definition.lines);
    setShifts(effectiveShifts(latest.definition.shifts));
    setSelected(latest.definition.lines[0]?.id);
    setConflict(false);
    setMessage(null);
  };

  const add = (next: Line, at = lines.length) => {
    setLines([...lines.slice(0, at), next, ...lines.slice(at)]);
    setSelected(next.id);
  };
  const remove = () => {
    const rest = lines.filter((l) => l.id !== selectedId);
    setLines(rest);
    setSelected(rest[Math.max(0, index - 1)]?.id);
  };

  return (
    <Frame onClose={leave}>
      <div className="flex shrink-0 items-center gap-2 border-b border-gray-200 px-3 py-2">
        <h2 className="min-w-0 flex-1 text-base font-bold">ラインの設定</h2>
        <button type="button" className={BUTTON} onClick={leave}>
          閉じる
        </button>
        <button type="button" disabled={saving || !changed} onClick={() => void save()} className="min-h-10 rounded-md bg-blue-600 px-4 py-1 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40 sm:min-h-8">
          保存
        </button>
      </div>
      {message && (
        <p role="alert" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {message}
          {conflict && (
            <button type="button" className={BUTTON} onClick={() => void reload()}>
              入力を捨てて読み直す
            </button>
          )}
        </p>
      )}
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <nav aria-label="ライン" className="flex max-h-32 shrink-0 flex-wrap content-start gap-1 overflow-auto border-b border-gray-200 p-2 sm:max-h-none sm:w-52 sm:flex-col sm:flex-nowrap sm:border-b-0 sm:border-r">
          {lines.map((l) => (
            <button key={l.id} ref={l.id === selectedId ? showSelected : undefined} type="button" aria-current={l.id === selectedId} onClick={() => setSelected(l.id)} className={`${BUTTON} max-w-full shrink-0 break-words text-left ${l.id === selectedId ? "border-blue-600 bg-blue-50 font-semibold text-blue-700" : ""}`}>
              {l.name || "（名前なし）"}
            </button>
          ))}
          <button type="button" className={`${BUTTON} shrink-0 border-dashed`} disabled={lines.length >= MAX_LINES} onClick={() => add(newLine(`ライン${lines.length + 1}`))}>
            ＋ ラインを追加
          </button>
        </nav>
        <div className="min-w-0 flex-1 overflow-y-auto p-3">
          {line ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className={BUTTON} disabled={index === 0} onClick={() => setLines(moved(lines, index, -1))}>
                  ↑ 上へ
                </button>
                <button type="button" className={BUTTON} disabled={index === lines.length - 1} onClick={() => setLines(moved(lines, index, 1))}>
                  ↓ 下へ
                </button>
                <button type="button" className={BUTTON} disabled={lines.length >= MAX_LINES} onClick={() => add(copyLine(line), index + 1)}>
                  複製
                </button>
                <button type="button" className={`${BUTTON} text-red-600`} onClick={remove}>
                  このラインを削除
                </button>
              </div>
              <LineFields key={line.id} line={line} onChange={(next) => setLines(lines.map((l) => (l.id === next.id ? next : l)))} />
            </>
          ) : (
            <p className="text-sm text-gray-500">ラインがありません。「ラインを追加」を押してください。</p>
          )}
          <ShiftFields shifts={shifts} onChange={setShifts} />
        </div>
      </div>
      {discarding && <ConfirmDialog title="変更を破棄しますか" message="保存していない変更があります。" confirmLabel="破棄する" onConfirm={close} onCancel={() => setDiscarding(false)} />}
    </Frame>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 text-xs text-gray-500">
      {label}
      {children}
    </div>
  );
}

function Name({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field label={label}>
      <input aria-label={label} className={INPUT} maxLength={40} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

const GRID = "grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 md:grid-cols-3";

/** 実際に停止とみなす時間。号機ごとの基準で違うものは、号機の名前を付けて出す */
function stopText(line: Line): string {
  const own = Math.max(line.stopSeconds, line.baseSeconds * 2.5);
  const others = line.stages.flatMap((stage) => stage.stations.filter((s) => stopLimit(line, s) !== own).map((s) => `${placeName(stage, s)}は ${formatDuration(stopLimit(line, s))}`));
  return `実際の停止の判定: ${formatDuration(own)}${others.length > 0 ? `（${others.join("、")}）` : ""}。基準の間隔の 2.5 倍より短くしません。`;
}

function LineFields({ line, onChange }: { line: Line; onChange: (line: Line) => void }) {
  const set = (change: Partial<Line>) => onChange({ ...line, ...change });
  const number = (label: string, value: number | null, min: number, max: number, commit: (v: number | null) => void, allowEmpty = false) => (
    <Field label={label}>
      <NumberField label={label} value={value} min={min} max={max} allowEmpty={allowEmpty} placeholder={allowEmpty ? "なし" : undefined} onCommit={commit} />
    </Field>
  );
  const required = (key: "baseSeconds" | "tolerancePercent" | "stopSeconds" | "offlineSeconds", integer: boolean) => (v: number | null) => {
    if (v !== null) set({ [key]: integer ? Math.round(v) : v });
  };
  return (
    <>
      <div className={`${GRID} mt-3`}>
        <Name label="ラインの名前" value={line.name} onChange={(name) => set({ name })} />
        {number("基準の間隔（秒/回）", line.baseSeconds, 0.1, 86400, required("baseSeconds", false))}
        {number("許容幅（%）", line.tolerancePercent, 1, 50, required("tolerancePercent", true))}
        {number("停止とみなす秒数", line.stopSeconds, 5, 86400, required("stopSeconds", true))}
        {number("通信なしとみなす秒数（0 は判定しない）", line.offlineSeconds, 0, 3600, (v) => v !== null && set({ offlineSeconds: v > 0 ? Math.max(15, Math.round(v)) : 0 }))}
        {number("1直の目標（個）", line.shiftTarget, 1, 10_000_000, (v) => set({ shiftTarget: v === null ? null : Math.round(v) }), true)}
        {/* 選択肢の文が長いので、2 列の幅では横いっぱいに使う（切れないように） */}
        <div className="min-w-0 min-[360px]:col-span-2 md:col-span-1">
          <Field label="出口の工程">
            <select aria-label="出口の工程" className={INPUT} value={line.outputStageId ?? ""} onChange={(e) => set({ outputStageId: e.target.value || null })}>
              <option value="">自動（最後の計測工程）</option>
              {line.stages.map((stage, i) => (
                <option key={stage.id} value={stage.id}>
                  {i + 1}. {stage.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </div>
      <p className="mt-1 text-xs text-gray-500">{stopText(line)}</p>
      {line.stages.map((stage, i) => (
        <StageFields
          key={stage.id}
          number={i + 1}
          stage={stage}
          onChange={(next) => set({ stages: line.stages.map((s) => (s.id === next.id ? next : s)) })}
          onMove={(delta) => set({ stages: moved(line.stages, i, delta) })}
          first={i === 0}
          last={i === line.stages.length - 1}
          onRemove={line.stages.length > 1 ? () => set({ stages: line.stages.filter((s) => s.id !== stage.id), outputStageId: line.outputStageId === stage.id ? null : line.outputStageId }) : null}
        />
      ))}
      <button type="button" className={`${BUTTON} mt-2 border-dashed`} disabled={line.stages.length >= MAX_STAGES} onClick={() => set({ stages: [...line.stages, newStage(`工程${line.stages.length + 1}`)] })}>
        ＋ 工程を追加
      </button>
    </>
  );
}

interface StageProps {
  number: number;
  stage: LineStage;
  first: boolean;
  last: boolean;
  onChange: (stage: LineStage) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: (() => void) | null;
}

function StageFields({ number, stage, first, last, onChange, onMove, onRemove }: StageProps) {
  const { data: sensors } = useSensors();
  const set = (stations: LineStation[]) => onChange({ ...stage, stations });
  return (
    <fieldset className="mt-3 min-w-0 rounded-lg border border-gray-200 p-2">
      <legend className="px-1 text-xs font-bold text-gray-500">工程 {number}</legend>
      <div className="flex flex-wrap items-end gap-1.5">
        <div className="min-w-0 flex-[1_1_10rem]">
          <Name label="工程の名前" value={stage.name} onChange={(name) => onChange({ ...stage, name })} />
        </div>
        <button type="button" className={BUTTON} disabled={first} onClick={() => onMove(-1)}>
          ← 前へ
        </button>
        <button type="button" className={BUTTON} disabled={last} onClick={() => onMove(1)}>
          後へ →
        </button>
        <button type="button" className={`${BUTTON} text-red-600`} disabled={!onRemove} onClick={() => onRemove?.()}>
          工程を削除
        </button>
      </div>
      {stage.stations.map((station, j) => (
        <StationFields
          key={station.id}
          station={station}
          sensors={sensors}
          onChange={(next) => set(stage.stations.map((s) => (s.id === next.id ? next : s)))}
          onMove={(delta) => set(moved(stage.stations, j, delta))}
          first={j === 0}
          last={j === stage.stations.length - 1}
          onRemove={stage.stations.length > 1 ? () => set(stage.stations.filter((s) => s.id !== station.id)) : null}
        />
      ))}
      <button type="button" className={`${BUTTON} mt-2 border-dashed`} disabled={stage.stations.length >= MAX_STATIONS} onClick={() => set([...stage.stations, newStation(`${stage.name}${stage.stations.length + 1}号機`.slice(0, 40))])}>
        ＋ 並列の号機
      </button>
    </fieldset>
  );
}

interface StationProps {
  station: LineStation;
  /** 読み込み中は undefined */
  sensors: Sensor[] | undefined;
  first: boolean;
  last: boolean;
  onChange: (station: LineStation) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: (() => void) | null;
}

function StationFields({ station, sensors, first, last, onChange, onMove, onRemove }: StationProps) {
  const set = (change: Partial<LineStation>) => onChange({ ...station, ...change });
  const sensorSelect = (label: string, value: string | null, commit: (id: string | null) => void) => <SensorSelect label={label} value={value} sensors={sensors} onChange={commit} />;
  return (
    <div className="mt-2 border-t border-dashed border-gray-200 pt-2">
      <div className={GRID}>
        <Name label="号機の名前" value={station.name} onChange={(name) => set({ name })} />
        {sensorSelect("個数のセンサー", station.countSensorId, (countSensorId) => set({ countSensorId }))}
        {sensorSelect("間隔のセンサー（秒）", station.cycleSensorId, (cycleSensorId) => set({ cycleSensorId }))}
        <Field label="1信号の個数">
          <NumberField label="1信号の個数" value={station.perSignal} min={1} max={10000} onCommit={(v) => v !== null && set({ perSignal: Math.round(v) })} />
        </Field>
        <Field label="この号機の基準の間隔（秒）">
          <NumberField label="この号機の基準の間隔（秒）" value={station.baseSeconds} min={0.1} max={86400} allowEmpty placeholder="ラインと同じ" onCommit={(baseSeconds) => set({ baseSeconds })} />
        </Field>
      </div>
      {station.items.map((item) => (
        <ItemFields
          key={item.id}
          item={item}
          sensors={sensors}
          onChange={(next) => set({ items: station.items.map((t) => (t.id === next.id ? next : t)) })}
          onRemove={() => set({ items: station.items.filter((t) => t.id !== item.id) })}
        />
      ))}
      <button type="button" className={`${BUTTON} mt-2 border-dashed`} disabled={station.items.length >= MAX_ITEMS} onClick={() => set({ items: [...station.items, newItem()] })}>
        ＋ 項目（測定値・信号）
      </button>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <button type="button" className={BUTTON} disabled={first} onClick={() => onMove(-1)}>
          ↑
        </button>
        <button type="button" className={BUTTON} disabled={last} onClick={() => onMove(1)}>
          ↓
        </button>
        <button type="button" className={`${BUTTON} text-red-600`} disabled={!onRemove} onClick={() => onRemove?.()}>
          号機を削除
        </button>
      </div>
    </div>
  );
}

function SensorSelect({ label, value, sensors, onChange }: { label: string; value: string | null; sensors: Sensor[] | undefined; onChange: (id: string | null) => void }) {
  return (
    <Field label={label}>
      <select aria-label={label} className={INPUT} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">なし</option>
        {value !== null && !sensors?.some((s) => s.id === value) && <option value={value}>{sensors ? "未設定（削除されたセンサー）" : "読み込み中..."}</option>}
        {sensors?.map((sensor) => (
          <option key={sensor.id} value={sensor.id}>
            {sensor.name}（{sensor.unit}）
          </option>
        ))}
      </select>
    </Field>
  );
}

/** 範囲はセンサーのしきい値を使うので、ここでは入力せず、今の値を見せる */
function itemNote(item: LineItem, sensors: Sensor[] | undefined): string | null {
  const sensor = sensors?.find((s) => s.id === item.sensorId);
  if (item.kind !== "value" || !sensor) return null;
  return `範囲: ${rangeText({ ...limitsOf(sensor), unit: sensor.unit === "-" ? "" : sensor.unit })}（センサーの設定のアラームしきい値）`;
}

function ItemFields({ item, sensors, onChange, onRemove }: { item: LineItem; sensors: Sensor[] | undefined; onChange: (item: LineItem) => void; onRemove: () => void }) {
  const set = (change: Partial<LineItem>) => onChange({ ...item, ...change });
  // 名前を変えていなければ、種類に合わせて付け直す
  const changeKind = (kind: LineItem["kind"]) => set({ kind, name: item.name === ITEM_NAMES[item.kind] ? ITEM_NAMES[kind] : item.name });
  const note = itemNote(item, sensors);
  return (
    <div role="group" aria-label={`項目 ${item.name}`} className="mt-2 border-l-4 border-gray-200 pl-2">
      <div className={GRID}>
        {/* 選択肢の文が長いので、横いっぱいに使う（切れないように） */}
        <div className="col-span-full min-w-0">
          <Field label="項目の種類">
            <select aria-label="項目の種類" className={INPUT} value={item.kind} onChange={(e) => changeKind(e.target.value as LineItem["kind"])}>
              {Object.entries(ITEM_KINDS).map(([kind, label]) => (
                <option key={kind} value={kind}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Name label="項目の名前" value={item.name} onChange={(name) => set({ name })} />
        <SensorSelect label="項目のセンサー" value={item.sensorId} sensors={sensors} onChange={(sensorId) => set({ sensorId })} />
        {item.kind === "alarm" && (
          <Field label="コードの名前">
            <input aria-label="コードの名前" className={INPUT} maxLength={500} placeholder="1=過負荷, 2=扉が開" value={item.codes} onChange={(e) => set({ codes: e.target.value })} />
          </Field>
        )}
      </div>
      {note && <p className="mt-1 text-xs text-gray-500">{note}</p>}
      <button type="button" className={`${BUTTON} mt-1 text-red-600`} onClick={onRemove}>
        項目を削除
      </button>
    </div>
  );
}
