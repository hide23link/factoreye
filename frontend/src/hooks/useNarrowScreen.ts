import { useSyncExternalStore } from "react";

// この幅以下は、スマホの画面（components/phone）を出す
const LIMIT = 575;
// 横に回したスマホの短い辺は 440px ほど。480px の 7 インチのタッチ画面（壁掛けの Raspberry Pi など）は、PC の画面のまま
const PHONE_SHORT_SIDE = 479;
const NARROW = `(max-width: ${LIMIT}px)`;
const COARSE = "(pointer: coarse)";

/** 幅が狭いか、指の端末で短い辺が狭いか。短い辺で見るので、端末を横に回しても画面は切り替わらない（入力中の内容が残る） */
function isPhone(): boolean {
  if (window.matchMedia?.(NARROW).matches === true) return true;
  return window.matchMedia?.(COARSE).matches === true && Math.min(window.screen.width, window.screen.height) <= PHONE_SHORT_SIDE;
}

function subscribe(onChange: () => void) {
  const queries = [NARROW, COARSE].map((query) => window.matchMedia?.(query));
  queries.forEach((query) => query?.addEventListener("change", onChange));
  window.addEventListener("resize", onChange);
  return () => {
    queries.forEach((query) => query?.removeEventListener("change", onChange));
    window.removeEventListener("resize", onChange);
  };
}

/** スマホの画面か。部品の中でスクロールさせず、全部を縦に出すかの判断にも使う */
export const useNarrowScreen = () => useSyncExternalStore(subscribe, isPhone);
