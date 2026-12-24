/**
 * つかむ操作のテストの道具。jsdom には「指の下の要素」と要素の大きさが無いので、差し替える。
 *
 * 【誰が使うか】components/grab と、その部品を使う画面の vitest。
 */
import { fireEvent } from "@testing-library/react";

import { disarm, useGrabStore } from "../lib/grab/store";

type Position = [number, number];

/** 次からの「指の下の要素」を決める（null で、何も無い所） */
export function pointAt(element: Element | null): void {
  document.elementsFromPoint = () => (element ? [element] : []);
}

/** from を押して、to まで動かして離す。over は、離した所の要素 */
export function drag(source: Element, { from = [0, 0], to, over = null }: { from?: Position; to: Position; over?: Element | null }): void {
  pointAt(over);
  fireEvent.pointerDown(source, { pointerId: 1, button: 0, clientX: from[0], clientY: from[1] });
  fireEvent.pointerMove(window, { pointerId: 1, clientX: to[0], clientY: to[1] });
  fireEvent.pointerUp(window, { pointerId: 1, clientX: to[0], clientY: to[1] });
}

/** 要素の位置と大きさを決める */
export function setBox(element: Element, { left = 0, top = 0, width = 100, height = 100 }): void {
  element.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) });
}

export function resetGrab(): void {
  disarm();
  useGrabStore.setState({ drag: null, externalBin: false });
}
