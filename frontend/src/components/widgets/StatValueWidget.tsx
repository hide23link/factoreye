/**
 * 最新値を大きく表示するウィジェット（Grafana の Stat パネルを参考にした）。
 * センサーのしきい値を超えると、背景と文字の色を変える。下部には直近の推移（スパークライン）を出す。
 *
 * 【誰が使うか】WidgetCard.tsx が、ウィジェットの種類が "StatValue" のときに出す。
 * 【引数（props）】widget = このウィジェット（センサーの ID や設定を持つ）。WidgetCard が渡す。
 */
import { Line, LineChart, ResponsiveContainer } from "recharts";

import { useSensorReadings, useSensors } from "../../hooks/queries";
import { useNow } from "../../hooks/useNow";
import { useSparkline } from "../../hooks/useSparkline";
import { useStaleCheck } from "../../hooks/useStaleCheck";
import { formatAge } from "../../lib/overview";
import { guessSensorKind } from "../../lib/sensor-kind";
import { classifySeverity, type Severity } from "../../lib/severity";
import type { Widget } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { SensorKindIcon } from "./SensorKindIcon";
import { ThresholdMeter } from "./ThresholdMeter";
import { defaultDecimals, displayUnit } from "../../lib/units";

// 状態ごとの見た目（背景、文字、線の色、説明の文言）
const SEVERITY_STYLE: Record<Severity, { bg: string; text: string; accent: string; label: string }> = {
  critical: { bg: "bg-red-50", text: "text-red-700", accent: "var(--fe-red)", label: "▲ 重故障しきい値超過" },
  warning: { bg: "bg-yellow-50", text: "text-yellow-700", accent: "var(--fe-amb)", label: "● 軽故障しきい値超過" },
  normal: { bg: "bg-gray-50", text: "text-gray-900", accent: "rgb(var(--blue-600))", label: "" },
};

// 受信が止まると測定値は変わらず、描き直されないので、古くなったかは時計で見直す
const STALE_CHECK_MS = 10_000;

/** 値と単位が 1 行に収まる文字の大きさ（最大 2.25rem）。桁が多いと両端が切れ、別の値に見えるため、幅と文字数から決める */
function valueFontSize(text: string, unit: string): string {
  return `min(2.25rem, calc((100cqw - ${unit.length * 0.75 + 2.25}rem) / ${Math.max(1, text.length) * 0.66}))`;
}

// 推移線の点の数（期間をこの数の区間に分けた平均）
const SPARK_POINTS = 60;

// Grafanaの「Stat」パネルを参考にした、最新値を大きく表示するウィジェット。
// センサーのしきい値に応じて色が変わり、下部に直近の推移（スパークライン）を表示する
/** 最新値のウィジェット。最新の測定値（新しい順の先頭）を表示する。 */
export function StatValueWidget({ widget }: { widget: Widget }) {
  const { data: sensors } = useSensors();
  // 0 以下（空欄のまま保存された古い設定など）は、既定の 1 時間として扱う
  const configuredHours = widget.config.timeRangeHours;
  const hours = configuredHours !== undefined && configuredHours > 0 ? configuredHours : 1;
  // 今の値は最新の 1 件、推移線は期間を 60 区間に分けた平均（送信の間隔が短くても、期間の全体を描く）
  const { data, isLoading, isError, refetch } = useSensorReadings(widget.sensorId, hours, 1);
  const spark = useSparkline(widget.sensorId ?? null, hours, SPARK_POINTS);
  const sensor = sensors?.find((s) => s.id === widget.sensorId);
  const now = useNow(STALE_CHECK_MS);
  const isStale = useStaleCheck();

  if (!widget.sensorId) {
    return <p className="text-sm text-gray-500">センサーが設定されていません</p>;
  }
  if (!data && isError) {
    return <ErrorNotice message="測定値を取得できませんでした。" onRetry={() => void refetch()} />;
  }
  if (isLoading || !data || !sensor) {
    return <p className="text-sm text-gray-500">読み込み中...</p>;
  }

  // 最新の測定値（新しい順なので先頭）。無ければ「—」を出す
  const latest = data.readings[0];
  const decimals = widget.config.decimals ?? defaultDecimals(sensor.unit);
  const severity = latest ? classifySeverity(latest.value, sensor) : "normal";
  // 受信が止まっていたら、最後の値は出しつつ「受信なし」と書く（全体監視の札と同じ決まり）
  const stale = latest !== undefined && isStale(latest, now);
  const style = SEVERITY_STYLE[severity];
  const valueText = latest ? latest.value.toFixed(decimals) : "—";
  const unit = displayUnit(sensor.unit);
  const sparklineData = spark.values.map((value) => ({ value }));

  return (
    <div
      className={`flex h-full flex-col items-center justify-center gap-1 rounded p-2 [container-type:inline-size] ${style.bg}`}
    >
      <p className="flex max-w-full items-center gap-1.5 text-sm font-medium text-gray-600">
        <SensorKindIcon kind={guessSensorKind(sensor)} className="shrink-0 text-gray-500" />
        <span className="truncate" title={sensor.name}>
          {sensor.name}
        </span>
      </p>
      {/* 操作室の計器と同じく、今の値は四角で囲んだ等幅の数字（枠の色は状態の色） */}
      <p className={`flex items-baseline gap-1.5 ${style.text}`}>
        <span className="rounded-sm border-[1.5px] border-current whitespace-nowrap px-2 font-num font-bold leading-tight" style={{ fontSize: valueFontSize(valueText, unit) }}>
          {valueText}
        </span>
        <span className="whitespace-nowrap text-base font-normal text-gray-500">{unit}</span>
      </p>
      {!latest && <span className="text-xs font-bold text-amber-700">● 表示期間の受信なし</span>}
      {stale && <span className="text-xs font-bold text-amber-700">● 受信なし（{formatAge(now - new Date(latest.recordedAt).getTime())}の値）</span>}
      {style.label && <span className={`text-xs font-medium ${style.text}`}>{style.label}</span>}
      {latest && <ThresholdMeter sensor={sensor} value={latest.value} />}
      {/* 推移線は、高さ 40px（数値・しきい値バーで高さが埋まる小さいウィジェットでも、つぶれないよう最低 24px、縮めない） */}
      {sparklineData.length > 1 && (
        <div className="h-10 min-h-6 w-full max-w-[160px] shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={sparklineData}>
              <Line
                type="monotone"
                dataKey="value"
                stroke={style.accent}
                dot={false}
                strokeWidth={1.5}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
