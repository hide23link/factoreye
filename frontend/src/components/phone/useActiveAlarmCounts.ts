/**
 * 出ているアラームの件数（危険と注意）。取得できないとき（isError）は、件数を信じない。取れるまで loaded は false。
 *
 * 【誰が使うか】AlarmBanner・全体監視・画面の操作。
 */
import { useAlarms } from "../../hooks/queries";

export function useActiveAlarmCounts() {
  const { data, isError, refetch } = useAlarms("active", 200);
  const alarms = data?.alarms ?? [];
  const critical = alarms.filter((alarm) => alarm.severity === "critical").length;
  // 合計は API の total（200 件を超えても正しい数）。内訳は取れた分で数え、残りは注意に入れる
  return { critical, warning: Math.max(0, (data?.total ?? alarms.length) - critical), loaded: data !== undefined, isError, retry: () => void refetch() };
}
