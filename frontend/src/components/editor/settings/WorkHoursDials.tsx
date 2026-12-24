/**
 * 勤務の始まり・終わり・昼休みの札（生産管理と、時間ごとの達成で共通）。
 *
 * 【誰が使うか】PlanDials と StripDials。
 */
import { scheduleFromConfig } from "../../../lib/production-plan";
import { ChoiceDial, Dial } from "../../grab/Dial";
import { BREAK_OPTIONS, saver, type SettingProps } from "./shared";

export function WorkHoursDials({ widget, actions }: SettingProps) {
  const schedule = scheduleFromConfig(widget.config);
  const save = saver({ widget, actions });
  // 開始を終了以降にしたときは、終了を開始の 1 時間後に直す（稼働時間が 0 にならないように）
  const changeStart = (hour: number) =>
    void actions.patchFromLatest(widget, (latest) => ({
      config: { ...latest.config, workStartHour: hour, workEndHour: Math.max(scheduleFromConfig(latest.config).endHour, hour + 1) },
    }));
  return (
    <>
      <Dial label="勤務開始（時）" value={schedule.startHour} min={0} max={23} onChange={(value) => changeStart(value ?? 8)} inStrip />
      <Dial label="勤務終了（時）" value={schedule.endHour} min={schedule.startHour + 1} max={24} onChange={(value) => save({ workEndHour: value ?? 17 })} inStrip />
      <ChoiceDial label="昼休み（12:00〜）" value={schedule.breakMinutes} options={BREAK_OPTIONS} onChange={(breakMinutes) => save({ breakMinutes })} inStrip />
    </>
  );
}
