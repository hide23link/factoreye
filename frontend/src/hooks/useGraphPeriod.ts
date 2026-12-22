/**
 * ふつうのグラフ・複数のグラフの、そのグラフだけの表示期間（見出し帯の期間のプルダウン・◀ ▶・ドラッグ・ホイール）。
 * 状態は、このグラフを開いている間だけ持つ（保存しない。開き直すと、全体の期間に戻る）。
 * そのグラフだけの期間があれば、ダッシュボード全体の期間（と、設定の「期間」）より優先する。計算は lib/graph-period.ts。
 *
 * 【誰が使うか】SensorGraphWidget・MultiSensorComparisonWidget。
 * 【引数】baseRange = そのグラフの、そのグラフだけの期間が無いときの範囲（設定の期間、無ければ全体の期間）。
 * now = 今の時刻（ミリ秒）。maxMs = 表示できる最長の期間。
 * 例: const control = useGraphPeriod(effectiveRange(widget, dashboardRange), now, maxRangeForBuild()); → control.range をグラフに渡す
 */
import { useState } from "react";

import {
  currentChoice,
  dragPeriod,
  isAtLatest,
  periodFromRange,
  periodToRange,
  selectPeriod,
  shiftPeriod,
  type GraphPeriod,
  type PeriodChoice,
} from "../lib/graph-period";
import type { TimeRange } from "../lib/timeRange";

export interface GraphPeriodControl {
  /** グラフが読む範囲（そのグラフだけの期間があればそれ、無ければ baseRange） */
  range: TimeRange;
  /** そのグラフだけの期間（無ければ null） */
  period: GraphPeriod | null;
  /** プルダウンの選択 */
  choice: PeriodChoice;
  /** 範囲の右端が今か（▶ を押せないか） */
  atLatest: boolean;
  /** プルダウンで選ぶ。"global" は全体に合わせる（そのグラフだけの期間を消す）、数字の文字は、その長さの直近。"custom" は何もしない */
  choose: (value: string) => void;
  /** ◀（-1）・▶（1） */
  shift: (direction: -1 | 1) => void;
  /** ドラッグで指定した範囲。短すぎる動きは無視する。visibleMs = いま表示している期間の長さ */
  drag: (from: number, to: number, visibleMs: number) => void;
  /** ホイールの拡大・縮小などで求めた範囲を、そのグラフだけの期間にする */
  setRange: (range: TimeRange) => void;
}

export function useGraphPeriod(baseRange: TimeRange, now: number, maxMs: number): GraphPeriodControl {
  const [period, setPeriod] = useState<GraphPeriod | null>(null);
  const range = period ? periodToRange(period) : baseRange;
  return {
    range,
    period,
    choice: currentChoice(period),
    atLatest: isAtLatest(range, now),
    choose: (value) => {
      if (value === "custom") return;
      setPeriod(value === "global" ? null : selectPeriod(Number(value)));
    },
    shift: (direction) => setPeriod(shiftPeriod(range, direction, now, maxMs, period?.custom ?? false)),
    drag: (from, to, visibleMs) => {
      const next = dragPeriod(from, to, visibleMs);
      if (next) setPeriod(next);
    },
    setRange: (next) => setPeriod(periodFromRange(next, now)),
  };
}
