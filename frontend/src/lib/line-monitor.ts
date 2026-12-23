/**
 * ラインモニターの計算。物が 1 つ通るごとの間隔（秒）と、通過数から、状態・遅れ・差を出す（画面を持たない）。
 *
 * 判定は基準の間隔との比: 10% 超早い = 早い、10% 超遅い = 遅い、2 倍超 = かなり遅い。
 * 停止は、何も通らない時間が「停止とみなす秒数」を超えたら（長い停止の間隔は、機器が送らないため）。
 *
 * 通信なしは、何も受信しない時間が「通信なしとみなす秒数」を超えたら。ただし、そう言えるのは、物が通らない間も
 * 送ってくる機器だけ（通過数の 0 を続けて受け取ったことで分かる）。物が通ったときだけ送るセンサーは、
 * 受信がなくても停止と区別できないので、停止のままにする。
 */

export type CycleKind = "fast" | "ok" | "slow" | "verySlow";
export type LineState = CycleKind | "stop" | "offline" | "none";

/** 時刻（ミリ秒）と値 */
export interface Point {
  time: number;
  value: number;
}

export const DEFAULT_STOP_SECONDS = 25;
/** 通信なしとみなす秒数。0 は判定しない。機器は 5 秒ごとに送るので、短くしすぎない */
export const DEFAULT_OFFLINE_SECONDS = 30;
export const MIN_OFFLINE_SECONDS = 15;
export const LINE_WINDOW_MINUTES = [5, 15, 60] as const;
export const DEFAULT_LINE_WINDOW = 60;

export const STATE_LABEL: Record<LineState, string> = {
  ok: "稼働",
  fast: "早い",
  slow: "遅い",
  verySlow: "かなり遅い",
  stop: "停止",
  offline: "通信なし",
  none: "受信なし",
};

/** 状態の印（色だけに頼らないため） */
export const STATE_MARK: Record<LineState, string> = { ok: "●", fast: "▲", slow: "▼", verySlow: "■", stop: "■", offline: "?", none: "—" };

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

/** 機器からの受信の様子 */
export interface Reception {
  /** 通信なし */
  lost: boolean;
  /** ここまでは機器が生きていたと分かる時刻（停止は、この時刻までに通過がなかったときだけ言う） */
  confirmedAt: number;
}

/** lastPass = いちばん新しい通過の時刻、latest = 今の間隔（直近の数個の中央値）。判定は、通信なし → 停止 → 基準との比較 の順 */
export function lineStatus(lastPass: number | null, latest: number | null, base: number | null, now: number, stopSeconds: number, reception: Reception = { lost: false, confirmedAt: now }): LineStatus {
  const idleSeconds = lastPass === null ? null : Math.max(0, (now - lastPass) / 1000);
  if (reception.lost) return { state: "offline", idleSeconds };
  if (lastPass === null) return { state: "none", idleSeconds };
  if (reception.confirmedAt - lastPass > stopSeconds * 1000) return { state: "stop", idleSeconds };
  return { state: latest === null || base === null ? "ok" : cycleKind(latest, base), idleSeconds };
}

/**
 * 物が通らない間も送ってくるか（通過数の 0 が、短い間隔で届いたことがあるか）。
 * 間隔は、通信なしとみなす秒数の 2/3 まで。秒数ぎりぎりの間隔で送る機器は、少し遅れただけで通信なしになるので含めない。
 */
export function sendsWhileIdle(counts: readonly Point[], offlineSeconds: number): boolean {
  const sorted = [...counts].sort((a, b) => a.time - b.time);
  return sorted.some((p, i) => i > 0 && p.value === 0 && p.time - sorted[i - 1].time <= (offlineSeconds * 1000 * 2) / 3);
}

/**
 * 遅かった間隔（基準の 10% 超）。停止や通信なしをまたいで届いた間隔は、遅れに数えない（二重に数えない）。
 * またいだかは、受信の「基準の間隔ひとつ分」前が excluded の中かで見る。停止が表示期間より前から続いていて、
 * 間隔が期間より長いときも外せる。
 */
export function slowPoints(points: readonly Point[], base: number, excluded: readonly Range[] = []): Point[] {
  return points.filter((p) => p.value > base * 1.1 && !excluded.some((r) => p.time - base * 1000 > r.from && p.time - base * 1000 < r.to));
}

/** 停止と遅れで失った時間の合計（秒）と回数。停止は止まっていた時間の全部、遅れは基準との差を数える */
export function lostSeconds(points: readonly Point[], base: number, stops: readonly Range[] = [], offline: readonly Range[] = []): { seconds: number; times: number } {
  const slow = slowPoints(points, base, [...stops, ...offline]);
  const slowSeconds = slow.reduce((sum, p) => sum + (p.value - base), 0);
  const stopSeconds = stops.reduce((sum, s) => sum + (s.to - s.from) / 1000, 0);
  return { seconds: slowSeconds + stopSeconds, times: slow.length + stops.length };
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

/** 時刻（ミリ秒）の範囲 */
export interface Range {
  from: number;
  to: number;
}

/**
 * 表示期間の中で、times の間が seconds を超えて空いた範囲。期間の端も見る。times は期間内の時刻（順は問わない）。
 * 通過の時刻を渡すと停止、受信の時刻を渡すと通信なしの範囲になる。
 */
export function gapRanges(times: readonly number[], from: number, now: number, seconds: number): Range[] {
  const marks = [from, ...[...times].sort((a, b) => a - b), now];
  return marks.slice(1).map((to, i) => ({ from: marks[i], to })).filter((range) => range.to - range.from > seconds * 1000);
}

/** ranges から cuts の時間を除いた残り（停止の範囲から、通信なしの時間を除くため） */
export function excludeRanges(ranges: readonly Range[], cuts: readonly Range[]): Range[] {
  return cuts.reduce<Range[]>(
    (rest, cut) =>
      rest.flatMap((r) =>
        [
          { from: r.from, to: Math.min(r.to, cut.from) },
          { from: Math.max(r.from, cut.to), to: r.to },
        ].filter((piece) => piece.to > piece.from),
      ),
    [...ranges],
  );
}
