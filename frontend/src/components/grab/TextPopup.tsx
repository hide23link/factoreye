/**
 * 押した場所に出る、小さな入力欄（名前や数字を、その場で直す）。
 * Enter か欄の外を押すと確定、Escape で取りやめ。日本語の変換を確定する Enter では閉じない。
 *
 * 【誰が使うか】Dial・Rail（数字の入力）と、帯を押して名前を直す画面。
 * 使い方: const { ask, popup } = useTextPopup(); … ask({ label: "部品の名前", value, point, onDone }); 画面に {popup} を置く。
 * onDone には、前後の空白を除いた文字が渡る（空欄にするかどうかは、呼ぶ側が決める）。
 */
/* eslint-disable react-refresh/only-export-components -- hook と部品を 1 つのファイルで持つ */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { Point } from "../../lib/grab/pointer";
import { isImeComposing } from "../../lib/ime";

export interface TextQuestion {
  label: string;
  value: string;
  point: Point;
  inputMode?: "text" | "decimal";
  onDone: (text: string) => void;
}

const WIDTH = 270;

function TextPopup({ question, onClose }: { question: TextQuestion; onClose: () => void }) {
  const [text, setText] = useState(question.value);
  const inputRef = useRef<HTMLInputElement>(null);
  const closed = useRef(false);

  // 開く前に焦点があった要素（入力欄が焦点を取る前に覚える）
  const [previous] = useState(() => document.activeElement as HTMLElement | null);

  // 後始末で焦点を戻さない: 開発時の StrictMode は effect を 2 回動かすので、戻すと blur で閉じてしまう
  useLayoutEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // 確定と取りやめは 1 回だけ（閉じるときの blur で、もう一度確定しないようにする）
  const close = (save: boolean, returnFocus = false) => {
    if (closed.current) return;
    closed.current = true;
    if (returnFocus) previous?.focus?.();
    onClose();
    if (save) question.onDone(text.trim());
  };

  const left = Math.max(8, Math.min(window.innerWidth - WIDTH - 8, question.point.x - WIDTH / 2));
  const top = Math.max(8, Math.min(window.innerHeight - 120, question.point.y - 110));

  return createPortal(
    <div data-grab-keep className="fixed z-[80] rounded-xl border-2 border-blue-600 bg-white px-4 py-3 shadow-lg" style={{ left, top, width: WIDTH }}>
      <label className="block text-sm text-gray-600">
        {question.label}
        <input
          ref={inputRef}
          value={text}
          inputMode={question.inputMode ?? "text"}
          className="mt-1 block min-h-[2.75rem] w-full rounded-lg border border-gray-300 bg-gray-50 px-2 text-lg text-gray-900"
          onChange={(event) => setText(event.target.value)}
          onBlur={() => close(true)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (isImeComposing(event) || (event.key !== "Enter" && event.key !== "Escape")) return;
            event.preventDefault();
            close(event.key === "Enter", true);
          }}
        />
      </label>
    </div>,
    document.body,
  );
}

export function useTextPopup() {
  const [asked, setAsked] = useState<{ question: TextQuestion; turn: number } | null>(null);
  const ask = useCallback((question: TextQuestion) => setAsked((last) => ({ question, turn: (last?.turn ?? 0) + 1 })), []);
  // turn を key にして、続けて聞くときは入力欄を作り直す
  const popup = asked ? <TextPopup key={asked.turn} question={asked.question} onClose={() => setAsked(null)} /> : null;
  return { ask, popup };
}
