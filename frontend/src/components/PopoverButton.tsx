/**
 * 押すと、すぐ下に小さな窓（選択肢・入力欄）を開くボタン。上の帯を 1 行に保つために、行を増やさずに重ねて出す。
 *
 * - Esc・窓の外を押す・Tab で外へ出る、のどれでも閉じる。Esc で閉じたときは、ボタンにフォーカスを戻す
 * - 開いたときは、窓の中の最初の操作（選択中の項目があればそれ）にフォーカスする
 * - 窓は、ボタンの右端にそろえて出し、画面からはみ出すときは内側へずらす
 *
 * 【誰が使うか】RefreshControls（更新間隔の選択）、TimeRangeControls（期間の指定）。
 * 【引数（props）】label = ボタンと窓の名前（aria-label・title）、face = ボタンに出す中身、
 * children = 窓の中身（関数で渡すと、窓を閉じる close を受け取れる）。
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { TOOLBAR_BUTTON } from "../lib/toolbar-style";

/** 画面の端と窓のあいだに残すすき間（px） */
const EDGE = 8;

export function PopoverButton({ label, face, children }: { label: string; face: ReactNode; children: ReactNode | ((close: () => void) => ReactNode) }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    // はみ出した分だけ、横にずらす
    const box = panel.getBoundingClientRect();
    const shift = box.left < EDGE ? EDGE - box.left : Math.min(0, window.innerWidth - EDGE - box.right);
    panel.style.transform = shift ? `translateX(${shift}px)` : "";
    (panel.querySelector<HTMLElement>('[aria-pressed="true"]') ?? panel.querySelector<HTMLElement>("button, input"))?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- 中のボタン・入力から伝わる Esc とフォーカスの移動を受けるだけ
    <span
      ref={rootRef}
      className="relative inline-flex"
      onKeyDown={(e) => {
        if (!open || e.key !== "Escape") return;
        // 後ろの画面の Esc の操作（編集中の選択を外す、など）まで動かさない
        e.stopPropagation();
        close();
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
        className={TOOLBAR_BUTTON}
      >
        {face}
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          className="absolute right-0 top-full z-40 mt-1 w-max max-w-[calc(100vw-1rem)] rounded-md border border-gray-200 bg-white p-2 text-sm text-gray-800 shadow-lg"
        >
          {typeof children === "function" ? children(close) : children}
        </div>
      )}
    </span>
  );
}
