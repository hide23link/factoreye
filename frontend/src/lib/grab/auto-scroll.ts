/**
 * 札を運んでいる間、画面や並びの端に少し留まると、自動でスクロールする。
 * すぐ流すと、棚から引き上げる途中で画面が動くので、約 0.3 秒留まってから流す。
 *
 * 【誰が使うか】store.ts が、運び始めに呼び、返った関数で止める。
 */
import type { Point } from "./pointer";

const TICK_MS = 24;
const WAIT_TICKS = 14;
const EDGE = 40;
const SPEED = 12;

/** 端からの向き（-1: 前へ、1: 先へ、0: 端にいない） */
function edgeDirection(position: number, start: number, end: number): number {
  if (position < start || position > end) return 0;
  if (position < start + EDGE) return -1;
  return position > end - EDGE ? 1 : 0;
}

function canScroll(element: Element, axis: "x" | "y"): boolean {
  const style = getComputedStyle(element);
  const overflow = axis === "x" ? style.overflowX : style.overflowY;
  const bigger = axis === "x" ? element.scrollWidth > element.clientWidth : element.scrollHeight > element.clientHeight;
  return bigger && (overflow === "auto" || overflow === "scroll");
}

/** 指の下で、端に指がある「スクロールできる枠」を探して、流す量を返す */
function findScroll(point: Point): { element: Element; left: number; top: number } | null {
  // 下の棚の上には流さないように、画面の下端は棚の上端にする
  const bottom = document.querySelector("[data-grab-tray]")?.getBoundingClientRect().top || window.innerHeight;
  const under = document.elementFromPoint?.(point.x, point.y) ?? null;
  for (let element = under; element && element !== document.documentElement; element = element.parentElement) {
    const box = element.getBoundingClientRect();
    const left = canScroll(element, "x") ? edgeDirection(point.x, box.left, box.right) * SPEED : 0;
    const top = canScroll(element, "y") ? edgeDirection(point.y, box.top, Math.min(box.bottom, window.innerHeight)) * SPEED : 0;
    if (left || top) return { element, left, top };
  }
  const page = document.scrollingElement;
  const top = edgeDirection(point.y, 0, bottom) * SPEED;
  return page && top ? { element: page, left: 0, top } : null;
}

export function startAutoScroll(getPoint: () => Point, afterScroll: () => void): () => void {
  let waited = 0;
  const timer = setInterval(() => {
    const found = findScroll(getPoint());
    waited = found ? waited + 1 : 0;
    if (!found || waited <= WAIT_TICKS) return;
    found.element.scrollLeft += found.left;
    found.element.scrollTop += found.top;
    afterScroll();
  }, TICK_MS);
  return () => clearInterval(timer);
}
