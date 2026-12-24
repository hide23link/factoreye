/** 出ているアラームの件数（危険と注意）。【誰が使うか】AlarmBanner とアラームの画面 */
import { useAlarms } from "../../hooks/queries";

export function useActiveAlarmCounts() {
  const { data } = useAlarms("active", 200);
  const alarms = data?.alarms ?? [];
  const critical = alarms.filter((alarm) => alarm.severity === "critical").length;
  // 合計は API の total（200 件を超えても正しい数）。内訳は取れた分で数え、残りは注意に入れる
  return { critical, warning: Math.max(0, (data?.total ?? alarms.length) - critical) };
}
