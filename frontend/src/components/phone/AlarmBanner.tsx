/**
 * 「危険 N 件が出ています」の帯。押すとアラームの画面へ。出ているアラームが無ければ何も出さない。取得できないときは、その旨を出す。
 *
 * 【誰が使うか】HomeScreen と全体監視。
 */
import { useActiveAlarmCounts } from "./useActiveAlarmCounts";
import { go } from "./nav";
import { Button } from "./ui";

export function AlarmBanner() {
  const { critical, warning, isError, retry } = useActiveAlarmCounts();
  if (isError) {
    return (
      <div role="alert" className="mb-2 flex items-center gap-2 rounded-[10px] border-2 border-amber-500 bg-white px-3 py-1.5">
        <span className="flex-1 font-bold text-amber-600">アラームの状況を確認できません</span>
        <Button onClick={retry}>もう一度</Button>
      </div>
    );
  }
  if (critical + warning === 0) return null;
  const text = [critical > 0 && `危険 ${critical} 件`, warning > 0 && `注意 ${warning} 件`].filter(Boolean).join("・");
  return (
    <button
      type="button"
      onClick={() => go({ name: "alarms" })}
      className={`mb-2 flex min-h-[46px] w-full items-center gap-2 rounded-[10px] border-2 bg-white px-3 py-1 text-left text-sm ${critical > 0 ? "border-red-500" : "border-amber-500"}`}
    >
      <span className="flex-1">
        <b className={critical > 0 ? "text-red-600" : "text-amber-600"}>{text}</b> が出ています
      </span>
      <span>見て確認 ›</span>
    </button>
  );
}
