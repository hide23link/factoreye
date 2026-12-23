import { useSyncExternalStore } from "react";

// DashboardView が縦 1 列にする幅と同じ
const QUERY = "(max-width: 575px)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia?.(QUERY);
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

/** 狭い画面（スマホ）か。部品の中でスクロールさせず、全部を縦に出すかの判断に使う */
export const useNarrowScreen = () => useSyncExternalStore(subscribe, () => window.matchMedia?.(QUERY).matches === true);
