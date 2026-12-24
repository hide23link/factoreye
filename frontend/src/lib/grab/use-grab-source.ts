/**
 * 要素を「つかめる札」にする。返った props を要素に広げる。
 *
 * 操作: 引き上げて置く／押して選ぶ（onTap があれば、押すと onTap、Space で選ぶ）／
 * Delete で片付ける・外す／矢印キーで並べ替え（onMove があるとき）。
 *
 * 【誰が使うか】components/grab/Chip.tsx と、札の形でないつかむ所（部品の帯、一覧の行など）。
 */
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";

import { fromInnerControl } from "./inner-control";
import { trackPointer } from "./pointer";
import { arm, beginDrag, cancelDrag, disarm, finishDrag, moveDrag, useGrabStore, type SourceActions } from "./store";
import type { Payload } from "./targets";

export interface GrabSourceOptions extends SourceActions {
  payload: Payload;
  onTap?: (event: MouseEvent | KeyboardEvent) => void;
  /** 矢印キーの並べ替え（-1: 前へ、1: 後ろへ） */
  onMove?: (step: -1 | 1) => void;
  disabled?: boolean;
  /** 指のスクロールに任せる向き。横に流れる棚の中は "pan-x"（上へ引くとつかむ） */
  touchAction?: "none" | "pan-x" | "pan-y";
}

const ARROW_STEPS: Record<string, -1 | 1> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

export function useGrabSource(options: GrabSourceOptions) {
  const { payload, onTap, onMove, onRemove, onDragOut, disabled = false, touchAction = "none" } = options;
  const same = (other: Payload | null | undefined) => other?.kind === payload.kind && other.id === payload.id;
  const isArmed = useGrabStore((state) => same(state.armed));
  const isDragging = useGrabStore((state) => same(state.drag?.payload));

  const toggleArm = () => (isArmed ? disarm() : arm(payload));

  const onPointerDown = (event: PointerEvent) => {
    if (disabled || fromInnerControl(event)) return;
    // 枠の指定が無ければ、親を持ち主の枠にする（少し動かして自分の上で離しただけで、外れないように）
    const own = event.currentTarget.closest("[data-grab-own]") ?? event.currentTarget.parentElement;
    trackPointer(event, {
      onStart: ({ point }) => {
        // つかんだ要素が描き直しで消えても、指の動きが届くようにする
        document.documentElement.setPointerCapture?.(event.pointerId);
        beginDrag(payload, point, { removable: !!onRemove, own });
      },
      onMove: ({ point }) => moveDrag(point),
      onEnd: ({ point, moved }) => moved && finishDrag(point, { onRemove, onDragOut }),
      onCancel: cancelDrag,
    });
  };

  const onClick = (event: MouseEvent) => {
    if (disabled || fromInnerControl(event)) return;
    if (onTap) onTap(event);
    else toggleArm();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (disabled || event.target !== event.currentTarget) return;
    const step = ARROW_STEPS[event.key];
    const remove = onRemove ?? onDragOut;
    if (event.key === " ") toggleArm();
    else if (event.key === "Enter") (onTap ?? toggleArm)(event);
    else if (event.key === "Delete" && remove) remove();
    else if (step && onMove) onMove(step);
    else return;
    event.preventDefault();
  };

  return {
    isArmed,
    isDragging,
    props: {
      role: "button",
      tabIndex: disabled ? -1 : 0,
      "aria-disabled": disabled || undefined,
      "aria-pressed": isArmed || undefined,
      "data-grab-source": payload.kind,
      onPointerDown,
      onClick,
      onKeyDown,
      // 長押しで文字の選択やメニューが出ないようにする
      style: { touchAction: disabled ? undefined : touchAction, userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" },
    } as const,
  };
}
