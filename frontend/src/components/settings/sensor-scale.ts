/**
 * センサーのしきい値の帯の目盛りと、「上限」「下限」の札を置いたときの初めの値の計算（画面を持たない）。
 *
 * 【誰が使うか】SensorCard.tsx。
 */
import { clamp, snap } from "../../lib/grab/numbers";
import type { Sensor } from "../../types";

/** しきい値を、小さい順に並べた項目名（隣のつまみを越えないように使う） */
export const LIMIT_KEYS = ["thresholdMinCritical", "thresholdMinWarning", "thresholdMaxWarning", "thresholdMaxCritical"] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

export const LIMIT_LABEL: Record<LimitKey, string> = {
  thresholdMinCritical: "重故障の下限",
  thresholdMinWarning: "軽故障の下限",
  thresholdMaxWarning: "軽故障の上限",
  thresholdMaxCritical: "重故障の上限",
};

export interface Scale {
  min: number;
  max: number;
  step: number;
}

/** 切りのよい、value 以上の値 */
function niceCeil(value: number): number {
  const unit = 10 ** Math.floor(Math.log10(value));
  const found = [1, 1.5, 2, 3, 5, 7.5, 10].find((factor) => factor * unit >= value) ?? 10;
  return Number((found * unit).toPrecision(3));
}

/** しきい値と今の値が入る目盛り。どれも無ければ 0〜100 */
export function sensorScale(sensor: Sensor, value: number | null): Scale {
  const values = [...LIMIT_KEYS.map((key) => sensor[key]), value].filter((v): v is number => v !== null);
  const widen = (size: number) => (size > 0 ? niceCeil(size * 1.25) : 0);
  const min = -widen(Math.max(0, ...values.map((v) => -v)));
  const max = widen(Math.max(0, ...values)) || (min < 0 ? 0 : 100);
  return { min, max, step: 10 ** Math.floor(Math.log10((max - min) / 100)) };
}

export type Side = "upper" | "lower";

/** 今の値から離す長さ（目盛りの幅に対する割合）。付けた瞬間にアラームにならないように */
const AWAY = { Warning: 0.1, Critical: 0.2 };

/** 足りない側のしきい値を足すための変更。両方とも付いていれば null。value = 今の値（分からなければ null） */
export function addLimits(sensor: Sensor, side: Side, { min, max, step }: Scale, value: number | null = null): Partial<Pick<Sensor, LimitKey>> | null {
  const upper = side === "upper";
  // [軽故障, 重故障, 目盛りの中の位置]
  const pairs: [LimitKey, number][] = upper
    ? [["thresholdMaxWarning", 0.75], ["thresholdMaxCritical", 0.9]]
    : [["thresholdMinWarning", 0.2], ["thresholdMinCritical", 0.1]];
  if (pairs.every(([key]) => sensor[key] !== null)) return null;
  const next = { ...sensor };
  for (const [key, share] of pairs) {
    if (next[key] !== null) continue;
    const index = LIMIT_KEYS.indexOf(key);
    const set = (keys: readonly LimitKey[]) => keys.map((k) => next[k]).filter((v): v is number => v !== null);
    const placed = min + (max - min) * share;
    const margin = (max - min) * AWAY[key.endsWith("Critical") ? "Critical" : "Warning"];
    const start = value === null ? placed : upper ? Math.max(placed, value + margin) : Math.min(placed, value - margin);
    next[key] = clamp(snap(start, step), Math.max(-Infinity, ...set(LIMIT_KEYS.slice(0, index))), Math.min(Infinity, ...set(LIMIT_KEYS.slice(index + 1))));
  }
  return Object.fromEntries(pairs.filter(([key]) => sensor[key] === null).map(([key]) => [key, next[key]]));
}

/**
 * 空のしきい値に − ＋ を押したときの初めの値。addLimits と同じ位置にし、今の値が分かれば、そこから離す
 * （置いた値を保存した瞬間にアラームにならないように）。
 */
export function startLimit(sensor: Sensor, key: LimitKey, value: number | null): number {
  const scale = sensorScale(sensor, value);
  const upper = key.startsWith("thresholdMax");
  const critical = key.endsWith("Critical");
  const placed = addLimits({ ...sensor, [key]: null }, upper ? "upper" : "lower", scale)?.[key] ?? 0;
  if (value === null) return placed;
  const margin = (scale.max - scale.min) * (critical ? 0.2 : 0.1);
  const away = snap(upper ? value + margin : value - margin, scale.step);
  return insideOrder(sensor, key, upper ? Math.max(placed, away) : Math.min(placed, away), value, scale);
}

/** 注意（軽故障）が危険（重故障）より先に出るように、同じ側のもう一方と重なる値をずらす */
function insideOrder(sensor: Sensor, key: LimitKey, start: number, value: number | null, scale: Scale): number {
  const critical = key.endsWith("Critical");
  const other = sensor[(critical ? key.replace("Critical", "Warning") : key.replace("Warning", "Critical")) as LimitKey];
  if (other === null) return start;
  const sign = key.startsWith("thresholdMax") ? 1 : -1;
  const gap = (scale.max - scale.min) * 0.1;
  if (critical) return (start - other) * sign > 0 ? start : snap(other + sign * gap, scale.step);
  if ((other - start) * sign > 0) return start;
  const room = value !== null && (other - value) * sign > 0;
  return snap(room ? (value + other) / 2 : other - sign * gap, scale.step);
}
