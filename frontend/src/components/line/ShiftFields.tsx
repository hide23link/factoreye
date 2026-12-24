/**
 * 「ラインの設定」の窓の中の「勤務時間と休憩」。直ごとに 1 本の帯を出し、青い帯（直）と灰色の帯（休憩）をつかんで動かす。
 * 丸いつまみは始まりと終わり（押すと時刻を入力）。「新しい直」「休憩」の札を置くと増える。
 *
 * 【誰が使うか】LineSettingsDialog.tsx。
 * 【引数（props）】shifts = 下書きの直、onChange = 直した下書きを返す先。
 */
import { useDropTarget } from "../../lib/grab/use-drop-target";
import { MAX_BREAKS, MAX_SHIFTS, freeShift, shiftProblem } from "../../lib/shifts";
import type { Shift } from "../../types";
import { Chip } from "../grab/Chip";
import { Dial } from "../grab/Dial";
import { Rail } from "../grab/Rail";
import { useTextPopup } from "../grab/TextPopup";
import { DAY_MINUTES, atOrAfter, breakSpan, clockOf, formatAxis, minutesOf, moveShift, parseClock, shiftSpan } from "./shift-edit";
import { pointOf } from "./tap-point";

const STEP = 5;
const MORNING = 300;

export function ShiftFields({ shifts, onChange }: { shifts: Shift[]; onChange: (shifts: Shift[]) => void }) {
  const added = shifts.length < MAX_SHIFTS ? freeShift(shifts) : null;
  const problem = shiftProblem(shifts);
  const drop = useDropTarget({
    accepts: (payload) => payload.kind === "new-shift" && (added ? true : `直は ${MAX_SHIFTS} つまで、空いている時間にだけ足せます`),
    onDrop: () => added && onChange([...shifts, added]),
  });
  return (
    <section aria-label="勤務時間と休憩" {...drop.props} className={`mt-3 min-w-0 rounded-xl border border-gray-200 p-2 ${drop.className}`}>
      <h3 className="text-sm font-bold text-gray-900">勤務時間と休憩（全部のラインで共通・最大 {MAX_SHIFTS} 直）</h3>
      <p className="text-xs text-gray-500">時刻は日本時間です。終了が開始より前なら、翌日までの直になります。休憩と直の外の時間は、停止に数えません。</p>
      {shifts.map((shift, i) => (
        // 直には ID が無い。数が変わったら作り直して、入力途中の文字を別の直に残さない
        <ShiftRow
          key={`${shifts.length}-${i}`}
          number={i + 1}
          shift={shift}
          onChange={(next) => onChange(shifts.map((s, j) => (j === i ? next : s)))}
          onRemove={shifts.length > 1 ? () => onChange(shifts.filter((_, j) => j !== i)) : undefined}
        />
      ))}
      {problem && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {problem}
        </p>
      )}
    </section>
  );
}

interface RowProps {
  number: number;
  shift: Shift;
  onChange: (shift: Shift) => void;
  onRemove?: () => void;
}

/** 直の名前の札。押すと名前、下へ運ぶと削除 */
function ShiftName({ number, shift, onChange, onRemove }: RowProps) {
  const { ask, popup } = useTextPopup();
  return (
    <div data-grab-own>
      <Chip
        attached
        payload={{ kind: "shift", id: String(number), label: shift.name || "（名前なし）" }}
        sub={`${formatAxis(shiftSpan(shift).from)}〜${formatAxis(shiftSpan(shift).to)}`}
        onRemove={onRemove}
        onTap={(event) => ask({ label: `直${number}の名前`, value: shift.name, point: pointOf(event), onDone: (name) => onChange({ ...shift, name: name.slice(0, 12) }) })}
      />
      {popup}
    </div>
  );
}

function ShiftRail({ shift, onChange }: RowProps) {
  const { from, to } = shiftSpan(shift);
  const min = from < MORNING ? 0 : MORNING;
  // 夜勤が右端で止まらないように、終わりの先を 6 時間あける
  const max = Math.max(min + DAY_MINUTES, Math.ceil(to / 60) * 60 + 360);
  const edge = (label: string, value: number, low: number, commit: (clock: string) => void) => ({
    id: label,
    label,
    caption: formatAxis(value),
    value,
    min: low,
    max: low + DAY_MINUTES - 1,
    parse: (text: string) => {
      const typed = parseClock(text);
      return typed === undefined ? undefined : atOrAfter(typed, low);
    },
    toInput: formatAxis,
    onChange: (next: number) => commit(clockOf(next)),
  });
  const restBars = shift.breaks.map((rest, i) => {
    const span = breakSpan(shift, rest);
    return {
      id: `rest-${i}`,
      label: "休憩",
      tone: "off" as const,
      ...span,
      onChange: (next: number) => {
        const moved = { start: clockOf(next), end: clockOf(next + span.to - span.from) };
        onChange({ ...shift, breaks: shift.breaks.map((other, j) => (j === i ? moved : other)) });
      },
      onRemove: () => onChange({ ...shift, breaks: shift.breaks.filter((_, j) => j !== i) }),
    };
  });
  return (
    <Rail
      label={`${shift.name}の帯`}
      min={min}
      max={max}
      step={STEP}
      format={formatAxis}
      bars={[{ id: "shift", label: shift.name, labelStart: true, from, to, onChange: (next) => onChange(moveShift(shift, next - from)) }, ...restBars]}
      knobs={[edge("開始", from, to - DAY_MINUTES, (start) => onChange({ ...shift, start })), edge("終了", to, from + 1, (end) => onChange({ ...shift, end }))]}
      marks={[0, 1, 2, 3, 4].map((n) => ({ value: min + n * 360, text: formatAxis(min + n * 360) }))}
    />
  );
}

function BreakDials({ number, shift, index, onChange }: RowProps & { index: number }) {
  const rest = shift.breaks[index];
  const set = (change: Partial<typeof rest>) => {
    const next = { ...rest, ...change };
    // 長さのない休憩は入れない
    if (next.start !== next.end) onChange({ ...shift, breaks: shift.breaks.map((other, j) => (j === index ? next : other)) });
  };
  const remove = () => onChange({ ...shift, breaks: shift.breaks.filter((_, j) => j !== index) });
  const dial = (label: string, key: "start" | "end") => (
    <Dial label={label} value={minutesOf(rest[key])} min={0} max={DAY_MINUTES - 1} step={STEP} format={formatAxis} parse={parseClock} onChange={(v) => v !== null && set({ [key]: clockOf(v) })} />
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      {dial(`休憩${index + 1}の開始`, "start")}
      {dial(`休憩${index + 1}の終了`, "end")}
      <div data-grab-own>
        <Chip attached payload={{ kind: "break", id: `${number}-${index}`, label: `休憩${index + 1}を外す` }} onRemove={remove} onDragOut={remove} onTap={remove} />
      </div>
    </div>
  );
}

function ShiftRow(props: RowProps) {
  const { number, shift, onChange } = props;
  const full = shift.breaks.length >= MAX_BREAKS;
  const drop = useDropTarget({
    accepts: (payload) => payload.kind === "new-break" && (full ? `休憩は ${MAX_BREAKS} つまでです` : true),
    onDrop: () => {
      // 直の中ほどに 30 分の休憩を置く。そのあと帯をつかんで動かす
      const { from, to } = shiftSpan(shift);
      const start = Math.round((from + to) / 2 / 15) * 15;
      onChange({ ...shift, breaks: [...shift.breaks, { start: clockOf(start), end: clockOf(start + 30) }] });
    },
  });
  return (
    <div role="group" aria-label={`直${number}`} {...drop.props} className={`mt-2 rounded-lg border-t border-dashed border-gray-200 pt-2 ${drop.className}`}>
      <ShiftName {...props} />
      <ShiftRail {...props} />
      <div className="mt-3 flex flex-col gap-2">
        {shift.breaks.map((_, i) => (
          <BreakDials key={`${shift.breaks.length}-${i}`} {...props} index={i} />
        ))}
      </div>
    </div>
  );
}
