/**
 * ラインモニターの計算。物が 1 つ通るごとの間隔（秒）と、通過数から、状態・遅れ・差を出す（画面を持たない）。
 *
 * 判定は基準の間隔との比: 10% 超早い = 早い、10% 超遅い = 遅い、2 倍超 = かなり遅い。
 * 停止は、何も通らない時間が「停止とみなす秒数」を超えたら（長い停止の間隔は、機器が送らないため）。
 */

export type CycleKind = "fast" | "ok" | "slow" | "verySlow";
export type LineState = CycleKind | "stop" | "none";

/** 時刻（ミリ秒）と値 */
export interface Point {
  time: number;
  value: number;
}

export const DEFAULT_STOP_SECONDS = 25;
export const LINE_WINDOW_MINUTES = [5, 15, 60] as const;
export const DEFAULT_LINE_WINDOW = 60;

export const STATE_LABEL: Record<LineState, string> = {
  ok: "稼働",
  fast: "早い",
  slow: "遅い",
  verySlow: "かなり遅い",
  stop: "停止",
  none: "受信なし",
};

/** 状態の印（色だけに頼らないため） */
export const STATE_MARK: Record<LineState, string> = { ok: "●", fast: "▲", slow: "▼", verySlow: "■", stop: "■", none: "—" };

export function cycleKind(value: number, base: number): CycleKind {
  if (value > base * 2) return "verySlow";
  if (value > base * 1.1) return "slow";
  if (value < base * 0.9) return "fast";
  return "ok";
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export interface LineStatus {
  state: LineState;
  /** 最後に物が通ってからの秒数（一度も通っていなければ null） */
  idleSeconds: number | null;
}

/** lastPass = いちばん新しい通過の時刻、latest = 今の間隔（直近の数個の中央値） */
export function lineStatus(lastPass: number | null, latest: number | null, base: number | null, now: number, stopSeconds: number): LineStatus {
  if (lastPass === null) return { state: "none", idleSeconds: null };
  const idleSeconds = Math.max(0, (now - lastPass) / 1000);
  if (idleSeconds > stopSeconds) return { state: "stop", idleSeconds };
  return { state: latest === null || base === null ? "ok" : cycleKind(latest, base), idleSeconds };
}

/** 基準より遅かった分の合計（秒） */
export function lostSeconds(points: readonly Point[], base: number): { seconds: number; times: number } {
  const slow = points.filter((p) => p.value > base * 1.1);
  return { seconds: slow.reduce((sum, p) => sum + (p.value - base), 0), times: slow.length };
}

/** その時刻までに通った数（points は通過数の受信。値が個数） */
export function countUntil(points: readonly Point[], time: number): number {
  return points.reduce((sum, p) => (p.time <= time ? sum + p.value : sum), 0);
}

/** 最初の通過（start）から、基準の間隔で 1 個ずつ流れた場合の、その時刻までの数 */
export function planCount(start: number, base: number, time: number): number {
  return time < start ? 0 : Math.floor((time - start) / (base * 1000)) + 1;
}

/** 狭い札に出す名前。長ければ末尾のかっこ書きを外し、それでも長ければ省く */
export function shortName(name: string, max: number): string {
  const short = name.length > max ? name.replace(/[（(][^（()）]*[）)]$/, "").trim() || name : name;
  return short.length > max ? `${short.slice(0, max - 1)}…` : short;
}

/** 同じ判定の間隔が、途切れず続く区間 */
export interface CycleRun {
  kind: CycleKind;
  from: number;
  to: number;
  values: number[];
  /** 前の区間から途切れず続いているか */
  joined: boolean;
}

/** 間隔の受信（古い順）を、区間にまとめる。停止をはさむと区間を分ける */
export function cycleRuns(cycles: readonly Point[], base: number, stopSeconds: number): CycleRun[] {
  const runs: CycleRun[] = [];
  let previous: number | null = null;
  for (const { time, value } of cycles) {
    const joined = previous !== null && time - previous <= (stopSeconds + value) * 1000;
    const kind = cycleKind(value, base);
    const last = runs[runs.length - 1];
    if (joined && last.kind === kind) {
      last.to = time;
      last.values.push(value);
    } else {
      runs.push({ kind, from: joined ? (previous as number) : time - value * 1000, to: time, values: [value], joined });
    }
    previous = time;
  }
  return runs;
}

/** 表示期間の中で、何も通らない時間が stopSeconds を超えた範囲。passes は期間内の通過の時刻（順は問わない）。期間の端も見る */
export function stopRanges(passes: readonly number[], from: number, now: number, stopSeconds: number): { from: number; to: number }[] {
  const marks = [from, ...[...passes].sort((a, b) => a - b), now];
  return marks.slice(1).map((to, i) => ({ from: marks[i], to })).filter((range) => range.to - range.from > stopSeconds * 1000);
}
