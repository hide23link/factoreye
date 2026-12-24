/**
 * 期間を、スマホの画面の言い方にする。直近は「今までの 6時間」、固定は「固定：12/24 08:00 〜 …」。
 *
 * 【誰が使うか】HomeScreen・期間の画面・部品を大きく見る画面。
 */
import { describeDuration } from "../../lib/graph-period";
import { describeRange, type TimeRange } from "../../lib/timeRange";

export const periodText = (range: TimeRange) => (range.mode === "relative" ? `今までの ${describeDuration(range.durationMs)}` : `固定：${describeRange(range)}`);
