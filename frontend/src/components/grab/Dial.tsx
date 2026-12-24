/**
 * 数字の札（Dial）と、選択肢の札（ChoiceDial）。
 *
 * 操作: 縦に動かす／右の ▲▼ を押すと 1 つ増減／ほかの所を押すと数字入力（ChoiceDial は次の選択肢）／矢印キー（PageUp/Down は 10 倍、Home/End は端）／
 * Delete で「未指定」（allowEmpty のとき）。動かしている間は onPreview、離したときに onChange（保存はここで）。
 *
 * 【誰が使うか】部品・号機・ラインなどの設定。
 * 【引数（props）】label・value（null=未指定）・onChange・min・max・step・unit・emptyText（未指定の表示）・
 * allowEmpty（空欄にできる）・startValue（未指定から動かすときの出発点）・inStrip（横に流れる棚の中）。
 */
import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";

import { clamp, parseNumber, snap } from "../../lib/grab/numbers";
import { trackPointer } from "../../lib/grab/pointer";
import { useTextPopup } from "./TextPopup";

/** 縦に何 px 動かすと 1 つ進むか。大きく動かすと、速く進む */
function stepsFor(dy: number, pixels: number, speedUp: boolean): number {
  const count = Math.round(-dy / pixels);
  if (!speedUp || Math.abs(count) <= 12) return count;
  return count * Math.round((Math.abs(count) - 8) / 4);
}

/** 右端の ▲▼ として押せる幅（px） */
const ARROW_WIDTH = 34;

interface ShellProps {
  label: string;
  text: string;
  now: number | undefined;
  min?: number;
  max?: number;
  disabled: boolean;
  inStrip: boolean;
  onDrag: (dy: number) => void;
  onDrop: () => void;
  onCancel: () => void;
  onPress: (event: MouseEvent | KeyboardEvent) => void;
  onKey: (key: string) => boolean;
  children?: ReactNode;
}

function DialShell({ label, text, now, min, max, disabled, inStrip, onDrag, onDrop, onCancel, onPress, onKey, children }: ShellProps) {
  const latest = useRef({ onDrag, onDrop });
  latest.current = { onDrag, onDrop };

  const onPointerDown = (event: PointerEvent) => {
    if (disabled) return;
    trackPointer(event, {
      onMove: ({ dy }) => latest.current.onDrag(dy),
      onEnd: ({ moved }) => moved && latest.current.onDrop(),
      onCancel,
    });
  };

  const onClick = (event: MouseEvent) => {
    if (disabled) return;
    const box = event.currentTarget.getBoundingClientRect();
    // 右の ▲▼ の所を押したら、その向きに 1 つ動かす
    if (box.width > 0 && event.clientX > box.right - ARROW_WIDTH) onKey(event.clientY < box.top + box.height / 2 ? "ArrowUp" : "ArrowDown");
    else onPress(event);
  };

  return (
    <>
      <div
        role="spinbutton"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuenow={now}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuetext={text}
        aria-disabled={disabled || undefined}
        onPointerDown={onPointerDown}
        onClick={onClick}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === "Enter" || event.key === " ") onPress(event);
          else if (!onKey(event.key)) return;
          event.preventDefault();
        }}
        className={`relative inline-grid min-h-[2.875rem] shrink-0 cursor-ns-resize select-none rounded-xl border border-gray-300 bg-white py-0.5 pl-3 pr-8 text-left leading-snug ${disabled ? "opacity-50" : ""}`}
        style={{ touchAction: inStrip ? "pan-x" : "none", WebkitTouchCallout: "none" }}
      >
        <span className="text-xs text-gray-500">{label}</span>
        <span className="font-num text-base font-bold">{text}</span>
        <span aria-hidden="true" className="absolute right-2 top-1/2 -translate-y-1/2 whitespace-pre text-[10px] leading-4 text-blue-600">
          {"▲\n▼"}
        </span>
      </div>
      {children}
    </>
  );
}

export interface DialProps {
  label: string;
  value: number | null;
  /** 保存が順番待ちになる呼び出し側は、その Promise を返す */
  onChange: (value: number | null) => unknown;
  onPreview?: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  emptyText?: string;
  allowEmpty?: boolean;
  startValue?: number;
  disabled?: boolean;
  inStrip?: boolean;
  /** 値の見せ方と、数字の入力欄の読み方（時刻など）。省くと数字 */
  format?: (value: number) => string;
  parse?: (text: string) => number | null | undefined;
}

export function Dial(props: DialProps) {
  const { label, value, onChange, onPreview, min, max, step = 1, unit = "", emptyText = "自動", allowEmpty = false, disabled = false, inStrip = false } = props;
  // 動かしている間の値（undefined=動かしていない）
  const [draft, setDraft] = useState<number | null | undefined>(undefined);
  const { ask, popup } = useTextPopup();
  // 保存を待っている値。onChange が Promise を返すとき（順番待ちの保存）だけ覚え、続けて押してもここから数える。
  // 保存が終われば（失敗しても）捨てて、value に従う
  const [sent, setSent] = useState<number | null | undefined>(undefined);
  const latestSend = useRef(0);
  const current = sent === undefined ? value : sent;
  const shown = draft === undefined ? current : draft;
  const start = current ?? props.startValue ?? min ?? 0;

  const stepped = (from: number, count: number) => clamp(snap(from + count * step, step), min, max);
  const commit = (next: number | null) => {
    if (next === current) return;
    const saving = onChange(next);
    if (!(saving instanceof Promise)) return;
    setSent(next);
    const send = ++latestSend.current;
    void saving.finally(() => send === latestSend.current && setSent(undefined));
  };
  const finish = () => {
    setDraft(undefined);
    if (draft !== undefined) commit(draft);
  };

  const type = (event: MouseEvent | KeyboardEvent) => {
    const box = event.currentTarget.getBoundingClientRect();
    ask({
      label: unit ? `${label}（${unit}）` : label,
      value: current === null ? "" : props.format ? props.format(current) : String(current),
      point: { x: box.left + box.width / 2, y: box.top },
      inputMode: props.parse ? "text" : "decimal",
      onDone: (text) => {
        const typed = (props.parse ?? parseNumber)(text);
        if (typed === null && allowEmpty) commit(null);
        // 手で打った値は、刻みにそろえない（細かい値を入れられるように）
        else if (typeof typed === "number") commit(clamp(typed, min, max));
      },
    });
  };

  const onKey = (key: string): boolean => {
    const counts: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 };
    if (key in counts) commit(current === null ? clamp(start, min, max) : stepped(current, counts[key]));
    else if (key === "Home" && min !== undefined) commit(min);
    else if (key === "End" && max !== undefined) commit(max);
    else if (key === "Delete" && allowEmpty) commit(null);
    else return false;
    return true;
  };

  return (
    <DialShell
      label={label}
      text={shown === null ? emptyText : props.format ? props.format(shown) : `${shown}${unit}`}
      now={shown ?? undefined}
      min={min}
      max={max}
      disabled={disabled}
      inStrip={inStrip}
      onDrag={(dy) => {
        const next = stepped(start, stepsFor(dy, 9, true));
        setDraft(next);
        onPreview?.(next);
      }}
      onDrop={finish}
      onCancel={() => {
        setDraft(undefined);
        onPreview?.(current);
      }}
      onPress={type}
      onKey={onKey}
    >
      {popup}
    </DialShell>
  );
}

export interface ChoiceDialProps<Value> {
  label: string;
  options: readonly { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
  disabled?: boolean;
  inStrip?: boolean;
}

export function ChoiceDial<Value extends string | number | null>({ label, options, value, onChange, disabled = false, inStrip = false }: ChoiceDialProps<Value>) {
  const [draft, setDraft] = useState<number | null>(null);
  const current = Math.max(0, options.findIndex((option) => option.value === value));
  const index = draft ?? current;
  const within = (next: number) => clamp(next, 0, options.length - 1);
  const choose = (next: number) => {
    if (options[next] && options[next].value !== value) onChange(options[next].value);
  };

  return (
    <DialShell
      label={label}
      text={options[index]?.label ?? ""}
      now={index}
      min={0}
      max={options.length - 1}
      disabled={disabled}
      inStrip={inStrip}
      onDrag={(dy) => setDraft(within(current + stepsFor(dy, 26, false)))}
      onDrop={() => {
        setDraft(null);
        if (draft !== null) choose(draft);
      }}
      onCancel={() => setDraft(null)}
      onPress={() => choose((current + 1) % options.length)}
      onKey={(key) => {
        if (key === "ArrowUp" || key === "ArrowRight") choose(within(current + 1));
        else if (key === "ArrowDown" || key === "ArrowLeft") choose(within(current - 1));
        else return false;
        return true;
      }}
    />
  );
}
