/**
 * 「名前の語」の絞り込み（語の一覧と、選んでいる語）。下の棚と一覧の窓が、同じものを使う。
 * 片方で変えたら、もう片方にもすぐ反映する（window のイベントで知らせる。保存できない端末でも合う）。
 *
 * 【誰が使うか】EditorShelf、下の棚のセンサーの行。
 */
import { useEffect, useState } from "react";

import { loadWordFilter, saveWordFilter, type WordFilterState } from "../lib/sensor-words";

const CHANGED = "factoreye:word-filter";

export function useWordFilter(): [WordFilterState, (next: WordFilterState) => void] {
  const [state, setState] = useState<WordFilterState>(loadWordFilter);
  useEffect(() => {
    const onChange = (event: Event) => setState((event as CustomEvent<WordFilterState>).detail);
    window.addEventListener(CHANGED, onChange);
    return () => window.removeEventListener(CHANGED, onChange);
  }, []);
  const change = (next: WordFilterState) => {
    saveWordFilter(next);
    window.dispatchEvent(new CustomEvent(CHANGED, { detail: next }));
  };
  return [state, change];
}
