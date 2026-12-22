/**
 * グラフ上で時間をドラッグして、その期間を選ぶためのフック（Grafana のドラッグ拡大と同じ操作）。
 *
 * 横軸が時刻（ミリ秒）の折れ線・棒・面グラフで使う。マウスを押した位置から離した位置までを、
 * 選択の範囲として onSelect に渡す。離したときの幅が短すぎる（1 秒未満）場合は、選択しない。
 * ドラッグ中にマウスがグラフの外へ出ても取り消さず、外へ出る直前の位置（グラフの端）を終わりとして、離したときに確定する
 * （モックの pointer capture と同じ動き。端ぎりぎりまでの範囲を選べる）。
 *
 * 【誰が使うか】SensorGraphWidget と MultiSensorComparisonWidget が、グラフに付ける。
 */
import { useEffect, useRef, useState } from "react";

/** Recharts のマウスイベントの一部（横軸の値が activeLabel に入る） */
interface ChartPointerState {
  activeLabel?: string | number;
}

/** 1 秒未満の選択は、誤操作として無視する */
const MIN_SELECTION_MS = 1000;

export function useDragSelect(onSelect: (from: number, to: number) => void) {
  const [anchor, setAnchor] = useState<number | null>(null);
  const [current, setCurrent] = useState<number | null>(null);
  // マウスが今ある位置の時刻（ドラッグしていなくても追う）。カーソル位置の拡大・縮小に使う
  const hoverRef = useRef<number | null>(null);
  // ドラッグの今の状態（window の mouseup と、グラフの onMouseUp の両方から、1 回だけ確定するため）
  const dragRef = useRef<{ anchor: number; current: number } | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const finish = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (Math.abs(drag.current - drag.anchor) >= MIN_SELECTION_MS) {
      onSelectRef.current(Math.min(drag.anchor, drag.current), Math.max(drag.anchor, drag.current));
    }
    setAnchor(null);
    setCurrent(null);
  };

  // グラフの外でマウスを離したときも、確定する
  useEffect(() => {
    if (anchor === null) return;
    window.addEventListener("mouseup", finish);
    return () => window.removeEventListener("mouseup", finish);
  }, [anchor]);

  const timeOf = (state: ChartPointerState | undefined): number | null => {
    const value = Number(state?.activeLabel);
    return Number.isFinite(value) ? value : null;
  };

  return {
    /** 選択中の範囲（描画用）。選択していなければ null */
    selection:
      anchor !== null && current !== null
        ? { x1: Math.min(anchor, current), x2: Math.max(anchor, current) }
        : null,
    /** マウスが今ある位置の時刻。グラフの外（または一度も動いていない）なら null */
    hoverTime: (): number | null => hoverRef.current,
    handlers: {
      onMouseDown: (state: ChartPointerState | undefined) => {
        const time = timeOf(state);
        if (time === null) return;
        dragRef.current = { anchor: time, current: time };
        setAnchor(time);
        setCurrent(time);
      },
      onMouseMove: (state: ChartPointerState | undefined) => {
        const time = timeOf(state);
        hoverRef.current = time;
        if (time !== null && dragRef.current) {
          dragRef.current.current = time;
          setCurrent(time);
        }
      },
      onMouseUp: finish,
      // 外へ出ても、ドラッグは取り消さない（マウスを離したとき、window の mouseup で確定する）
      onMouseLeave: () => {
        hoverRef.current = null;
      },
    },
  };
}
