import { useLayoutEffect, useRef, useState } from "react";

import { useElementSize } from "../../hooks/useElementSize";

/**
 * 中身が枠に入りきる、いちばん小さい詰め方の段（0 = 詰めない、max まで）。大きさか件数が変わったら、0 から測り直す。
 * ref は、スクロールする要素に付ける。
 */
export function useFit(count: number, max: number) {
  const ref = useRef<HTMLDivElement>(null);
  const size = useElementSize(ref);
  const key = `${size.width}x${size.height}:${count}`;
  const [fit, setFit] = useState({ key, level: 0 });
  const level = fit.key === key ? fit.level : 0;
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && level < max && el.scrollHeight > el.clientHeight + 1) setFit({ key, level: level + 1 });
  }, [key, level, max]);
  return { ref, level, width: size.width, height: size.height };
}
