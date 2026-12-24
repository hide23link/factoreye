/**
 * 「右へ引くと実行」の帯（保存して再起動、取り込みなど、うっかり押しを防ぐ操作）。
 * 丸を右端（85%）まで引くと onConfirm。押しただけでは実行しない。キーボードは Enter・Space。
 *
 * 【誰が使うか】確認の小窓の代わりに、重い操作を確定する画面。
 * 【引数（props）】label=帯の文字（ボタンの名前にもなる）、onConfirm、disabled。
 */
import { useId, useRef, useState } from "react";

import { clamp } from "../../lib/grab/numbers";
import type { Point } from "../../lib/grab/pointer";
import { useKnobDrag } from "../../lib/grab/use-knob-drag";

const KNOB = 48;
const DONE = 0.85;

export function PullConfirm({ label, onConfirm, disabled = false }: { label: string; onConfirm: () => void; disabled?: boolean }) {
  const trackRef = useRef<HTMLButtonElement>(null);
  const [progress, setProgress] = useState(0);
  const helpId = useId();

  const progressAt = (point: Point) => {
    const box = trackRef.current?.getBoundingClientRect();
    if (!box) return 0;
    return clamp((point.x - box.left - KNOB / 2) / Math.max(1, box.width - KNOB), 0, 1);
  };
  const drag = useKnobDrag({
    onMove: (point) => setProgress(progressAt(point)),
    onEnd: (point) => {
      setProgress(0);
      if (progressAt(point) > DONE) onConfirm();
    },
    onCancel: () => setProgress(0),
  });

  return (
    <>
      <button
        ref={trackRef}
        type="button"
        disabled={disabled}
        aria-describedby={helpId}
        // detail が 0 の click は、キーボードや読み上げソフトから。マウスや指で押しただけでは実行しない
        onClick={(event) => event.detail === 0 && onConfirm()}
        className="relative flex min-h-[3.375rem] w-full items-center justify-center rounded-full border border-blue-600 bg-blue-50 pl-14 pr-3 text-sm font-bold text-blue-700 disabled:opacity-50"
      >
        <span
          ref={disabled ? undefined : drag.ref}
          onPointerDown={disabled ? undefined : drag.onPointerDown}
          aria-hidden="true"
          data-testid="pull-knob"
          className="absolute top-0.5 flex h-12 w-12 cursor-grab touch-none select-none items-center justify-center rounded-full bg-blue-600 text-xl text-white"
          style={{ left: `calc(${progress * 100}% - ${progress * KNOB}px + 2px)` }}
        >
          »
        </span>
        {label}
      </button>
      <span id={helpId} className="sr-only">
        丸を右へ引くと実行します。キーボードは Enter。
      </span>
    </>
  );
}
