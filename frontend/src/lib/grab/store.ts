/**
 * 「今、何を運んでいるか／何を選んでいるか」の置き場（zustand）。
 *
 * 2 つのやり方がある。
 *  1. 運ぶ: beginDrag → moveDrag（指の下の置き先を覚える）→ finishDrag（置く・片付ける・外す）。
 *  2. 押して選ぶ → 押して置く: arm で選ぶ → 次に置き先を押すと置く。Escape・別の所を押すとやめる。
 *
 * showBin・isOverBin は、react-grid-layout など自前で動かす部品が「下の片付け」だけを借りるときに使う。
 *
 * 【誰が使うか】use-grab-source.ts、use-drop-target.ts、components/grab/GrabLayer.tsx。
 */
import { create } from "zustand";

import { startAutoScroll } from "./auto-scroll";
import type { Point } from "./pointer";
import { dropOn, elementsAt, findTarget, type Hit, type Payload } from "./targets";

/** 札の持ち主が決める、置き先が無いときの扱い */
export interface SourceActions {
  /** 下の赤い「片付け」へ運んだ */
  onRemove?: () => void;
  /** 持ち主の枠（data-grab-own）の外の、何も無い所で離した */
  onDragOut?: () => void;
}

interface GrabState {
  drag: { payload: Payload; point: Point; hit: Hit; removable: boolean } | null;
  armed: Payload | null;
  /** 置けない所を押したときに出す理由 */
  notice: string;
  /** 自前で動かす部品のための「片付け」の表示 */
  externalBin: boolean;
}

export const useGrabStore = create<GrabState>(() => ({ drag: null, armed: null, notice: "", externalBin: false }));

let stopAutoScroll: (() => void) | null = null;
let ownElement: Element | null = null;

export function beginDrag(payload: Payload, point: Point, source: { removable: boolean; own: Element | null }): void {
  disarm();
  ownElement = source.own;
  useGrabStore.setState({ drag: { payload, point, hit: { type: "none" }, removable: source.removable } });
  stopAutoScroll?.();
  stopAutoScroll = startAutoScroll(
    () => useGrabStore.getState().drag?.point ?? point,
    () => moveDrag(useGrabStore.getState().drag?.point ?? point),
  );
  moveDrag(point);
}

export function moveDrag(point: Point): void {
  const drag = useGrabStore.getState().drag;
  if (!drag) return;
  useGrabStore.setState({ drag: { ...drag, point, hit: findTarget(elementsAt(point), drag.payload) } });
}

export function cancelDrag(): void {
  stopAutoScroll?.();
  stopAutoScroll = null;
  useGrabStore.setState({ drag: null });
}

function isOutside(element: Element, point: Point): boolean {
  const box = element.getBoundingClientRect();
  return point.x < box.left || point.x > box.right || point.y < box.top || point.y > box.bottom;
}

export function finishDrag(point: Point, actions: SourceActions): void {
  const drag = useGrabStore.getState().drag;
  if (!drag) return;
  // 片付けの判定は、赤い帯を消す（cancelDrag）前にする。後だと指の下に帯が無い
  const hit = findTarget(elementsAt(point), drag.payload);
  cancelDrag();
  if (hit.type === "target") dropOn(hit.id, hit.element, drag.payload, point);
  else if (hit.type === "bin") actions.onRemove?.();
  else if (hit.type === "none" && !(ownElement && !isOutside(ownElement, point))) actions.onDragOut?.();
  else if (hit.type === "refused") useGrabStore.setState({ notice: hit.reason });
}

function placeArmed(event: MouseEvent): void {
  const armed = useGrabStore.getState().armed;
  if (!armed || !(event.target instanceof Element)) return;
  const hit = findTarget([event.target], armed);
  const onSource = event.target.closest("[data-grab-source]");
  // 付いている札を押したときは、その札が乗っている枠に置くのではなく、札を選び直す
  const pickingOther =
    hit.type === "target" && onSource?.getAttribute("data-grab-source") === armed.kind && hit.element !== onSource && hit.element.contains(onSource);
  if (pickingOther) return;
  if (hit.type === "target") {
    event.preventDefault();
    event.stopPropagation();
    disarm();
    // キーボードから出た click は座標が 0 なので、置き先の中央に置いたことにする
    const box = hit.element.getBoundingClientRect();
    const point = event.detail === 0 ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : { x: event.clientX, y: event.clientY };
    dropOn(hit.id, hit.element, armed, point);
  } else if (hit.type === "refused") {
    event.preventDefault();
    event.stopPropagation();
    useGrabStore.setState({ notice: hit.reason });
  } else if (!onSource && !event.target.closest("[data-grab-keep]")) {
    disarm();
  }
}

function escapeArmed(event: KeyboardEvent): void {
  if (event.key !== "Escape") return;
  event.stopPropagation();
  disarm();
}

export function arm(payload: Payload): void {
  useGrabStore.setState({ armed: payload, notice: "" });
  window.addEventListener("click", placeArmed, true);
  window.addEventListener("keydown", escapeArmed, true);
}

export function disarm(): void {
  window.removeEventListener("click", placeArmed, true);
  window.removeEventListener("keydown", escapeArmed, true);
  useGrabStore.setState({ armed: null, notice: "" });
}

export function showBin(): void {
  useGrabStore.setState({ externalBin: true });
}

export function hideBin(): void {
  useGrabStore.setState({ externalBin: false });
}

export function isOverBin(point: Point): boolean {
  return elementsAt(point).some((element) => element.closest("[data-grab-bin]"));
}
