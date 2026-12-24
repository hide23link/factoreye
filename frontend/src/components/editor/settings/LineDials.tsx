/**
 * ライン系の部品の数字の札。ラインモニター（センサーで作る部品）は数字、ラインの定義を見る部品は設定の窓を開く。
 *
 * 【誰が使うか】下の棚。
 */
import { DEFAULT_OFFLINE_SECONDS, MIN_OFFLINE_SECONDS } from "../../../lib/line-monitor";
import { useLineDialogStore } from "../../../store/useLineDialogStore";
import { useLineSelectStore } from "../../../store/useLineSelectStore";
import type { Widget } from "../../../types";
import { Dial } from "../../grab/Dial";
import { saver, type SettingProps } from "./shared";

/** 画面でこの部品が出しているライン（部品で決めたもの。無ければ、ライン一覧で選んだもの）の設定を開く */
export function OpenLineSettingsButton({ widget }: { widget: Widget }) {
  const picked = useLineSelectStore((s) => s.picked[widget.dashboardId]);
  const open = () => useLineDialogStore.getState().open({ lineId: widget.config.lineId ?? picked });
  return (
    <button type="button" onClick={open} className="min-h-[2.625rem] shrink-0 whitespace-nowrap rounded-xl border border-gray-300 bg-white px-3 text-sm font-semibold">
      ⚙ ラインの設定を開く
    </button>
  );
}

export function LineMonitorDials({ widget, actions }: SettingProps) {
  const config = widget.config;
  const save = saver({ widget, actions });
  return (
    <>
      <Dial
        label="基準の間隔"
        value={config.lineBaseSeconds ?? null}
        min={0}
        unit="秒"
        allowEmpty
        onChange={(value) => save({ lineBaseSeconds: value ?? undefined })}
        inStrip
      />
      <Dial label="停止とみなす秒数" value={config.lineStopSeconds ?? 25} min={1} unit="秒" onChange={(value) => save({ lineStopSeconds: value ?? undefined })} inStrip />
      {/* 詳細版は、通信なしと目標を使わない */}
      {widget.type === "LineMonitor" && (
        <>
          <Dial
            label="通信なしとみなす秒数"
            value={config.lineOfflineSeconds ?? DEFAULT_OFFLINE_SECONDS}
            min={0}
            step={5}
            unit="秒"
            // 0 は判定しない。短すぎる値は、下限にそろえる
            onChange={(value) => save({ lineOfflineSeconds: value === null ? undefined : value > 0 ? Math.max(MIN_OFFLINE_SECONDS, value) : 0 })}
            inStrip
          />
          <Dial
            label="本日の目標の個数"
            value={config.lineTargetCount ?? null}
            min={1}
            step={10}
            unit="個"
            allowEmpty
            emptyText="なし"
            onChange={(value) => save({ lineTargetCount: value ?? undefined })}
            inStrip
          />
        </>
      )}
    </>
  );
}
