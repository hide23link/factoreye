/**
 * グラフの上のマウス（指ならタップ）の位置を持つ。位置は、グラフの SVG の左上を原点にした px。
 *
 * 位置の更新のたびに、グラフ全体（ウィジェット）を描き直さないよう、位置は React の state にしない。
 * 値の札（components/widgets/PointValueLabel.tsx）だけが、subscribe で位置を受け取って描き直す。
 *
 * 【誰が使うか】SensorGraphWidget・MultiSensorComparisonWidget。
 * 【使い方】
 *   const pointer = usePointerTracker(coarse);
 *   <div {...pointer.handlers}>   ← グラフを包む要素（中に .recharts-wrapper > svg.recharts-surface がある）
 *     <PointValueLabel tracker={pointer.tracker} … />   ← グラフの中に置く
 */
import { useMemo, type PointerEvent, type MouseEvent } from "react";

import type { PxPoint } from "../lib/point-label";
import { releaseCursorOf } from "../store/useCursorTimeStore";

export class PointerTracker {
  private position: PxPoint | null = null;
  private listeners = new Set<() => void>();

  /** いまの位置。グラフの外・まだ動かしていないときは null */
  getPosition = (): PxPoint | null => this.position;

  /** 位置が変わったときに呼ぶ関数を登録する。戻り値は登録を外す関数（useSyncExternalStore に渡す形） */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  set(position: PxPoint | null): void {
    this.position = position;
    this.listeners.forEach((listener) => listener());
  }
}

/**
 * イベントの位置を、要素の中の svg（グラフ）の左上からの px にする。svg が無ければ null。
 * 凡例の線の絵も svg.recharts-surface で、グラフ本体より前にあるため、本体（.recharts-wrapper の直下）だけを取る
 */
function locate(event: { clientX: number; clientY: number; currentTarget: Element }): PxPoint | null {
  const svg = event.currentTarget.querySelector(".recharts-wrapper > svg.recharts-surface");
  if (!svg) return null;
  const rect = svg.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

/**
 * 【引数】tapMode = true（指の画面）なら、なぞっても位置を更新せず、タップしたときだけ更新する
 * （なぞる操作はスクロールなので、数字を出さない）。false なら、動かすたびに更新する（マウス。指でも、
 * 指の操作を全部こちらで受けるリンクの 1 グラフ画面は、なぞった位置に追う）。マウスがグラフを出たら消す。
 * ownerId = このグラフ（ウィジェット）の ID。渡すと、マウスがグラフを出たときに、このグラフが動かした共有のカーソルも今に戻す
 * （凡例の表などが、最後にマウスを置いた時刻の値で止まらないように。リンクの画面は共有しないので渡さない）。
 */
export function usePointerTracker(tapMode: boolean, ownerId?: string) {
  const tracker = useMemo(() => new PointerTracker(), []);
  const handlers = useMemo(
    () => ({
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        if (tapMode) return;
        tracker.set(locate(event));
      },
      onPointerLeave: (event: PointerEvent<HTMLElement>) => {
        // 指を離したときは消さない（リンクの画面では、指で動かした位置に札を残す）
        if (tapMode || event.pointerType === "touch") return;
        tracker.set(null);
        if (ownerId) releaseCursorOf(ownerId);
      },
      onClick: (event: MouseEvent<HTMLElement>) => {
        if (tapMode) tracker.set(locate(event));
      },
    }),
    [tracker, tapMode, ownerId],
  );
  return { tracker, handlers };
}
