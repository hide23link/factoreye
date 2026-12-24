import { useSyncExternalStore } from "react";

// この幅以下は、スマホの画面（components/phone）を出す
const QUERY = "(max-width: 575px)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia?.(QUERY);
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

/** 狭い画面（スマホ）か。部品の中でスクロールさせず、全部を縦に出すかの判断に使う */
export const useNarrowScreen = () => useSyncExternalStore(subscribe, () => window.matchMedia?.(QUERY).matches === true);
