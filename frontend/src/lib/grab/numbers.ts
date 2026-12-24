/**
 * つまみ（Dial・Rail）の数値の計算。
 *
 * 【誰が使うか】components/grab/Dial.tsx と Rail.tsx。しきい値の並び順は、呼ぶ画面も使う。
 */

/** min・max の内側に収める（指定の無い側は、制限なし） */
export function clamp(value: number, min = -Infinity, max = Infinity): number {
  return Math.min(max, Math.max(min, value));
}

/** step の倍数にそろえる（0.05 刻みで 0.15000000000000002 にならないように、桁も丸める） */
export function snap(value: number, step: number): number {
  const digits = Math.min(10, (String(step).split(".")[1] ?? "").length);
  return Number((Math.round(value / step) * step).toFixed(digits));
}

/** 入力欄の文字を数値にする。空欄は null、数値でなければ undefined。全角の数字も受ける */
export function parseNumber(text: string): number | null | undefined {
  const plain = text.normalize("NFKC").trim();
  if (plain === "") return null;
  const value = Number(plain);
  return Number.isFinite(value) ? value : undefined;
}

/**
 * 小さい順に並ぶ値（例: 警報の下限・注意の下限・注意の上限・警報の上限）の、index 番目が動ける範囲。
 * 未設定（null）は飛ばす。
 */
export function betweenNeighbors(values: (number | null)[], index: number, min = -Infinity, max = Infinity): { min: number; max: number } {
  const set = (value: number | null): value is number => value !== null;
  return {
    min: Math.max(min, ...values.slice(0, index).filter(set)),
    max: Math.min(max, ...values.slice(index + 1).filter(set)),
  };
}
