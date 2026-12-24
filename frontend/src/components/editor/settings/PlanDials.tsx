/**
 * 生産管理の数字の札: 1 日の目標と勤務時間。
 *
 * 【誰が使うか】下の棚。
 */
import { planPerWorkHour, scheduleFromConfig, totalWorkMinutes } from "../../../lib/production-plan";
import { Dial } from "../../grab/Dial";
import { saver, type SettingProps } from "./shared";
import { WorkHoursDials } from "./WorkHoursDials";

export function PlanDials({ widget, actions }: SettingProps) {
  const target = widget.config.dailyTarget ?? null;
  const schedule = scheduleFromConfig(widget.config);
  const save = saver({ widget, actions });
  return (
    <>
      <Dial
        label="1日の目標"
        value={target}
        min={0}
        step={50}
        unit="個"
        allowEmpty
        emptyText="未設定"
        onChange={(value) => save({ dailyTarget: value ?? undefined })}
        inStrip
      />
      <WorkHoursDials widget={widget} actions={actions} />
      {target !== null && target > 0 && (
        <p className="shrink-0 whitespace-nowrap text-xs text-gray-500">
          稼働 {(totalWorkMinutes(schedule) / 60).toFixed(1)} 時間 → 1時間あたり {Math.round(planPerWorkHour(target, schedule)).toLocaleString("ja-JP")} 個
        </p>
      )}
    </>
  );
}
