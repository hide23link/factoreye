/**
 * 直前の操作で Shift を押していたか。札を置くとき、Shift なら「足す」ではなく「入れ替え」にする
 * （札の置き先の処理には、キーの状態が渡らないため、ここで覚える）。
 *
 * 【誰が使うか】部品の枠（WidgetCard）。
 */
let held = false;

const remember = (event: Event) => {
  held = (event as MouseEvent).shiftKey === true;
};

if (typeof window !== "undefined") {
  for (const type of ["pointerup", "click", "keydown", "keyup"]) window.addEventListener(type, remember, true);
}

export const isShiftHeld = () => held;
