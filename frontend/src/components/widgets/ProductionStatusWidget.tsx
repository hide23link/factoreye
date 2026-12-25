/**
 * 生産の状況のウィジェット。
 * - 稼働中か停止中か: 直近の生産数（測定値）が、しきい値（onThreshold）を超えているか。個数のセンサーは、直近 5 分に 1 個でも数えたか。
 *   受信が止まっていれば、どちらとも言わず「受信なし」（全体監視の札と同じ決まり）
 * - 直近 1 時間と本日の累計: 測定値の合計（集計 API を使う）
 * - 目標達成率: 本日の累計 ÷ 本日の目標（dailyTarget）
 *
 * 【誰が使うか】WidgetCard.tsx が、ウィジェットの種類が "ProductionStatus" のときに出す。
 * 【引数（props）】widget = このウィジェット（センサーの ID や設定を持つ）。WidgetCard が渡す。
 */
import { useSensorReadings, useSensorReadingsAggregate, useSensors } from "../../hooks/queries";
import { useNow } from "../../hooks/useNow";
import { useCurrentReading } from "../../hooks/useCurrentReading";
import { guessSensorKind } from "../../lib/sensor-kind";
import type { Widget } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { GearIcon } from "./GearIcon";
import { displayUnit } from "../../lib/units";

// 稼働判定に使うのは最新の 1 件だけなので、1 件だけ取る
const LATEST_ONLY = 1;

// 受信が止まると測定値は変わらず、描き直されないので、古くなったかは時計で見直す
const STALE_CHECK_MS = 10_000;

// queryKeyが毎レンダー変わって無駄に再フェッチされないよう、分単位に丸めた境界を使う
// （「直近1時間」「本日累計」は数十秒のズレが出ても実用上問題にならない）
function startOfCurrentMinute(offsetMs = 0): string {
  const d = new Date(Date.now() - offsetMs);
  d.setSeconds(0, 0);
  return d.toISOString();
}

/** 今日の 0 時（ローカル時間）を、UTC の ISO 文字列で返す。「本日累計」の開始時刻に使う。 */
function startOfTodayLocal(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

/** 生産状況のウィジェット本体。 */
export function ProductionStatusWidget({ widget }: { widget: Widget }) {
  const { data: sensors } = useSensors();
  const { data, isLoading, isError, refetch } = useSensorReadings(
    widget.sensorId,
    1,
    LATEST_ONLY,
  );
  const sensor = sensors?.find((s) => s.id === widget.sensorId);
  const now = useNow(STALE_CHECK_MS);
  const current = useCurrentReading(widget.sensorId, data?.readings[0], now);
  // 合計は「個数」のセンサーでだけ意味がある。温度などに置いたときに「本日累計 °C」と出さない
  const totalUnit = sensor && guessSensorKind(sensor) === "count" ? displayUnit(sensor.unit) : "（合計値）";

  const isState = sensor !== undefined && guessSensorKind(sensor) === "state";

  const lastHourFrom = startOfCurrentMinute(60 * 60 * 1000);
  const todayFrom = startOfTodayLocal();
  const { data: lastHour } = useSensorReadingsAggregate(widget.sensorId, lastHourFrom);
  // 通過センサー（個）は、物が通る合間は 0 になる。今の値だけで見ると数秒ごとに稼働と停止が入れ替わるので、直近 5 分の合計で見る
  const countsPieces = sensor !== undefined && guessSensorKind(sensor) === "count";
  const { data: lastMinutes } = useSensorReadingsAggregate(countsPieces ? widget.sensorId : null, startOfCurrentMinute(5 * 60 * 1000));
  const { data: today } = useSensorReadingsAggregate(widget.sensorId, todayFrom);

  if (!widget.sensorId) {
    return <p className="text-sm text-gray-500">センサーが設定されていません</p>;
  }
  if (!data && isError) {
    return <ErrorNotice message="測定値を取得できませんでした。" onRetry={() => void refetch()} />;
  }
  if (isLoading || current.isLoading || !data) {
    return <p className="text-sm text-gray-500">読み込み中...</p>;
  }

  // 最新の生産数（新しい順の先頭）と、稼働判定のしきい値（既定 0）
  const { latest } = current;
  const threshold = widget.config.onThreshold ?? 0;
  const stale = latest === undefined || current.stale;
  const isRunning = !stale && (latest.value > threshold || (countsPieces && threshold === 0 && (lastMinutes?.sum ?? 0) > 0));
  const status = stale ? { mark: "? ", label: "受信なし" } : isRunning ? { mark: "▶ ", label: "稼働中" } : { mark: "⏸ ", label: "停止中" };
  const dailyTarget = widget.config.dailyTarget;
  const achievementRate =
    dailyTarget && dailyTarget > 0 && today ? (today.sum / dailyTarget) * 100 : null;

  return (
    <div
      className={`flex h-full flex-col items-center gap-1.5 overflow-hidden rounded-lg [justify-content:safe_center] border-2 px-2 ${
        isRunning ? "border-green-500 bg-green-50" : "border-transparent bg-gray-100"
      }`}
    >
      {/* 低い枠では、名前と状態を優先して、歯車を縮める */}
      <div className="min-h-0 shrink overflow-hidden">
        <GearIcon spinning={isRunning} className={isRunning ? "text-green-600" : "text-gray-500"} />
      </div>
      <p className="max-w-full shrink-0 truncate text-sm font-medium text-gray-700" title={sensor?.name}>
        {sensor?.name ?? "センサー"}
      </p>
      <span
        className={`shrink-0 whitespace-nowrap rounded-full px-4 py-1 text-lg font-bold ${
          isRunning ? "bg-green-700 text-white" : "bg-gray-600 text-white"
        }`}
      >
        <span aria-hidden="true">{status.mark}</span>
        {status.label}
      </span>

      {/* 稼働のセンサー（0/1）の合計は、意味のある数にならないので出さない */}
      {!isState && <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-center text-xs text-gray-500">
        <div>
          <p className="text-base font-semibold text-gray-800">
            {lastHour ? Math.round(lastHour.sum) : "—"}
          </p>
          <p>直近1時間 {totalUnit}</p>
        </div>
        <div>
          <p className="text-base font-semibold text-gray-800">
            {today ? Math.round(today.sum) : "—"}
          </p>
          <p>本日累計 {totalUnit}</p>
        </div>
      </div>}

      {achievementRate !== null && (
        <p className="text-xs text-gray-500">
          目標達成率: {achievementRate.toFixed(0)}%（目標 {dailyTarget}
          {displayUnit(sensor?.unit ?? "")}）
        </p>
      )}
    </div>
  );
}
