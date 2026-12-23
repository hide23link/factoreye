/**
 * ふつうのグラフ・複数のグラフの表示期間の操作（見出し帯の期間のプルダウン・◀ ▶・ドラッグ・ホイール）。
 * 既定は、他のグラフと同期する（sync を渡す。操作は全体の期間を変え、上の帯や他の部品もそろう）。
 * 「時間を他のグラフと同期しない」グラフ（sync を渡さない）は、そのグラフだけの期間を持つ。開いている間だけで、保存しない。
 * そのグラフだけの期間があれば、上の帯の期間（と、設定の「期間」）より優先する。計算は lib/graph-period.ts。
 *
 * 【誰が使うか】SensorGraphWidget・MultiSensorComparisonWidget。
 * 【引数】baseRange = そのグラフの、そのグラフだけの期間が無いときの範囲（設定の期間、無ければ全体の期間）。
 * now = 今の時刻（ミリ秒）。maxMs = 表示できる最長の期間。
 * resetKey = 変わったら、そのグラフだけの期間を捨てる合図（全体の期間の操作・既定の保存。useTimeRangeStore の ownPeriodKey）。
 * 例: const control = useGraphPeriod(effectiveRange(widget, dashboardRange), now, maxRangeForBuild()); → control.range をグラフに渡す
 */
import { useEffect, useId } from "react";

import {
  currentChoice,
  dragPeriod,
  isAtEarliest,
  isAtLatest,
  periodFromRange,
  periodToRange,
  selectPeriod,
  shiftPeriod,
  shownPeriod,
  type GraphPeriod,
  type PeriodChoice,
} from "../lib/graph-period";
import type { TimeRange } from "../lib/timeRange";
import { useTimeRangeStore } from "../store/useTimeRangeStore";

export interface GraphPeriodControl {
  /** 他のグラフと時間を同期するグラフか（同期するなら、選択欄に「全体に合わせる」を出さない） */
  synced: boolean;
  /** グラフが読む範囲（そのグラフだけの期間があればそれ、無ければ baseRange） */
  range: TimeRange;
  /** そのグラフだけの期間（無ければ null） */
  period: GraphPeriod | null;
  /** プルダウンの選択 */
  choice: PeriodChoice;
  /** 範囲の右端が今か（▶ を押せないか） */
  atLatest: boolean;
  /** 範囲の左端が、データの先頭（または保持期間の端）に届いたか（◀ を押せないか） */
  atEarliest: boolean;
  /** プルダウンで選ぶ。"global" は全体に合わせる（そのグラフだけの期間を消す）、数字の文字は、その長さの直近。"custom" は何もしない */
  choose: (value: string) => void;
  /** ◀（-1）・▶（1） */
  shift: (direction: -1 | 1) => void;
  /** ドラッグで指定した範囲。短すぎる動きは無視する。visibleMs = いま表示している期間の長さ */
  drag: (from: number, to: number, visibleMs: number) => void;
  /** ホイールの拡大・縮小などで求めた範囲を、そのグラフだけの期間にする */
  setRange: (range: TimeRange) => void;
}

/**
 * earliestMs = データのいちばん古い時刻の目安（センサーの登録日時。API に「最初の受信時刻」が無いので、これで判断する）。
 * 表示の左端がこれ以前なら、それより過去へは送れない（atEarliest）。分からなければ null（保持期間 maxMs だけで止める）。
 */
export function useGraphPeriod(baseRange: TimeRange, now: number, maxMs: number, earliestMs: number | null = null,
  resetKey = "",
  sync?: (range: TimeRange, how: "push" | "wheel") => void,
  widgetId?: string): GraphPeriodControl {
  // そのグラフだけの期間は、決めたときの resetKey と一緒に持つ。resetKey が変わったら（全体の期間を操作したら）、使わない
  // ウィジェット ID で store に持つ（全画面の中などで作り直しても同じ期間。表・CSV も同じ期間を使う）
  const localId = useId();
  const id = widgetId ?? localId;
  const own = useTimeRangeStore((s) => s.ownPeriods[id]);
  const setOwn = useTimeRangeStore((s) => s.setOwnPeriod);
  const ownPeriod = !sync && own?.key === resetKey ? own.period : null;
  const synced = sync !== undefined;
  // 同期に切り替えたら、前の「そのグラフだけの期間」は捨てる（同期しないに戻したとき、復活しないように）
  useEffect(() => {
    if (synced) setOwn(id, null);
  }, [synced, id, setOwn]);
  const range = ownPeriod ? periodToRange(ownPeriod) : baseRange;
  // 同期するグラフは、自分だけの期間を持たない。操作は全体の期間を変え、選択欄には今の期間の長さを出す
  const period = sync ? shownPeriod(range, now) : ownPeriod;
  const setPeriod = (next: GraphPeriod | null, how: "push" | "wheel" = "push") => {
    if (!sync) setOwn(id, next ? { period: next, key: resetKey } : null);
    else if (next) sync(periodToRange(next), how);
  };
  return {
    synced,
    range,
    period,
    choice: currentChoice(period),
    atLatest: isAtLatest(range, now),
    atEarliest: isAtEarliest(range, now, maxMs, earliestMs),
    choose: (value) => {
      if (value === "custom") return;
      setPeriod(value === "global" ? null : selectPeriod(Number(value)));
    },
    shift: (direction) => setPeriod(shiftPeriod(range, direction, now, maxMs, period?.custom ?? false)),
    drag: (from, to, visibleMs) => {
      const next = dragPeriod(from, to, visibleMs);
      if (next) setPeriod(next);
    },
    setRange: (next) => setPeriod(periodFromRange(next, now), "wheel"),
  };
}
