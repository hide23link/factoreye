/**
 * 要素を「置き先」にする。返った props を要素に広げ、className を足す。
 *
 * 例: const drop = useDropTarget({ accepts: (payload) => payload.kind === "sensor", onDrop: (payload) => add(payload.id) });
 *     <div {...drop.props} className={`rounded border ${drop.className}`}>
 *
 * 見た目: 置ける所は破線、指が乗ると実線と色、置けない所（accepts が理由を返す）は赤。
 * 札を選んでいる間は Tab で移れて、Enter・Space で置ける。
 *
 * 【誰が使うか】部品、号機、機器の箱など、札を受け取るすべての画面。
 */
import { useEffect, useId, useRef, type KeyboardEvent } from "react";

import { disarm, useGrabStore } from "./store";
import { dropOn, registerTarget, type DropTarget } from "./targets";

export type DropState = "idle" | "can" | "over" | "refused";

const LOOKS: Record<DropState, string> = {
  idle: "",
  can: "outline-dashed outline-2 -outline-offset-2 outline-blue-600",
  over: "outline outline-4 -outline-offset-4 outline-blue-600 bg-blue-50",
  refused: "outline outline-4 -outline-offset-4 outline-red-600 bg-red-50 cursor-not-allowed",
};

export function useDropTarget(target: DropTarget & { disabled?: boolean }) {
  const id = useId();
  const latest = useRef(target);
  latest.current = target;

  useEffect(
    () =>
      registerTarget(id, {
        accepts: (payload) => (latest.current.disabled ? false : latest.current.accepts(payload)),
        onDrop: (payload, info) => latest.current.onDrop(payload, info),
      }),
    [id],
  );

  const hit = useGrabStore((state) => state.drag?.hit);
  const payload = useGrabStore((state) => state.drag?.payload ?? state.armed);
  const armed = useGrabStore((state) => state.armed);
  const canDrop = !!payload && !target.disabled && target.accepts(payload) === true;

  let state: DropState = canDrop ? "can" : "idle";
  if (hit && (hit.type === "target" || hit.type === "refused") && hit.id === id) state = hit.type === "target" ? "over" : "refused";

  const onKeyDown = (event: KeyboardEvent) => {
    if (!armed || !canDrop || event.target !== event.currentTarget) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    disarm();
    dropOn(id, event.currentTarget, armed, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
  };

  return {
    state,
    className: LOOKS[state],
    props: { "data-drop-id": id, tabIndex: armed && canDrop ? 0 : undefined, onKeyDown },
  };
}
