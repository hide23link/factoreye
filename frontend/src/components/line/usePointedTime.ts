import { useState, type PointerEvent } from "react";

/** 指した（触れた）時刻。マウスはグラフから出ると消える */
export function usePointedTime({ from, now, spanMs, width, left, plot }: { from: number; now: number; spanMs: number; width: number; left: number; plot: number }) {
  const [pointed, setPointed] = useState<number | null>(null);
  const point = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = from + ((((event.clientX - box.left) / (box.width || 1)) * width - left) / plot) * spanMs;
    setPointed(Math.max(from, Math.min(now, at)));
  };
  const handlers = { onPointerMove: point, onPointerDown: point, onPointerLeave: (e: PointerEvent<SVGSVGElement>) => e.pointerType === "mouse" && setPointed(null) };
  return { pointed: pointed === null ? null : Math.max(from, Math.min(now, pointed)), handlers };
}
