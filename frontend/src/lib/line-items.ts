/**
 * 号機の項目（測定値・運転信号・異常コード）の今の値と、範囲外・異常・停止信号だった区間（画面を持たない）。
 *
 * 値はセンサーとして受ける。上限・下限は、センサーの今のアラームしきい値（軽故障・重故障の内側のほう）を使う。
 * 信号は変わったときだけ送る機器もあるので、「次に違う値が届くまで、前の値が続いている」とみなす。
 *
 * 【誰が使うか】lib/line-state.ts（号機の状態）と、components/line/ の部品（表示）。
 */
import type { LineItem, Sensor } from "../types";
import type { Sample } from "./line-data";

export type ItemSensor = Pick<Sensor, "unit" | "thresholdMinWarning" | "thresholdMinCritical" | "thresholdMaxWarning" | "thresholdMaxCritical">;

export interface ItemSource {
  item: LineItem;
  /** 未指定・削除されたセンサーは undefined */
  sensor: ItemSensor | undefined;
  /** 読んだ区間の集計（古い順） */
  samples: Sample[];
  /** いちばん新しい受信（読んだ期間より前のこともある） */
  latest: { time: number; value: number } | undefined;
  /** 定期的に送ると分かっている（短い期間しか読まないライン一覧が渡す） */
  steady?: boolean;
}

/** 範囲外・異常・停止信号だった区間 */
export interface ItemRecord {
  from: number;
  to: number;
  /** 範囲外は "high" / "low"、異常はコード、停止信号は "stop" */
  key: string;
  /** 区間でいちばん外れた値（異常はコード） */
  worst: number;
  /** 今も続いている */
  ongoing: boolean;
  /** 正常な値が届いて終わった（通信なしで途切れたものは false） */
  recovered: boolean;
}

export interface ItemView extends ItemSource {
  /** 今の値。通信なし・未受信・未設定は null */
  value: number | null;
  /** 今、範囲外・異常・停止信号 */
  bad: boolean;
  text: string;
  unit: string;
  lo: number | null;
  hi: number | null;
  records: ItemRecord[];
}

interface Limits {
  lo: number | null;
  hi: number | null;
}

export function limitsOf(sensor: ItemSensor | undefined): Limits {
  const known = (values: (number | null | undefined)[]) => values.filter((v): v is number => typeof v === "number");
  const lows = known([sensor?.thresholdMinWarning, sensor?.thresholdMinCritical]);
  const highs = known([sensor?.thresholdMaxWarning, sensor?.thresholdMaxCritical]);
  return { lo: lows.length > 0 ? Math.max(...lows) : null, hi: highs.length > 0 ? Math.min(...highs) : null };
}

export function formatValue(value: number): string {
  const size = Math.abs(value);
  return String(Number(value.toFixed(size >= 100 ? 0 : size >= 10 ? 1 : 2)));
}

export function rangeText({ lo, hi, unit }: Limits & { unit: string }): string {
  if (lo !== null && hi !== null) return `${formatValue(lo)}〜${formatValue(hi)}${unit}`;
  if (hi !== null) return `上限 ${formatValue(hi)}${unit}`;
  return lo !== null ? `下限 ${formatValue(lo)}${unit}` : "範囲の指定なし";
}

/** 異常コードの名前。codes の例: "1=過負荷, 2=扉が開"（全角でもよい） */
export function codeName(codes: string, code: number): string {
  const pairs = codes.normalize("NFKC").split(/[,、]/).map((part) => part.split("="));
  return pairs.find(([key]) => key.trim() !== "" && Number(key) === code)?.[1]?.trim() || `コード${code}`;
}

/** その値（区間の最小・最大）が、正常でなければ区間の種類。正常なら null */
function badKey(kind: LineItem["kind"], { min, max }: { min: number; max: number }, { lo, hi }: Limits): string | null {
  if (kind === "run") return min < 0.5 ? "stop" : null;
  if (kind === "alarm") {
    const code = Math.round(max) || Math.round(min);
    return code === 0 ? null : String(code);
  }
  if (hi !== null && max > hi) return "high";
  return lo !== null && min < lo ? "low" : null;
}

function currentValue({ item, samples, latest }: ItemSource, width: number): number | null {
  const last = samples.at(-1);
  if (latest && (!last || latest.time >= last.time - (width * 1000) / 2)) return latest.value;
  if (!last) return null;
  return item.kind === "run" ? last.min : item.kind === "alarm" ? last.max : last.avg;
}

type Point = { time: number; min: number; max: number };

function recordsOf(kind: LineItem["kind"], points: readonly Point[], limits: Limits, until: number): ItemRecord[] {
  const records: ItemRecord[] = [];
  let open: ItemRecord | null = null;
  for (const point of points) {
    const key = badKey(kind, point, limits);
    if (open && key !== open.key) {
      records.push({ ...open, to: point.time, recovered: key === null });
      open = null;
    }
    if (key === null) continue;
    const worst: number = key === "low" ? point.min : point.max;
    if (!open) open = { from: point.time, to: point.time, key, worst, ongoing: false, recovered: false };
    else open.worst = key === "low" ? Math.min(open.worst, worst) : Math.max(open.worst, worst);
  }
  if (open) records.push({ ...open, to: until, ongoing: true });
  return records;
}

interface ReadOptions {
  /** 記録を数え始める時刻（今の直の始まり） */
  from: number;
  /** 値が分かる最後の時刻（通信なしなら、最後の受信） */
  until: number;
  lost: boolean;
  /** 読んだ区間の幅（秒） */
  width: number;
}

export function readItem(source: ItemSource, { from, until, lost, width }: ReadOptions): ItemView {
  const { item, sensor, samples, latest } = source;
  const limits = limitsOf(sensor);
  const unit = sensor && sensor.unit !== "-" ? sensor.unit : "";
  const value = !sensor || lost ? null : currentValue(source, width);
  const points: Point[] = [...samples];
  const point = (time: number, v: number) => points.push({ time, min: v, max: v });
  if (latest && latest.time > (samples.at(-1)?.time ?? Number.NEGATIVE_INFINITY)) point(latest.time, latest.value);
  if (value !== null) point(until, value);
  const records = sensor
    ? recordsOf(item.kind, points, limits, until)
        .filter((r) => r.to > from || r.ongoing)
        .map((r) => ({ ...r, from: Math.max(r.from, from), ongoing: r.ongoing && !lost }))
    : [];
  const bad = value !== null && badKey(item.kind, { min: value, max: value }, limits) !== null;
  return { ...source, value, bad, unit, ...limits, records, text: itemText(item, sensor, value, unit) };
}

function itemText(item: LineItem, sensor: ItemSensor | undefined, value: number | null, unit: string): string {
  if (!sensor) return "未設定";
  if (value === null) return "—";
  if (item.kind === "run") return value < 0.5 ? "停止" : "運転";
  if (item.kind === "alarm") return Math.round(value) === 0 ? "異常なし" : codeName(item.codes, Math.round(value));
  return `${formatValue(value)}${unit}`;
}
