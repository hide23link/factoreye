/**
 * 種類を選ぶボタンに重ねて出す、小さな見本の吹き出し（サンプルデータを入れた部品の画像と、短い説明）。
 * ボタンの並びの大きさは変えない。吹き出しは、マウスを合わせている間（キーボードでは移ってきた間）だけ出る。
 *
 * 指で触る画面（マウスを合わせられない）で onConfirm を渡した場合は、1 回目のタップは見本を出すだけにして、
 * 吹き出しの「追加」か、同じボタンのもう 1 回のタップで実行する。
 *
 * 【誰が使うか】WidgetPalette、ShelfSensorRow、controls.tsx の Segmented、GraphSettingsDialog。
 * 【引数（props）】preview = 出す内容（lib/widget-preview.ts）、onConfirm = 指で触る画面で「追加」を押したときの処理、
 * confirmLabel = その文字、boundary = この CSS セレクタに当たる親の外側に出す（並び全体を隠さないため）。
 * className は、ボタンを包む要素に付ける。
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { previewImageUrl, type Preview } from "../../lib/widget-preview";

/** マウスが通り過ぎただけでは出さないための待ち時間 */
const HOVER_DELAY_MS = 120;
const GAP = 8;

interface Props {
  preview: Preview;
  children: ReactNode;
  onConfirm?: () => void;
  confirmLabel?: string;
  boundary?: string;
  className?: string;
}

const isTouchScreen = () => window.matchMedia?.("(hover: none)").matches ?? false;

/** 吹き出しの左上の位置。並びの下 → 右 → 左 → 上の順に、画面に収まる所を選ぶ */
function place(anchor: DOMRect, bound: DOMRect, width: number, height: number) {
  const screenWidth = window.innerWidth;
  const screenHeight = window.innerHeight;
  const clampX = (x: number) => Math.max(GAP, Math.min(x, screenWidth - width - GAP));
  const clampY = (y: number) => Math.max(GAP, Math.min(y, screenHeight - height - GAP));
  if (bound.bottom + GAP + height <= screenHeight) return { left: clampX(anchor.left), top: bound.bottom + GAP };
  if (bound.right + GAP + width <= screenWidth) return { left: bound.right + GAP, top: clampY(anchor.top) };
  if (bound.left - GAP - width >= 0) return { left: bound.left - GAP - width, top: clampY(anchor.top) };
  const above = anchor.top - GAP - height;
  return { left: clampX(anchor.left), top: above >= GAP ? above : clampY(anchor.bottom + GAP) };
}

export function PreviewTip({ preview, children, onConfirm, confirmLabel = "追加", boundary, className }: Props) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number>();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  const hide = () => {
    window.clearTimeout(timer.current);
    setOpen(false);
    setPosition(null);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const tip = tipRef.current;
    if (!open || !anchor || !tip) return;
    const bound = (boundary && anchor.closest(boundary)) || anchor;
    setPosition(place(anchor.getBoundingClientRect(), bound.getBoundingClientRect(), tip.offsetWidth, tip.offsetHeight));
  }, [open, boundary]);

  // 画面が動く・Esc・ほかの場所を触る、のどれでも閉じる
  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(false);
      setPosition(null);
    };
    // Esc は見本だけを閉じる（下のダイアログまで閉じて、入力中の内容が消えないように、先に受けて止める）
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
    };
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!anchorRef.current?.contains(target) && !tipRef.current?.contains(target)) close();
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  const askFirst = onConfirm !== undefined && isTouchScreen();
  return (
    // ボタンを包むだけの要素。操作はボタンが受ける
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <span
      ref={anchorRef}
      className={className ?? "inline-flex"}
      onMouseEnter={() => {
        if (isTouchScreen()) return;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setOpen(true), HOVER_DELAY_MS);
      }}
      onMouseLeave={() => !isTouchScreen() && hide()}
      onFocus={(e) => {
        // クリックで移ったフォーカスでは出さない（キーボードで移ったときだけ）
        if (e.target.matches(":focus-visible")) setOpen(true);
      }}
      onBlur={() => !isTouchScreen() && hide()}
      // マウスで押したら閉じる（ドラッグを始めたときに残らないように）。指のタップは、下の onClickCapture で扱う
      onMouseDown={() => !isTouchScreen() && hide()}
      onClickCapture={(e) => {
        // 吹き出しの中の「追加」は、ここで閉じない（先に閉じると、実ブラウザではボタンの処理が呼ばれる前に消える）
        if (tipRef.current?.contains(e.target as Node)) return;
        // 選ぶだけのボタン（ラジオ）は、矢印キーで選んでも click が起きるので、見本を閉じない
        if (onConfirm === undefined) {
          if (isTouchScreen()) setOpen(true);
          return;
        }
        if (isTouchScreen() && !open) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
          return;
        }
        hide();
      }}
    >
      {children}
      {open &&
        createPortal(
          <div
            ref={tipRef}
            role="tooltip"
            style={{ left: position?.left ?? 0, top: position?.top ?? 0, visibility: position ? "visible" : "hidden" }}
            className={`fixed z-[60] w-[min(460px,calc(100vw-1rem))] rounded-lg border border-blue-500 bg-white p-2 text-left shadow-xl ${askFirst ? "" : "pointer-events-none"}`}
          >
            {/* 見本の画像がない種類は、説明だけを出す */}
            <img
              key={preview.image}
              onError={(e) => (e.currentTarget.style.display = "none")}
              src={previewImageUrl(preview.image)}
              alt={`${preview.title}の見本`}
              className="block h-[min(270px,34vh)] w-full rounded border border-gray-200 object-contain"
            />
            <p className="mt-1.5 text-sm font-bold text-gray-900">{preview.title}</p>
            <p className="text-xs leading-snug text-gray-600">{preview.text}</p>
            {askFirst && (
              <button
                type="button"
                onClick={(e) => {
                  // React の親子関係で、ボタンの並びへクリックが伝わらないようにする
                  e.stopPropagation();
                  hide();
                  onConfirm?.();
                }}
                className="mt-2 min-h-11 w-full rounded-md bg-blue-600 text-sm font-semibold text-white"
              >
                {confirmLabel}
              </button>
            )}
          </div>,
          document.body,
        )}
    </span>
  );
}
