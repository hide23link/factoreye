/**
 * センサーの「種類名」（温度・電波強度など）の決め方。グラフの縦軸の名前（「温度 (℃)」）に使う。
 * センサーに種類の項目は無いので、種類名は**単位だけ**から決める（1 対 1 で迷わないものだけ。名前の言葉では決めない）。
 * 単位から決まらないもの（% など）は、種類名を作らず、単位だけを軸の名前にする（例: 「%」）。
 *
 * 【誰が使うか】SensorGraphWidget・MultiSensorComparisonWidget（graph-parts の axisName に渡す名前を決める）。
 * 例: sensorKindLabel("°C") → "温度"、axisSensorNames([電波強度 6 本], 表示名) → ["電波強度"]
 */

/** 単位 → 種類名（° の有無・大文字小文字は同じ単位として扱う） */
const KIND_BY_UNIT: Record<string, string> = {
  "℃": "温度",
  "°c": "温度",
  hpa: "気圧",
  dbm: "電波強度",
  v: "電圧",
  a: "電流",
  lx: "照度",
  lux: "照度",
};

/** 単位の比較用の形（前後の空白を除き、小文字にする） */
const normalizeUnit = (unit: string) => unit.trim().toLowerCase();

/** 単位から決まる種類名。決まらなければ null */
export function sensorKindLabel(unit: string): string | null {
  return KIND_BY_UNIT[normalizeUnit(unit)] ?? null;
}

/**
 * 縦軸の名前に使う名前の一覧（axisName の第 1 引数）。軸に載るセンサーの単位がすべて同じで空でないとき:
 *   種類名が決まる → その種類名 1 つ（例: ["電波強度"]）
 *   決まらない（% など）→ 空の一覧（軸の名前は単位だけになる）
 * 単位が混ざる・単位が無いときは、表示名の一覧（names）のまま返す（連結・短縮は axisName が行う）。
 */
export function axisSensorNames(units: string[], names: string[]): string[] {
  const first = normalizeUnit(units[0] ?? "");
  if (first === "" || !units.every((unit) => normalizeUnit(unit) === first)) return names;
  const kind = sensorKindLabel(units[0]);
  return kind ? [kind] : [];
}
