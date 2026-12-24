/**
 * 「ラインの設定」の窓の中の「直と休憩」。工場の直（1〜4 個）の名前・開始・終了と、直ごとの休憩を入力する。
 *
 * 【誰が使うか】LineSettingsDialog.tsx。【引数（props）】shifts = 下書きの直、onChange = 直した下書きを返す先。
 */
import { useState } from "react";

import { MAX_SHIFTS, formatBreaks, freeShift, parseBreaks, shiftProblem } from "../../lib/shifts";
import type { Shift } from "../../types";

const INPUT = "min-h-10 w-full min-w-0 rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-gray-800 sm:min-h-8";
const BUTTON = "min-h-10 rounded-md border border-gray-300 px-2.5 py-1 text-sm hover:bg-gray-50 disabled:opacity-40 sm:min-h-8";
const LABEL = "flex min-w-0 flex-col gap-0.5 text-xs text-gray-500";

export function ShiftFields({ shifts, onChange }: { shifts: Shift[]; onChange: (shifts: Shift[]) => void }) {
  const added = shifts.length < MAX_SHIFTS ? freeShift(shifts) : null;
  const problem = shiftProblem(shifts);
  return (
    <fieldset className="mt-3 min-w-0 rounded-lg border border-gray-200 p-2">
      <legend className="px-1 text-xs font-bold text-gray-500">直と休憩（全ライン共通・最大 {MAX_SHIFTS} 直）</legend>
      <p className="text-xs text-gray-500">時刻は日本時間です。終了が開始より前なら、翌日までの直になります。休憩と直の外の時間は、停止に数えません。</p>
      {shifts.map((shift, i) => (
        // 直には ID が無い。数が変わったら作り直して、入力途中の文字を別の直に残さない
        <ShiftRow
          key={`${shifts.length}-${i}`}
          number={i + 1}
          shift={shift}
          onChange={(next) => onChange(shifts.map((s, j) => (j === i ? next : s)))}
          onRemove={shifts.length > 1 ? () => onChange(shifts.filter((_, j) => j !== i)) : null}
        />
      ))}
      {problem && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {problem}
        </p>
      )}
      <button type="button" className={`${BUTTON} mt-2 border-dashed`} disabled={!added} onClick={() => added && onChange([...shifts, added])}>
        ＋ 直を追加
      </button>
    </fieldset>
  );
}

function ShiftRow({ number, shift, onChange, onRemove }: { number: number; shift: Shift; onChange: (shift: Shift) => void; onRemove: (() => void) | null }) {
  const field = (label: string, key: "name" | "start" | "end", type: "text" | "time") => (
    <label className={LABEL}>
      {label}
      {/* 時刻の欄を消している途中の空の値は、入れない */}
      <input aria-label={`直${number}の${label}`} type={type} maxLength={12} className={INPUT} value={shift[key]} onChange={(e) => (type === "text" || e.target.value) && onChange({ ...shift, [key]: e.target.value })} />
    </label>
  );
  return (
    <div className="mt-2 border-t border-dashed border-gray-200 pt-2">
      <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 md:grid-cols-3">
        <div className="min-w-0 min-[360px]:col-span-2 md:col-span-1">{field("名前", "name", "text")}</div>
        {field("開始", "start", "time")}
        {field("終了", "end", "time")}
        <div className="min-w-0 min-[360px]:col-span-2 md:col-span-3">
          <BreaksField number={number} breaks={shift.breaks} onChange={(breaks) => onChange({ ...shift, breaks })} />
        </div>
      </div>
      <button type="button" className={`${BUTTON} mt-1.5 text-red-600`} disabled={!onRemove} onClick={() => onRemove?.()} aria-label={`直${number}を削除`}>
        直を削除
      </button>
    </div>
  );
}

function BreaksField({ number, breaks, onChange }: { number: number; breaks: Shift["breaks"]; onChange: (breaks: Shift["breaks"]) => void }) {
  // 入力中の文字。読める形になった分だけ下書きに入れる（「保存」を直接押しても、入力が残るように）
  const [text, setText] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const input = (value: string) => {
    setText(value);
    setWrong(false);
    const parsed = parseBreaks(value);
    if (parsed) onChange(parsed);
  };
  // 読めない文字は残して知らせる（前の内容に黙って戻すと、そのまま保存してしまう）
  const invalid = text !== null && parseBreaks(text) === null;
  const finish = () => {
    setWrong(invalid);
    if (!invalid) setText(null);
  };
  return (
    <label className={LABEL}>
      休憩（複数はカンマ区切り）
      <input aria-label={`直${number}の休憩`} aria-invalid={invalid} className={INPUT} placeholder="12:00-13:00, 15:00-15:10" value={text ?? formatBreaks(breaks)} onChange={(e) => input(e.target.value)} onBlur={finish} />
      {wrong && (
        <span role="alert" className="text-red-700">
          休憩は 12:00-13:00 の形で入れてください
        </span>
      )}
    </label>
  );
}
