import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { MouseEvent, PointerEvent } from "react";

import { usePointerTracker } from "./usePointerTracker";

/** svg.recharts-surface を持つ要素を、(100, 50) に置いた形で作る */
function makeTarget(): Element {
  const root = document.createElement("div");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "recharts-surface");
  svg.getBoundingClientRect = () => ({ left: 100, top: 50, right: 700, bottom: 250, width: 600, height: 200, x: 100, y: 50, toJSON: () => ({}) });
  root.appendChild(svg);
  return root;
}

const pointer = (type: string, x: number, y: number, target: Element) =>
  ({ clientX: x, clientY: y, currentTarget: target, pointerType: type }) as unknown as PointerEvent<HTMLElement>;
const click = (x: number, y: number, target: Element) => ({ clientX: x, clientY: y, currentTarget: target }) as unknown as MouseEvent<HTMLElement>;

describe("usePointerTracker（マウス・指の位置）", () => {
  it("マウスは、動かすたびに、グラフ（svg）の左上からの位置を持ち、グラフを出ると消える", () => {
    const { result } = renderHook(() => usePointerTracker(false));
    const target = makeTarget();
    result.current.handlers.onPointerMove(pointer("mouse", 160, 90, target));
    expect(result.current.tracker.getPosition()).toEqual({ x: 60, y: 40 });
    result.current.handlers.onPointerLeave(pointer("mouse", 0, 0, target));
    expect(result.current.tracker.getPosition()).toBeNull();
  });

  it("指の画面（tapMode）は、なぞっても更新せず、タップ（click）したときだけ更新する", () => {
    const { result } = renderHook(() => usePointerTracker(true));
    const target = makeTarget();
    result.current.handlers.onPointerMove(pointer("touch", 160, 90, target));
    expect(result.current.tracker.getPosition()).toBeNull();
    result.current.handlers.onClick(click(200, 100, target));
    expect(result.current.tracker.getPosition()).toEqual({ x: 100, y: 50 });
    // 指を離しても（leave）消さない
    result.current.handlers.onPointerLeave(pointer("touch", 0, 0, target));
    expect(result.current.tracker.getPosition()).toEqual({ x: 100, y: 50 });
  });

  it("指の画面でないとき（リンクの 1 グラフ画面など）は、タップでは更新せず、指をなぞった位置に追い、指を離しても消さない", () => {
    const { result } = renderHook(() => usePointerTracker(false));
    const target = makeTarget();
    result.current.handlers.onClick(click(200, 100, target));
    expect(result.current.tracker.getPosition()).toBeNull();
    result.current.handlers.onPointerMove(pointer("touch", 160, 90, target));
    expect(result.current.tracker.getPosition()).toEqual({ x: 60, y: 40 });
    result.current.handlers.onPointerLeave(pointer("touch", 0, 0, target));
    expect(result.current.tracker.getPosition()).toEqual({ x: 60, y: 40 });
  });

  it("位置が変わると、登録した関数が呼ばれる。登録を外すと呼ばれない", () => {
    const { result } = renderHook(() => usePointerTracker(false));
    const listener = vi.fn();
    const unsubscribe = result.current.tracker.subscribe(listener);
    result.current.tracker.set({ x: 1, y: 2 });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    result.current.tracker.set(null);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
