/**
 * 札を押したときに、名前の入力欄を出す位置（キーボードでは座標が無いので、札の位置を使う）。
 *
 * 【誰が使うか】components/line/ と components/settings/ の、押すと名前を直せる札。
 */
import type { KeyboardEvent, MouseEvent } from "react";

export function pointOf(event: MouseEvent | KeyboardEvent): { x: number; y: number } {
  const box = event.currentTarget.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top };
}
