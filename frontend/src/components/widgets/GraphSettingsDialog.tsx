/**
 * ふつうのグラフ・複数のグラフの設定ダイアログ（⚙。Ambient の「チャート設定」のように、ラベルつきの項目を見出しで分けて 1 つに並べる。
 * モック: Artifact「グラフ表示の新しい案」、2026-12-22 承認）。
 *
 * - 見出し: 基本 / データ / 縦軸の範囲 / 見た目（しきい値は、センサーが 1 つのときだけ）
 * - 入力は下書き（lib/graph-settings.ts の SettingsDraft）に持ち、「設定を変更」で、変えた項目だけを保存する。
 *   「キャンセル」・× ・Esc は、変更を捨てて閉じる。保存の前に、縦軸の範囲などの入力を確かめる（draftProblem）
 * - 今の設定画面（編集モードの設定パネル）の項目は、すべてここにも並べる。名前だけ新しくした
 *   （グラフの形・線の形・積み上げ → グラフの種類、区間の値 → 集計、ツールチップ → マウスで値を表示、など）
 * - センサーの追加・削除・並べ替えは、編集モードの設定パネルで行う（ここでは、センサーごとの 表示・名前・縦軸・色 を選ぶ）
 * - ウィジェットの枠（グリッド）の中から呼ばれても画面全体に出るよう、document.body へ portal する。キーボードは ConfirmDialog と同じ
 *   （開いたら最初の入力にフォーカス、Esc でキャンセル、Tab は中で循環、閉じたら元の場所へフォーカスを戻す）
 *
 * - 上部に、操作（全画面・表・CSV・リンク。actions）を並べる。onSave が無い（壁掛けの画面表示）ときは、操作だけを出す
 *
 * 【誰が使うか】SensorGraphWidget・MultiSensorComparisonWidget（見出し帯の ⚙ から）。
 * 【引数（props）】widget = このウィジェット、sensors = センサー一覧（名前・単位）、
 * onSave = 保存する設定の差分を受ける（保存できたら成功。失敗したら例外にする。無ければ設定の項目を出さない）、
 * actions = 上部に出す操作、onClose = 閉じる。
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { GRAPH_COLORS, type Aggregation, type LegendPosition, type ThresholdMode } from "../../lib/graph-config";
import {
  GRAPH_KINDS,
  buildSettingsPatch,
  draftProblem,
  makeDraft,
  type SettingsDraft,
} from "../../lib/graph-settings";
import { AXIS_NAME_MAX_LENGTH, graphAxisTitles } from "./graph-parts";
import type { Sensor, Widget, WidgetConfig } from "../../types";
import { graphPreview, type Preview } from "../../lib/widget-preview";
import { PreviewTip } from "../editor/PreviewTip";

const RANGE_CHOICES = [
  { value: 0, label: "全体に合わせる" },
  { value: 1, label: "1時間" },
  { value: 6, label: "6時間" },
  { value: 24, label: "24時間" },
] as const;
const AGGREGATION_CHOICES: ReadonlyArray<{ value: Aggregation; label: string }> = [
  { value: "avg", label: "平均" },
  { value: "max", label: "最大" },
  { value: "min", label: "最小" },
  { value: "sum", label: "合計" },
];
const SUM_MINUTES_CHOICES = [
  { value: 1, label: "1分" },
  { value: 5, label: "5分" },
  { value: 10, label: "10分" },
  { value: 60, label: "1時間" },
] as const;
const REFRESH_CHOICES = [
  { value: 10, label: "10秒" },
  { value: 30, label: "30秒" },
  { value: 60, label: "1分" },
  { value: 300, label: "5分" },
] as const;
const THRESHOLD_CHOICES: ReadonlyArray<{ value: ThresholdMode; label: string }> = [
  { value: "off", label: "なし" },
  { value: "line", label: "線" },
  { value: "area", label: "帯" },
  { value: "both", label: "両方" },
];

const INPUT = "h-9 rounded border border-gray-300 bg-white px-2 text-sm text-gray-900";

/** 見出しと、その中の項目をまとめる枠 */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="border-0 border-b border-gray-200 px-4 pb-2 pt-3">
      <legend className="mb-1 text-[15px] font-bold text-gray-900">{title}</legend>
      {children}
    </fieldset>
  );
}

/** ラベルと入力を横に並べる 1 行。help は、入力の下に出す短い説明 */
function Row({ label, htmlFor, help, children }: { label: string; htmlFor?: string; help?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 items-center gap-x-3 gap-y-1 py-1.5 sm:grid-cols-[9.5rem_1fr]">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-sm font-bold text-gray-800">
          {label}
        </label>
      ) : (
        <span className="text-sm font-bold text-gray-800">{label}</span>
      )}
      <div className="min-w-0">{children}</div>
      {help && <p className="text-xs text-gray-500 sm:col-start-2">{help}</p>}
    </div>
  );
}

/** 選択肢をボタンのように並べるラジオ（キーボードの矢印で選べる） */
function Choice<T extends string | number>({
  name,
  value,
  options,
  onChange,
  label,
}: {
  name: string;
  value: T;
  /** preview があると、マウスを合わせたときに見本の吹き出しを出す */
  options: ReadonlyArray<{ value: T; label: string; preview?: Preview }>;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((option) => {
        const choice = (
          <label
            key={String(option.value)}
            className={`relative inline-flex cursor-pointer items-center rounded border border-gray-300 ${option.preview ? "min-h-7 px-2 text-xs" : "min-h-9 px-3 text-sm"} text-gray-800 has-[:checked]:border-gray-900 has-[:checked]:bg-gray-900 has-[:checked]:text-white has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-orange-500`}
          >
            <input
              type="radio"
              name={name}
              value={String(option.value)}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
              className="absolute opacity-0"
            />
            {option.label}
          </label>
        );
        if (!option.preview) return choice;
        return (
          <PreviewTip key={String(option.value)} preview={option.preview}>
            {choice}
          </PreviewTip>
        );
      })}
    </div>
  );
}

function Check({ id, checked, onChange, children }: { id: string; checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <label htmlFor={id} className="flex min-h-9 items-center gap-2 text-sm text-gray-800">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-[18px] w-[18px]" />
      {children}
    </label>
  );
}

export function GraphSettingsDialog({
  widget,
  sensors,
  onSave,
  actions,
  onClose,
}: {
  widget: Widget;
  sensors: ReadonlyArray<Pick<Sensor, "id" | "name" | "unit">> | undefined;
  onSave?: (patch: Partial<WidgetConfig>) => Promise<unknown> | void;
  actions?: ReactNode;
  onClose: () => void;
}) {
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const titleId = id("title");
  const dialogRef = useRef<HTMLDivElement>(null);
  const backdropPressedRef = useRef(false);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const sensorList = useMemo(() => sensors ?? [], [sensors]);
  const base = useMemo(() => makeDraft(widget, sensorList), [widget, sensorList]);
  const sensorNames = useMemo(() => Object.fromEntries(sensorList.map((s) => [s.id, s.name])), [sensorList]);
  const [draft, setDraft] = useState<SettingsDraft>(base);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const set = <K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setSeries = (sensorId: string, change: Partial<SettingsDraft["series"][number]>) =>
    setDraft((d) => ({ ...d, series: d.series.map((s) => (s.id === sensorId ? { ...s, ...change } : s)) }));

  const multiple = draft.series.length > 1;
  const visibleCount = draft.series.filter((s) => s.visible).length;
  const problem = draftProblem(draft);
  const patch = buildSettingsPatch(base, draft, sensorNames);
  // 縦軸の名前の欄に薄く出す「自動の名前」は、今の下書き（表示するセンサー・左右・目盛り）で決める
  const axisTitles = graphAxisTitles({ ...widget, config: { ...widget.config, ...patch } }, sensorList);
  const isArea = draft.kind === "area" || draft.kind === "areaStack" || draft.kind === "areaPercent";
  const kindChoices = GRAPH_KINDS.filter((kind) => multiple || !kind.stacked);

  // 開いたら最初の入力へフォーカスし、閉じたら元の場所へ戻す
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    (firstFieldRef.current ?? closeButtonRef.current)?.focus();
    return () => previous?.focus?.();
  }, []);

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab") return;
    // ダイアログの中の、操作できるものだけで、Tab を循環させる
    const focusable = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled])") ?? [],
    ).filter((el) => el.getAttribute("type") !== "radio" || (el as HTMLInputElement).checked || !dialogRef.current?.querySelector(`input[name="${el.getAttribute("name")}"]:checked`));
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !dialogRef.current?.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !dialogRef.current?.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  };

  const save = async () => {
    if (!onSave || problem || saving) return;
    if (Object.keys(patch).length === 0) {
      onClose();
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(patch);
      onClose();
    } catch {
      setSaveError("保存できませんでした。もう一度お試しください。");
      setSaving(false);
    }
  };

  const colorChoices = (current: string) => (GRAPH_COLORS.includes(current) ? GRAPH_COLORS : [...GRAPH_COLORS, current]);

  return createPortal(
    // 外側（暗い所）を押して離したときも閉じる（モックと同じ）。中で押して外で離した（文字の選択など）ときは閉じない
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events -- 背景のクリックは補助の操作（キーボードは Esc・キャンセルで閉じられる）
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3"
      onMouseDown={(e) => {
        backdropPressedRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && backdropPressedRef.current) onClose();
      }}
    >
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- ダイアログの Esc・Tab は、中の入力から伝わるキー入力をここで受ける標準的な作り方 */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        // 見出しなどを押してもフォーカスがダイアログの中に残るようにする（Esc が、後ろの全画面まで閉じないように）
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg bg-white shadow-xl"
      >
        <div className="flex items-center border-b border-gray-200 bg-gray-50 px-4 py-3">
          <h2 id={titleId} className="flex-1 text-[17px] font-bold text-gray-900">
            {onSave ? "チャート設定" : "グラフの操作"}
          </h2>
          <button ref={closeButtonRef} type="button" onClick={onClose} aria-label={onSave ? "閉じる（変更を捨てる）" : "閉じる"} className="h-9 w-9 rounded text-xl text-gray-600 hover:bg-gray-200">
            ×
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {actions}
          {onSave && (
          <>
          <Group title="基本">
            <Row label="グラフ名" htmlFor={id("name")} help="見出し帯に出る名前です。空欄ならセンサーの名前を出します。">
              <input ref={firstFieldRef} id={id("name")} type="text" maxLength={40} value={draft.title} onChange={(e) => set("title", e.target.value)} className={`${INPUT} w-full`} />
            </Row>
            <Row label="グラフの種類" help="線の形（なめらか・直線・階段）と、積み上げも、ここで選びます。">
              <Choice
                name={id("kind")}
                label="グラフの種類"
                value={draft.kind}
                options={kindChoices.map((kind) => ({ value: kind.value, label: kind.label, preview: graphPreview(kind.value, kind.label) }))}
                onChange={(v) => set("kind", v)}
              />
            </Row>
            <Row label="表示期間の既定" htmlFor={id("range")} help={
              draft.independentTime
                ? "このグラフを開いたときの期間です（保存されます）。上の帯で期間を操作したあとは、その期間になります。このグラフで変えた期間は保存されません。"
                : "このグラフを開いたときの期間です（保存されます）。上の帯やグラフで期間を操作したあとは、その期間になります。"
            }>
              <select id={id("range")} value={draft.rangeHours} onChange={(e) => set("rangeHours", Number(e.target.value))} className={`${INPUT} w-full`}>
                {RANGE_CHOICES.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </select>
            </Row>
            <Row label="時間の同期" help="チェックすると、このグラフの ◀ ▶・期間の選択・ドラッグは、このグラフだけに効きます。上の帯の操作には合わせます。">
              <Check id={id("independent")} checked={draft.independentTime} onChange={(v) => set("independentTime", v)}>
                時間を他のグラフと同期しない
              </Check>
            </Row>
            <Row label="集計" help="グラフは、期間を細かい区間に分けて描きます。最大や最小を選ぶと、一瞬の山や谷を見逃しにくくなります。合計は、個数を数えるセンサー向けです。">
              <Choice name={id("agg")} label="集計（区間の値）" value={draft.aggregation} options={AGGREGATION_CHOICES} onChange={(v) => set("aggregation", v)} />
            </Row>
            {draft.aggregation === "sum" && (
              <Row label="合計する区間" help="この長さごとの合計を描きます。期間が長くて区間が多すぎるときは、区間を広げます。">
                <Choice name={id("sum")} label="合計する区間" value={draft.sumMinutes} options={SUM_MINUTES_CHOICES} onChange={(v) => set("sumMinutes", v)} />
              </Row>
            )}
            <Row label="更新の間隔" help="自動で取り直す間隔です。長くすると、横軸の動きも遅くなります。">
              <Choice name={id("refresh")} label="更新の間隔" value={draft.refreshSeconds} options={REFRESH_CHOICES} onChange={(v) => set("refreshSeconds", v)} />
            </Row>
          </Group>

          <Group title="データ">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[30rem] border-collapse text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-500">
                    <th className="px-1.5 py-1 font-bold">表示</th>
                    <th className="px-1.5 py-1 font-bold">データ</th>
                    <th className="px-1.5 py-1 font-bold">凡例の名前</th>
                    {multiple && <th className="px-1.5 py-1 font-bold">縦軸</th>}
                    <th className="px-1.5 py-1 font-bold">色</th>
                  </tr>
                </thead>
                <tbody>
                  {draft.series.map((series) => {
                    const sensor = sensorList.find((s) => s.id === series.id);
                    const name = sensor?.name ?? series.id;
                    return (
                      <tr key={series.id} className="border-t border-gray-200">
                        <td className="px-1.5 py-1.5">
                          <input
                            type="checkbox"
                            aria-label={`${name}を表示`}
                            checked={series.visible}
                            // 全部は隠せない（1 つは残す）
                            disabled={series.visible && visibleCount <= 1}
                            onChange={(e) => setSeries(series.id, { visible: e.target.checked })}
                            className="h-[18px] w-[18px]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5 text-gray-800">
                          {name}
                          {sensor?.unit ? `（${sensor.unit}）` : ""}
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            aria-label={`${name}の凡例の名前`}
                            placeholder={name}
                            maxLength={40}
                            value={series.name}
                            onChange={(e) => setSeries(series.id, { name: e.target.value })}
                            className={`${INPUT} w-full min-w-[7rem]`}
                          />
                        </td>
                        {multiple && (
                          <td className="px-1.5 py-1.5">
                            <select
                              aria-label={`${name}の縦軸`}
                              value={series.side}
                              onChange={(e) => setSeries(series.id, { side: e.target.value as "left" | "right" })}
                              className={`${INPUT} w-16`}
                            >
                              <option value="left">左</option>
                              <option value="right">右</option>
                            </select>
                          </td>
                        )}
                        <td className="px-1.5 py-1.5">
                          <div role="radiogroup" aria-label={`${name}の色`} className="flex flex-wrap gap-1.5">
                            {colorChoices(series.color).map((color) => (
                              <label
                                key={color}
                                className="relative block h-[26px] w-[26px] cursor-pointer rounded-full border-2 border-transparent has-[:checked]:border-gray-900 has-[:checked]:shadow-[inset_0_0_0_2px_white] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-orange-500"
                                style={{ background: color }}
                              >
                                <input
                                  type="radio"
                                  name={id(`color-${series.id}`)}
                                  value={color}
                                  aria-label={color}
                                  checked={series.color === color}
                                  onChange={() => setSeries(series.id, { color })}
                                  className="absolute opacity-0"
                                />
                              </label>
                            ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {multiple && <p className="pb-1.5 text-xs text-gray-500">縦軸に「右」を選ぶと、グラフの右側にも軸の名前が出ます（単位が違うデータを、左右に分けて見られます）。</p>}
          </Group>

          <Group title="縦軸の範囲">
            <Row label={axisTitles.autoRight ? "左の軸の名前" : "軸の名前"} htmlFor={id("axisNameLeft")} help="グラフの端に縦書きで出る名前です。空欄は自動です。入力した文字がそのまま出ます（単位も必要なら書いてください）。">
              <input id={id("axisNameLeft")} type="text" maxLength={AXIS_NAME_MAX_LENGTH} placeholder={axisTitles.autoLeft} value={draft.axisNameLeft} onChange={(e) => set("axisNameLeft", e.target.value)} className={`${INPUT} w-full`} />
            </Row>
            {axisTitles.autoRight && (
              <Row label="右の軸の名前" htmlFor={id("axisNameRight")}>
                <input id={id("axisNameRight")} type="text" maxLength={AXIS_NAME_MAX_LENGTH} placeholder={axisTitles.autoRight} value={draft.axisNameRight} onChange={(e) => set("axisNameRight", e.target.value)} className={`${INPUT} w-full`} />
              </Row>
            )}
            <Row label={multiple ? "左の縦軸" : "縦軸"} help="空欄は「自動」です。">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 text-sm text-gray-800">
                  最小
                  <input type="text" inputMode="decimal" aria-label="左の縦軸の最小" placeholder="自動" value={draft.yMin} onChange={(e) => set("yMin", e.target.value)} className={`${INPUT} w-28`} />
                </label>
                <label className="flex items-center gap-1.5 text-sm text-gray-800">
                  最大
                  <input type="text" inputMode="decimal" aria-label="左の縦軸の最大" placeholder="自動" value={draft.yMax} onChange={(e) => set("yMax", e.target.value)} className={`${INPUT} w-28`} />
                </label>
              </div>
            </Row>
            {multiple && (
              <>
                <Row label="右の縦軸" help="右の軸に載せたデータがあるときに使います。空欄は「自動」です。">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1.5 text-sm text-gray-800">
                      最小
                      <input type="text" inputMode="decimal" aria-label="右の縦軸の最小" placeholder="自動" value={draft.yRightMin} onChange={(e) => set("yRightMin", e.target.value)} className={`${INPUT} w-28`} />
                    </label>
                    <label className="flex items-center gap-1.5 text-sm text-gray-800">
                      最大
                      <input type="text" inputMode="decimal" aria-label="右の縦軸の最大" placeholder="自動" value={draft.yRightMax} onChange={(e) => set("yRightMax", e.target.value)} className={`${INPUT} w-28`} />
                    </label>
                  </div>
                </Row>
                <Row label="縦軸の目盛り" help="単位の違うデータを同じ高さで比べるときは「0〜100%」を選びます。">
                  <Choice
                    name={id("axisMode")}
                    label="縦軸の目盛り"
                    value={draft.axisMode}
                    options={[
                      { value: "shared", label: "実際の値" },
                      { value: "normalized", label: "0〜100%" },
                    ]}
                    onChange={(v) => set("axisMode", v)}
                  />
                </Row>
                {draft.axisMode === "shared" && (
                  <Row label="軸の単位" help="自動の軸の名前に付ける単位です。空欄なら、軸に載るデータの単位を出します。軸の名前を入力したときは使いません。">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-1.5 text-sm text-gray-800">
                        左
                        <input type="text" aria-label="左の軸の単位" placeholder="自動" maxLength={12} value={draft.axisUnitLeft} onChange={(e) => set("axisUnitLeft", e.target.value)} className={`${INPUT} w-24`} />
                      </label>
                      <label className="flex items-center gap-1.5 text-sm text-gray-800">
                        右
                        <input type="text" aria-label="右の軸の単位" placeholder="自動" maxLength={12} value={draft.axisUnitRight} onChange={(e) => set("axisUnitRight", e.target.value)} className={`${INPUT} w-24`} />
                      </label>
                    </div>
                  </Row>
                )}
              </>
            )}
          </Group>

          <Group title="見た目">
            <Row label="目盛りの線">
              <Check id={id("grid")} checked={draft.showGrid} onChange={(v) => set("showGrid", v)}>
                表示する
              </Check>
              <Check id={id("reverse")} checked={draft.yReverse} onChange={(v) => set("yReverse", v)}>
                縦軸を上下逆にする（上が小さい値）
              </Check>
            </Row>
            <Row label="点">
              <Check id={id("points")} checked={draft.showPoints} onChange={(v) => set("showPoints", v)}>
                データの点を表示する
              </Check>
            </Row>
            <Row label="線の太さ" htmlFor={id("width")}>
              <span className="inline-flex items-center gap-1.5 text-sm text-gray-800">
                <input
                  id={id("width")}
                  type="number"
                  min={0.5}
                  max={6}
                  step={0.5}
                  value={draft.lineWidth}
                  onChange={(e) => set("lineWidth", Math.min(6, Math.max(0.5, Number(e.target.value) || 0.5)))}
                  className={`${INPUT} w-20`}
                />
                px
              </span>
            </Row>
            {isArea && (
              <Row label="塗りの濃さ" htmlFor={id("fill")}>
                <span className="inline-flex items-center gap-1.5 text-sm text-gray-800">
                  <input
                    id={id("fill")}
                    type="number"
                    min={0}
                    max={100}
                    step={10}
                    value={draft.fillPercent}
                    onChange={(e) => set("fillPercent", Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                    className={`${INPUT} w-20`}
                  />
                  %
                </span>
              </Row>
            )}
            <Row label="凡例" help="グラフの下の中央に、短い線と名前を出します。">
              <Choice
                name={id("legend")}
                label="凡例"
                value={draft.legendPosition}
                options={[
                  { value: "bottom" as LegendPosition, label: "下に表示" },
                  ...(multiple ? [{ value: "right" as LegendPosition, label: "右に表示" }] : []),
                  { value: "off" as LegendPosition, label: "表示しない" },
                ]}
                onChange={(v) => set("legendPosition", v)}
              />
            </Row>
            {multiple && (
              <Row label="凡例の表">
                <Check id={id("legendTable")} checked={draft.showLegendTable} onChange={(v) => set("showLegendTable", v)}>
                  センサーごとの名前と値の表を、グラフの下に出す
                </Check>
              </Row>
            )}
            <Row label="マウスで値を表示">
              <Check id={id("tooltip")} checked={draft.showTooltip} onChange={(v) => set("showTooltip", v)}>
                重ねた点の横に、値と時刻を出す
              </Check>
            </Row>
            {!multiple && (
              <Row label="警報のしきい値" help="軽故障・重故障のしきい値を、線や色の帯で重ねます。">
                <Choice name={id("threshold")} label="警報のしきい値の表示" value={draft.thresholdMode} options={THRESHOLD_CHOICES} onChange={(v) => set("thresholdMode", v)} />
              </Row>
            )}
          </Group>
          </>
          )}
        </div>

        {onSave && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-200 bg-white px-4 py-3">
          {(problem || saveError) && (
            <p role="alert" className="mr-auto text-sm text-red-600">
              {problem ?? saveError}
            </p>
          )}
          <button type="button" onClick={onClose} className="min-h-11 rounded border border-gray-300 px-5 text-[15px] text-gray-700 hover:bg-gray-50">
            キャンセル
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={problem !== null || saving}
            className="min-h-11 rounded bg-blue-600 px-5 text-[15px] font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            設定を変更
          </button>
        </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
