/**
 * 横に払う操作。返った props を要素に広げる（縦のスクロールはそのまま使える）。
 * キーボードは、要素にフォーカスして左右の矢印キー。
 *
 * 【誰が使うか】部品の形の切り替え、アラームの確認、壁掛けの画面送りなど。
 */
import type { KeyboardEvent, PointerEvent } from "react";

import { fromInnerControl } from "./inner-control";
import { trackPointer } from "./pointer";

const SWIPE_DISTANCE = 50;
export function useSwipe({ onLeft, onRight, disabled = false }: { onLeft?: () => void; onRight?: () => void; disabled?: boolean }) {
  const onPointerDown = (event: PointerEvent) => {
    if (disabled || fromInnerControl(event)) return;
    trackPointer(event, {
      onEnd: ({ dx, dy }) => {
        if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy)) return;
        (dx < 0 ? onLeft : onRight)?.();
      },
    });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (disabled || event.target !== event.currentTarget) return;
    const action = event.key === "ArrowLeft" ? onLeft : event.key === "ArrowRight" ? onRight : undefined;
    if (!action) return;
    event.preventDefault();
    action();
  };

  return { onPointerDown, onKeyDown, style: { touchAction: disabled ? undefined : "pan-y" } } as const;
}
