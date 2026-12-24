/**
 * マウス・指・ペンの「押して、動かして、離す」を追いかける。HTML5 の draggable はタッチで動かないので使わない。
 *
 * 流れ: pointerdown で trackPointer を呼ぶ → 7px 動いたら onStart → onMove → 離すと onEnd（動いていなければ moved=false）。
 * Escape と pointercancel（指の動きがスクロールに取られたとき）は onCancel。
 *
 * 【誰が使うか】lib/grab の各 hook と、components/grab のつまみ・切り替え。
 */

export interface Point {
  x: number;
  y: number;
}

export interface Track {
  point: Point;
  /** 押した位置からの移動量 */
  dx: number;
  dy: number;
  moved: boolean;
}

export interface TrackHandlers {
  onStart?: (track: Track) => void;
  onMove?: (track: Track) => void;
  onEnd?: (track: Track) => void;
  onCancel?: () => void;
}

interface PointerStart {
  pointerId: number;
  clientX: number;
  clientY: number;
  button: number;
  nativeEvent?: object;
}

const DRAG_DISTANCE = 7;
let cancelCurrent: (() => void) | null = null;
/** 入れ子の札（札の中の札）では、内側が先に呼ぶので、同じ pointerdown は内側だけが使う */
const claimed = new WeakSet<object>();

/** ドラッグの直後に出る click で、離した先のボタンが押されないようにする */
function swallowNextClick(): void {
  const swallow = (event: Event) => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  // タッチでは click が出ないことがあるので、残さない
  setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
}

export function trackPointer(start: PointerStart, handlers: TrackHandlers): void {
  const native = start.nativeEvent ?? start;
  if (start.button > 0 || claimed.has(native)) return;
  claimed.add(native);
  cancelCurrent?.();
  let moved = false;

  const track = (event: PointerEvent): Track => {
    const dx = event.clientX - start.clientX;
    const dy = event.clientY - start.clientY;
    return { point: { x: event.clientX, y: event.clientY }, dx, dy, moved };
  };
  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", escape, true);
    cancelCurrent = null;
  };
  const move = (event: PointerEvent) => {
    if (event.pointerId !== start.pointerId) return;
    if (!moved) {
      if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < DRAG_DISTANCE) return;
      moved = true;
      handlers.onStart?.(track(event));
    }
    handlers.onMove?.(track(event));
  };
  const up = (event: PointerEvent) => {
    if (event.pointerId !== start.pointerId) return;
    stop();
    if (moved) swallowNextClick();
    handlers.onEnd?.(track(event));
  };
  const cancel = () => {
    stop();
    handlers.onCancel?.();
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    // 後ろの小窓まで閉じないように、ここで止める
    event.stopPropagation();
    event.preventDefault();
    cancel();
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", escape, true);
  cancelCurrent = cancel;
}
