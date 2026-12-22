const JST = "Asia/Tokyo";

/** 日本時間の「月/日」と「時:分:秒」の部品を取り出す（時・分・秒は 2 桁） */
function jstParts(ms: number) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("ja-JP", { timeZone: JST, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(ms))
      .map((part) => [part.type, part.value]),
  );
  return { month: parts.month, day: parts.day, hour: parts.hour, minute: parts.minute, second: parts.second };
}

/**
 * 横軸に日付を付けるか（モックと同じ）。範囲が 26 時間を超える、または日本時間で日をまたぐとき true。
 * 例: showsDateOnAxis(12/21 10:00, 12/22 10:00) → true（日をまたぐ）
 */
export function showsDateOnAxis(from: number, to: number): boolean {
  return to - from > 26 * 3_600_000 || jstParts(from).day !== jstParts(to).day;
}

/**
 * グラフの横軸（時刻）の表示文字列を作る（日本時間。時・分・秒は 2 桁）。
 *
 * - 日付なし（withDate = false）: 時刻だけ（例: 05:00:00）
 * - 日付あり（withDate = true）: 0:00 の目盛りだけ「12/22 00:00」。それ以外の目盛りは時刻だけ（日付が全部の目盛りに並ぶと、文字が混み合う）
 *
 * 【誰が使うか】SensorGraphWidget と MultiSensorComparisonWidget（グラフの横軸の文字）。withDate は showsDateOnAxis で決める。
 */
export function formatChartTime(ms: number, withDate: boolean): string {
  const { month, day, hour, minute, second } = jstParts(ms);
  if (withDate && hour === "00" && minute === "00") return `${month}/${day} 00:00`;
  return `${hour}:${minute}:${second}`;
}

/**
 * 表示している範囲の文字（日本時間）。例: 「12/22 04:19 〜 12/22 10:19（JST）」。見出し帯の下の行で使う
 */
export function formatRangeJst(from: number, to: number): string {
  const label = (ms: number) => {
    const { month, day, hour, minute } = jstParts(ms);
    return `${month}/${day} ${hour}:${minute}`;
  };
  return `${label(from)} 〜 ${label(to)}（JST）`;
}

/** 最後の受信を、日本時間の「月/日 時:分」にする。受信がまだなら「まだ受信なし」。 */
export function formatLastReceived(iso: string | null): string {
  if (!iso) return "まだ受信なし";
  return new Date(iso).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
