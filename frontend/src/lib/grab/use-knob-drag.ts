/**
 * つまみ（丸い取っ手、右へ引く取っ手）を指で動かす。返った ref と onPointerDown を要素に付ける。
 *
 * ref で touchstart を止めるのは、SVG の中の要素は CSS の touch-action が効かず、指の動きが画面のスクロールに
 * 取られるため。touchstart を止めると click が出ないので、押しただけの操作は onTap（指を離したとき）で受ける。
 *
 * 【誰が使うか】Rail.tsx、PullConfirm.tsx、グラフの上にしきい値の丸を描く画面（SVG の <g> にも付けられる）。
 */
import { useCallback, useRef, type PointerEvent } from "react";

import { trackPointer, type Point } from "./pointer";

export interface KnobDrag {
  onMove: (point: Point) => void;
  /** 動かして離した */
  onEnd: (point: Point) => void;
  onTap?: (point: Point) => void;
  onCancel?: () => void;
}

const stopTouch = (event: Event) => event.preventDefault();

export function useKnobDrag(handlers: KnobDrag) {
  const attached = useRef<Element | null>(null);
  // React の onTouchStart は preventDefault が効かない（passive）ので、要素に直接付ける
  const ref = useCallback((element: Element | null) => {
    attached.current?.removeEventListener("touchstart", stopTouch);
    element?.addEventListener("touchstart", stopTouch, { passive: false });
    attached.current = element;
  }, []);

  const onPointerDown = (event: PointerEvent) => {
    event.stopPropagation();
    trackPointer(event, {
      onMove: ({ point }) => handlers.onMove(point),
      onEnd: ({ point, moved }) => (moved ? handlers.onEnd(point) : handlers.onTap?.(point)),
      onCancel: handlers.onCancel,
    });
  };

  return { ref, onPointerDown };
}
