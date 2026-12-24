/**
 * つかむ所・払う所の「中の操作」を見分ける。中のボタンや札を操作したときは、外側は何もしない。
 * 画面の別の場所に出した小窓（portal）から伝わるイベントも、ここで外側の操作にしない。
 *
 * 【誰が使うか】use-grab-source.ts と use-swipe.ts。
 */
const CONTROLS = 'button, input, select, textarea, a, [data-grab-source], [role="slider"], [role="spinbutton"]';

export function fromInnerControl(event: { target: EventTarget; currentTarget: Element }): boolean {
  const target = event.target as Element;
  if (!event.currentTarget.contains(target)) return true;
  const control = target.closest(CONTROLS);
  return control !== null && control !== event.currentTarget && event.currentTarget.contains(control);
}
