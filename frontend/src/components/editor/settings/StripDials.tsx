/**
 * 時間ごとの達成の数字の札: 判定の方法・1 マスの長さ・最大の間隔や 1 時間の目標・勤務時間。
 *
 * 【誰が使うか】下の棚。
 */
import { STRIP_BUCKET_OPTIONS, bucketTarget, formatTargetNumber, stripSettingsFromConfig } from "../../../lib/target-strip";
import { ChoiceDial, Dial } from "../../grab/Dial";
import { saver, type SettingProps } from "./shared";
import { WorkHoursDials } from "./WorkHoursDials";

const BUCKET_OPTIONS = STRIP_BUCKET_OPTIONS.map((value) => ({ value: value as number, label: `${value}分` }));

export function StripDials({ widget, actions }: SettingProps) {
  const settings = stripSettingsFromConfig(widget.config);
  const save = saver({ widget, actions });
  return (
    <>
      <ChoiceDial label="1マスの長さ" value={settings.bucketMinutes} options={BUCKET_OPTIONS} onChange={(stripBucketMinutes) => save({ stripBucketMinutes })} inStrip />
      {settings.judge === "interval" ? (
        <Dial
          label="最大の間隔"
          value={settings.maxGapSeconds}
          min={10}
          max={3600}
          step={10}
          unit="秒"
          onChange={(value) => value !== null && save({ stripMaxGapSeconds: value })}
          inStrip
        />
      ) : (
        <>
          <Dial
            label="1時間あたりの目標"
            value={settings.hourlyTarget}
            min={1}
            step={10}
            unit="個"
            onChange={(value) => value !== null && save({ stripHourlyTarget: value })}
            inStrip
          />
          <p className="shrink-0 whitespace-nowrap text-xs text-gray-500">
            1マス（{settings.bucketMinutes}分）の目標は {formatTargetNumber(bucketTarget(settings.hourlyTarget, settings.bucketMinutes))} 個以上
          </p>
        </>
      )}
      {settings.workOnly && <WorkHoursDials widget={widget} actions={actions} />}
    </>
  );
}
