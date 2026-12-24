/**
 * グラフの表示時間範囲を操作する部品（Grafana の時間ピッカーと同じ考え方）。
 *
 * - 帯: 2 つのつまみで始まりと終わり、帯を横に動かすと同じ幅で前後へ（右端まで寄せると「動かす」になる）
 * - 止める／動かす: 今の範囲で固定するか、直近の範囲を動かし続けるか
 * - 期間・日付の札: 幅を選ぶ、同じ時刻のまま前の日へ
 * - 今に戻る: 固定しているときだけ出る
 * - 📅: 開始と終了の日時を入力する
 * 狭い画面（スマホ）は、画面を広く使えるように、「時間の操作」を押したときだけ出す。
 * ここでの変更は、すべてブラウザの履歴に積む（「戻る」で前の範囲に戻れる）。
 *
 * 【誰が使うか】DashboardView.tsx が、画面の上部に置く。
 * 【引数（props）】className = 外側に足す class（既定は下に余白 mb-3。上の帯に並べるときは "" を渡す）。
 * 表示範囲は、useTimeRangeStore に直接読み書きする。
 */
import { useState } from "react";

import { LIVE_CHART_INTERVAL_MS } from "../hooks/queries";
import { useLiveNow } from "../hooks/useLiveNow";
import { daysAgo, hoursFromEnd, rangeFromKnobs, rangeOnDay, timeScale, DAY, DAY_CHOICES, type TimeScale } from "../lib/time-rail";
import { absoluteRange, describeRange, maxRangeMs, nowRange, PRESETS, resolveRange, type ResolvedRange } from "../lib/timeRange";
import { useTimeRangeStore } from "../store/useTimeRangeStore";
import { ChoiceDial } from "./grab/Dial";
import { Rail } from "./grab/Rail";
import { SlideSwitch } from "./grab/SlideSwitch";
import { PopoverButton } from "./PopoverButton";
import { RefreshControls } from "./RefreshControls";

// ビルド時に決まる動作モード（.env の VITE_AUTH_MODE）。SaaS は保持期間（14 日）まで
const IS_MULTI_TENANT = import.meta.env.VITE_AUTH_MODE === "multi_tenant";

/** ミリ秒を、datetime-local の入力欄の書式（YYYY-MM-DDTHH:mm、ローカル時刻）にする */
function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const PILL = "min-h-[2.625rem] rounded-xl border border-gray-300 bg-white px-3 text-sm font-semibold hover:bg-gray-100";
const PLAY_OPTIONS = [
  { value: "stop", label: "止める" },
  { value: "run", label: "動かす" },
];
const CUSTOM = "custom";

const dayLabel = (days: number) => (days === 0 ? "今日" : days === 1 ? "昨日" : `${days}日前`);

/** つまみの上に出す時刻。長い帯では日付も付ける */
function timeText(time: number, scale: TimeScale): string {
  const withDate = scale.hours > 24;
  return new Date(time).toLocaleString("ja-JP", { ...(withDate ? { month: "numeric", day: "numeric" } : {}), hour: "2-digit", minute: "2-digit", hour12: false });
}

function TimeRail({ bounds, now, maxMs, onRange }: { bounds: ResolvedRange; now: number; maxMs: number; onRange: (from: number, to: number, scale: TimeScale) => void }) {
  const scale = timeScale(bounds, now, maxMs);
  const from = Math.max(-scale.hours, hoursFromEnd(bounds.from, scale));
  const to = Math.min(0, hoursFromEnd(bounds.to, scale));
  const change = (nextFrom: number, nextTo: number) => onRange(nextFrom, nextTo, scale);
  return (
    <Rail
      label="表示する時間"
      min={-scale.hours}
      max={0}
      step={scale.step}
      format={(hours) => timeText(scale.end + hours * 3_600_000, scale)}
      knobs={[
        { id: "from", label: "始まり", caption: null, value: from, max: to - scale.step, onChange: (value) => change(value, to) },
        { id: "to", label: "終わり", align: "inside", caption: `${timeText(bounds.from, scale)} 〜 ${timeText(bounds.to, scale)}`, value: to, min: from + scale.step, onChange: (value) => change(from, value) },
      ]}
      bars={[{ id: "span", label: "この幅", from, to, onChange: change }]}
    />
  );
}

export function TimeRangeControls({ className = "mb-3" }: { className?: string } = {}) {
  const range = useTimeRangeStore((s) => s.range);
  // ここでの範囲の変更（期間のボタン・◀ ▶ ＋ －・今・一時停止・期間の指定）は、すべてブラウザの履歴に積む（「戻る」で前の範囲に戻れる）
  const pushRange = useTimeRangeStore((s) => s.pushRange);
  // グラフと同じ間隔（30 秒）で更新する（短いと、グラフの描き直しが増えて見にくくなる）
  // 再描画の合図（30 秒ごと）。計算に使う時刻は、操作の時点の現在時刻にする
  useLiveNow(LIVE_CHART_INTERVAL_MS);
  const now = Date.now();
  const maxMs = maxRangeMs(IS_MULTI_TENANT);
  const bounds = resolveRange(range, now);
  // 保持期間（maxMs）を超えるプリセット（例: 30 日）は、選択肢に出さない
  const presets = PRESETS.filter((p) => p.durationMs <= maxMs);
  const presetKey = (range.mode === "relative" && presets.find((p) => p.durationMs === range.durationMs)?.key) || CUSTOM;
  const periodOptions = [
    ...presets.map((p) => ({ value: p.key, label: p.label })),
    ...(presetKey === CUSTOM ? [{ value: CUSTOM, label: describeRange(range) }] : []),
  ];
  const day = daysAgo(bounds, now);
  const lastDay = Math.max(day, Math.min(DAY_CHOICES, Math.ceil(maxMs / DAY)) - 1);
  const dayOptions = Array.from({ length: lastDay + 1 }, (_, value) => ({ value, label: dayLabel(value) }));
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [openOnNarrow, setOpenOnNarrow] = useState(false);

  const choosePeriod = (key: string) => {
    const preset = presets.find((p) => p.key === key);
    if (preset) pushRange({ mode: "relative", durationMs: preset.durationMs });
  };
  // 止める = 今の範囲で固定する。動かす = 同じ幅で、直近の範囲に戻る
  const choosePlay = (play: string) => pushRange(play === "stop" ? { mode: "absolute", from: bounds.from, to: bounds.to } : nowRange(range, now));
  const chooseDay = (days: number) => {
    const next = rangeOnDay(bounds, days, now);
    if (next) pushRange(next);
  };
  const changeRail = (from: number, to: number, scale: TimeScale) => {
    const next = rangeFromKnobs(from, to, scale);
    if (next) pushRange(next);
  };

  /** 入力した期間にする。使えない期間なら理由を出して false */
  const applyCustom = (): boolean => {
    // 欄に見えている値（未入力のときは、今の範囲）を使う。state が空のままだと、見えている値が無視されて NaN になる
    const from = new Date(customFrom || toLocalInput(bounds.from)).getTime();
    const to = new Date(customTo || toLocalInput(bounds.to)).getTime();
    const next = absoluteRange(from, to);
    if (!next) {
      setError("終了は開始より後にしてください");
      return false;
    }
    if (to - from > maxMs) {
      setError(`表示できる期間は ${Math.round(maxMs / (24 * 60 * 60 * 1000))} 日までです`);
      return false;
    }
    setError(null);
    pushRange(next);
    return true;
  };

  return (
    <div role="group" aria-label="表示時間の操作" className={`w-full text-sm ${className}`}>
      <button type="button" aria-expanded={openOnNarrow} onClick={() => setOpenOnNarrow(!openOnNarrow)} className={`${PILL} sm:hidden`}>
        時間の操作（{describeRange(range)}）
      </button>
      <div className={openOnNarrow ? "" : "hidden sm:block"}>
        <TimeRail bounds={bounds} now={now} maxMs={maxMs} onRange={changeRail} />
      </div>
      <div className={`flex-wrap items-center gap-x-2 gap-y-2 ${openOnNarrow ? "flex" : "hidden sm:flex"}`}>
        <SlideSwitch label="グラフの動き" options={PLAY_OPTIONS} value={range.mode === "relative" ? "run" : "stop"} onChange={choosePlay} />
        <ChoiceDial label="期間" value={presetKey} options={periodOptions} onChange={choosePeriod} inStrip />
        <ChoiceDial label="日付" value={day} options={dayOptions} onChange={chooseDay} inStrip />
        {range.mode !== "relative" && (
          <button type="button" onClick={() => pushRange(nowRange(range, now))} className={PILL}>
            今に戻る
          </button>
        )}
        <RefreshControls />
        <PopoverButton label="期間を指定" face={<span aria-hidden="true">📅</span>}>
          {(close) => (
            <div className="flex flex-col items-start gap-2 text-xs">
              <label className="flex items-center gap-1">
                開始
                <input
                  type="datetime-local"
                  aria-label="開始"
                  value={customFrom || toLocalInput(bounds.from)}
                  onChange={(event) => setCustomFrom(event.target.value)}
                  className="rounded border border-gray-300 px-1 py-0.5"
                />
              </label>
              <label className="flex items-center gap-1">
                終了
                <input
                  type="datetime-local"
                  aria-label="終了"
                  value={customTo || toLocalInput(bounds.to)}
                  onChange={(event) => setCustomTo(event.target.value)}
                  className="rounded border border-gray-300 px-1 py-0.5"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  if (applyCustom()) close();
                }}
                className="rounded bg-gray-800 px-2 py-1 text-white hover:bg-gray-700"
              >
                適用
              </button>
              {error && (
                <span role="alert" className="text-red-600">
                  {error}
                </span>
              )}
            </div>
          )}
        </PopoverButton>
        <span className="text-xs text-gray-500" data-testid="time-range-label">
          {range.mode === "relative" ? "自動で更新" : "固定"}：{describeRange(range)}
        </span>
      </div>
    </div>
  );
}
