/**
 * 今の値（数値・計器・ゲージ）と稼働ステータスの数字の札。
 *
 * 【誰が使うか】下の棚。
 */
import { Dial } from "../../grab/Dial";
import { saver, type SettingProps } from "./shared";

function Decimals({ widget, actions }: SettingProps) {
  const save = saver({ widget, actions });
  return (
    <Dial label="小数の桁" value={widget.config.decimals ?? null} startValue={1} allowEmpty min={0} max={6} unit="桁" onChange={(value) => save({ decimals: value ?? undefined })} inStrip />
  );
}

export function GaugeDials({ widget, actions }: SettingProps) {
  const { gaugeMin, gaugeMax } = widget.config;
  const save = saver({ widget, actions });
  return (
    <>
      {/* 最小と最大の両方があるときだけ、手動の範囲になる */}
      <Dial label="目盛りの最小" value={gaugeMin ?? null} allowEmpty startValue={0} onChange={(value) => save({ gaugeMin: value ?? undefined })} inStrip />
      <Dial label="目盛りの最大" value={gaugeMax ?? null} allowEmpty startValue={100} onChange={(value) => save({ gaugeMax: value ?? undefined })} inStrip />
      <Decimals widget={widget} actions={actions} />
      {gaugeMin !== undefined && gaugeMax !== undefined && gaugeMin >= gaugeMax && (
        <p role="alert" className="shrink-0 text-xs text-red-600">
          最小は、最大より小さくしてください（いまは、自動の範囲で表示しています）
        </p>
      )}
    </>
  );
}

export function StatValueDials({ widget, actions }: SettingProps) {
  const save = saver({ widget, actions });
  return (
    <>
      <Decimals widget={widget} actions={actions} />
      <Dial
        label="推移の期間"
        value={widget.config.timeRangeHours ?? 1}
        min={0.1}
        max={720}
        unit="時間"
        onChange={(value) => save({ timeRangeHours: value ?? 1 })}
        inStrip
      />
    </>
  );
}

export function ProductionStatusDials({ widget, actions }: SettingProps) {
  const save = saver({ widget, actions });
  return (
    <>
      <Dial label="稼働とみなす値（超えたら稼働）" value={widget.config.onThreshold ?? 0} onChange={(value) => save({ onThreshold: value ?? 0 })} inStrip />
      <Dial
        label="本日の生産目標数"
        value={widget.config.dailyTarget ?? null}
        min={0}
        step={10}
        allowEmpty
        emptyText="未設定"
        onChange={(value) => save({ dailyTarget: value ?? undefined })}
        inStrip
      />
    </>
  );
}
