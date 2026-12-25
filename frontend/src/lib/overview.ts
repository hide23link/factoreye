/**
 * 全体監視（管制塔のように、全部の機器の様子を 1 画面で見る）の計算。
 * 機器ごと（機器に属さないセンサーは 1 つずつ）に「札」を作り、警報・注意・正常・未受信の欄に分ける。
 *
 * 札の状態の決め方（上ほど優先）:
 * - 警報: 重故障のアラームが未解決、または最新の値が重故障のしきい値の外
 * - 注意: 軽故障のアラームが未解決、最新の値が軽故障のしきい値の外、またはどれかのセンサーの受信が止まっている（isStale）
 * - 未受信: どのセンサーにも、まだ受信が無い
 * - 正常: それ以外
 *
 * 無効にしたセンサー（enabled が false）は、札に入れない。
 *
 * 値の桁・経過時間・1 時間の変化・種類の切り替え（温度・CO2 など）の文字づくりも、ここにまとめる
 * （全体監視の画面・配置図・機器の札で、同じ見え方にするため）。
 *
 * 【誰が使うか】components/OverviewPage.tsx、components/widgets/FloorPlanWidget.tsx、DeviceTreeWidget.tsx、App.tsx（上の帯）。
 */
import { classifySeverity } from "./severity";
import type { Alarm, Reading, Sensor } from "../types";
import { displayUnit } from "./units";

export type StripState = "critical" | "warning" | "normal" | "never";

/** 普段の送信間隔が分からないセンサー（登録したばかりなど）を「受信なし」とみなすまでの時間 */
export const UNKNOWN_STALE_MS = 15 * 60_000;
/** 間隔の短い機器でも、これより早くは「受信なし」にしない（WiFi の短い切断や、まとめて送る機器で出さないため） */
export const MIN_STALE_MS = 5 * 60_000;
/** 普段の間隔の何倍受信が無ければ、止まったとみなすか（1、2 回の抜けでは出さない） */
const MISSED_SENDS = 3;

/** 最後の受信から、これより長くたつと「受信なし（止まっている）」とみなす時間（ミリ秒） */
export function staleAfterMs(usualIntervalSeconds: number | null | undefined): number {
  if (usualIntervalSeconds == null) return UNKNOWN_STALE_MS;
  return Math.max(MIN_STALE_MS, usualIntervalSeconds * 1000 * MISSED_SENDS);
}

/**
 * 最後の受信（無ければ undefined）が古すぎて、今の様子が分からないか。
 * 普段の送信間隔は、測定値に付いていればそれを使う。1 センサーだけを取る部品は hooks/useCurrentReading.ts を使う
 */
export function isStale(latest: Reading | undefined, now: number): boolean {
  return latest === undefined || now - new Date(latest.recordedAt).getTime() > staleAfterMs(latest.usualIntervalSeconds);
}

/** 札の中の 1 センサー分 */
export interface StripSensor {
  sensor: Sensor;
  latest: Reading | null;
  level: "critical" | "warning" | "normal";
}

/** 1 枚の札（機器 1 台、または機器に属さないセンサー 1 つ） */
export interface Strip {
  key: string;
  title: string;
  // 機器の系統（ライン）。無ければ null
  line: string | null;
  sensors: StripSensor[];
  state: StripState;
  // 状態の理由（例: 「洋室 CO2 重故障 上限超え」「受信なし」）。正常なら null
  reason: string | null;
  // いちばん新しい受信の時刻（ミリ秒）。まだ無ければ null
  lastTime: number | null;
}

const STATE_ORDER: Record<StripState, number> = { critical: 0, warning: 1, normal: 2, never: 3 };

/** 未解決のアラーム（発生中・確認済み）を、センサーごとに一番重いものにまとめる */
function worstAlarmBySensor(alarms: ReadonlyArray<Alarm>): Map<string, Alarm> {
  const worst = new Map<string, Alarm>();
  for (const alarm of alarms) {
    if (alarm.status === "resolved") continue;
    const current = worst.get(alarm.sensorId);
    if (!current || (current.severity === "warning" && alarm.severity === "critical")) worst.set(alarm.sensorId, alarm);
  }
  return worst;
}

/** 札を作って、状態の重い順（同じ状態なら名前順）に並べる */
export function buildStrips(
  sensors: ReadonlyArray<Sensor>,
  latest: ReadonlyArray<Reading>,
  alarms: ReadonlyArray<Alarm>,
  now: number,
): Strip[] {
  const latestBySensor = new Map(latest.map((reading) => [reading.sensorId, reading]));
  const alarmBySensor = worstAlarmBySensor(alarms);
  const groups = new Map<string, { title: string; line: string | null; sensors: Sensor[] }>();
  for (const sensor of sensors) {
    if (!sensor.enabled) continue;
    const key = sensor.deviceId ? `device:${sensor.deviceId}` : `sensor:${sensor.id}`;
    const group = groups.get(key) ?? { title: sensor.deviceName ?? sensor.name, line: sensor.deviceLine ?? null, sensors: [] };
    group.sensors.push(sensor);
    groups.set(key, group);
  }

  const strips = [...groups.entries()].map(([key, group]): Strip => {
    const items = group.sensors.map((sensor): StripSensor => {
      const reading = latestBySensor.get(sensor.id) ?? null;
      return { sensor, latest: reading, level: reading ? classifySeverity(reading.value, sensor) : "normal" };
    });
    const times = items.flatMap((item) => (item.latest ? [new Date(item.latest.recordedAt).getTime()] : []));
    const lastTime = times.length > 0 ? Math.max(...times) : null;
    const { state, reason } = judgeStrip(items, alarmBySensor, lastTime, now);
    return { key, title: group.title, line: group.line, sensors: items, state, reason, lastTime };
  });

  return strips.sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.title.localeCompare(b.title, "ja"));
}

/** 札の状態と理由を決める（上の説明の優先順位） */
function judgeStrip(
  items: ReadonlyArray<StripSensor>,
  alarmBySensor: Map<string, Alarm>,
  lastTime: number | null,
  now: number,
): { state: StripState; reason: string | null } {
  if (lastTime === null) return { state: "never", reason: "まだ受信がありません" };
  const withAlarm = (severity: Alarm["severity"]) =>
    items.find((item) => alarmBySensor.get(item.sensor.id)?.severity === severity || item.level === severity);
  const critical = withAlarm("critical");
  if (critical) return { state: "critical", reason: `${critical.sensor.name} 重故障` };
  const warning = withAlarm("warning");
  if (warning) return { state: "warning", reason: `${warning.sensor.name} 軽故障` };
  // 機器の中の 1 センサーだけ止まっても気づけるよう、センサーごとに見る（まだ一度も受信の無いセンサーは除く）
  const stopped = items.find((item) => item.latest && isStale(item.latest, now));
  if (stopped) return { state: "warning", reason: items.length > 1 ? `${stopped.sensor.name} 受信なし` : "受信なし" };
  return { state: "normal", reason: null };
}

/** 札の数を、状態ごとに数える（見出しの「警報 1・注意 2」用） */
export function countStates(strips: ReadonlyArray<Strip>): Record<StripState, number> {
  const counts: Record<StripState, number> = { critical: 0, warning: 0, normal: 0, never: 0 };
  for (const strip of strips) counts[strip.state] += 1;
  return counts;
}

/** 経過時間の短い文字（例: 12 秒前、5 分前、3 時間前、2 日前） */
export function formatAge(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} 秒前`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} 分前`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} 時間前`;
  return `${Math.round(hours / 24)} 日前`;
}

/** 経過時間の、等幅向けの短い文字（例: 12s、5m、3h、2d）。60 秒未満は秒、60 分未満は分、48 時間未満は時間、それ以上は日 */
export function formatShortAge(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}

/** 単位ごとの、値の小数の桁（℃・hPa は 1 桁、% と ppm は 0 桁）。ほかの単位は null（有効数字 4 桁） */
function decimalsOfUnit(unit: string): number | null {
  if (unit === "℃" || unit === "°C" || unit === "hPa") return 1;
  if (unit === "%" || unit === "ppm") return 0;
  return null;
}

/** 値の文字（例: 22.4、49、1012.4）。桁は単位で決め、決められない単位は有効数字 4 桁。丸めて 0 になる負の値は「-0」でなく「0」 */
export function formatSensorNumber(value: number, unit: string): string {
  const decimals = decimalsOfUnit(unit);
  // 1000 以上は整数まで出す（有効数字 4 桁で切ると、123456789 が 123500000 と別の値に見える）
  if (decimals === null) return String(Math.abs(value) >= 1000 ? Math.round(value) : Number(value.toPrecision(4)));
  const text = value.toFixed(decimals);
  return Number(text) === 0 ? (0).toFixed(decimals) : text;
}

/** 値に単位をつけた文字（例: 22.4℃、49%、1050ppm）。単位が 0/1 のときは付けない（「10/1」と読めてしまう） */
export function formatSensorValue(value: number, unit: string): string {
  return `${formatSensorNumber(value, unit)}${unit.trim() === "0/1" ? "" : displayUnit(unit)}`;
}

/** 1 時間の変化の文字（例: ↑0.6、↓0.2、0.0）。丸めて 0 になるときは矢印をつけない */
export function formatChange(delta: number, unit: string): string {
  const text = formatSensorNumber(Math.abs(delta), unit);
  if (Number(text) === 0) return text;
  return `${delta > 0 ? "↑" : "↓"}${text}`;
}

/**
 * 種類の切り替えに出す名前。単位から決める（例: ℃ → 温度、ppm → CO2）。知らない単位は、その単位そのもの。
 * 全角・半角の違い、%RH・°C などの書き方の違いは同じ種類にする（同じ名前のボタンが 2 つ並ばないように）。
 */
export function kindOfUnit(unit: string): string {
  // 全角を半角に、大文字小文字・前後の空白をそろえる（例: ％ → %、PPM → ppm）
  const normalized = unit.normalize("NFKC").trim().toLowerCase();
  if (["°c", "℃", "degc", "度"].includes(normalized)) return "温度";
  if (["%", "%rh", "rh"].includes(normalized)) return "湿度";
  if (normalized === "ppm") return "CO2";
  if (["hpa", "mbar"].includes(normalized)) return "気圧";
  return unit.trim() || "その他";
}

/** センサーに今ある種類を、決まった順（温度・湿度・CO2・気圧、ほかは名前順）に並べる */
export function kindsOf(sensors: ReadonlyArray<Pick<Sensor, "unit" | "enabled">>): string[] {
  const order = ["温度", "湿度", "CO2", "気圧"];
  const kinds = [...new Set(sensors.filter((s) => s.enabled).map((s) => kindOfUnit(s.unit)))];
  return kinds.sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia === -1 ? order.length : ia) - (ib === -1 ? order.length : ib) || a.localeCompare(b, "ja");
  });
}

/** 上の帯に出す「機器 N · センサー M」の数（機器に属さないセンサーは 1 つずつ数える。無効なセンサーは除く） */
export function countDevicesAndSensors(sensors: ReadonlyArray<Pick<Sensor, "id" | "enabled" | "deviceId">>): { devices: number; sensors: number } {
  const enabled = sensors.filter((sensor) => sensor.enabled);
  const devices = new Set(enabled.map((sensor) => (sensor.deviceId ? `device:${sensor.deviceId}` : `sensor:${sensor.id}`)));
  return { devices: devices.size, sensors: enabled.length };
}

/** 札の中の、選んだ種類のセンサーの値（無ければ null）と、1 時間前の値からの変化 */
export function pickKindValue(
  strip: Strip,
  kind: string,
  hourAgo: ReadonlyMap<string, number>,
): { text: string; change: string | null } | null {
  const item = strip.sensors.find((entry) => kindOfUnit(entry.sensor.unit) === kind && entry.latest);
  if (!item?.latest) return null;
  const before = hourAgo.get(item.sensor.id);
  return {
    text: formatSensorValue(item.latest.value, item.sensor.unit),
    change: before === undefined ? null : formatChange(item.latest.value - before, item.sensor.unit),
  };
}
