/**
 * 左右に動かす切り替え（見る／直す／壁掛け、明るさ、オン・オフなど）。押しても、指でなぞっても選べる。
 *
 * 【誰が使うか】2〜4 個から 1 つ選ぶ所。
 * 【引数（props）】label=名前、options=選択肢、value=今の値、onChange=選んだとき。
 */
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { clamp } from "../../lib/grab/numbers";
import { trackPointer, type Point } from "../../lib/grab/pointer";

export function SlideSwitch<Value extends string | number | boolean>({
  label,
  options,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  options: readonly { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
  disabled?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const current = options.findIndex((option) => option.value === value);
  const shown = draft ?? current;

  const choose = (index: number) => {
    if (!disabled && options[index] && options[index].value !== value) onChange(options[index].value);
  };
  const indexAt = (point: Point) => {
    const box = rootRef.current?.getBoundingClientRect();
    if (!box?.width) return current;
    return clamp(Math.floor(((point.x - box.left) / box.width) * options.length), 0, options.length - 1);
  };
  const onPointerDown = (event: PointerEvent) => {
    if (disabled) return;
    trackPointer(event, {
      onMove: ({ point }) => setDraft(indexAt(point)),
      onEnd: ({ point, moved }) => {
        setDraft(null);
        if (moved) choose(indexAt(point));
      },
      onCancel: () => setDraft(null),
    });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = clamp(current + step, 0, options.length - 1);
    choose(next);
    rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div
      ref={rootRef}
      role="radiogroup"
      tabIndex={-1}
      aria-label={label}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      className={`inline-grid min-h-12 select-none auto-cols-fr grid-flow-col rounded-full bg-gray-200 p-1 ${disabled ? "opacity-50" : ""}`}
      style={{ touchAction: "pan-y" }}
    >
      {options.map((option, index) => (
        <button
          key={String(option.value)}
          type="button"
          role="radio"
          aria-checked={index === current}
          tabIndex={index === Math.max(0, current) ? 0 : -1}
          disabled={disabled}
          onClick={() => choose(index)}
          className={`cursor-grab rounded-full px-3 text-sm font-semibold ${index === shown ? "bg-blue-600 text-white shadow" : "text-gray-700"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
