/**
 * 達成ストリップのウィジェット。センサーごとに 1 行、一定の間隔（1・5・10 分）を 1 マスにした帯を並べ、
 * そのマスの合計が目標を満たしていれば緑、満たしていなければ赤で見せる。
 *
 * - 受信の確認（ハートビート）: 1 時間あたり 60・間隔 1 分（初期値）。1 分に 1 回の値が来ていれば緑
 * - 生産の目標: 1 時間あたりの目標と間隔を決める。例: 120 個/時・5 分 → 1 マス 10 個以上で緑
 * - 勤務時間の外を「対象外」（灰色）にできる。今の途中のマスは、満たすまで「集計中」（灰色）
 * 表示する期間は、グラフと同じ（ダッシュボードの時間操作。ウィジェット個別の期間があればそれ）。
 * 期間が長くてマスが多すぎるときは、マスの長さを自動で広げる（最大 720 マス）。
 * 帯をマウスで横にドラッグすると、その範囲がダッシュボード全体の期間になる（ブラウザの履歴に積み、「戻る」で戻せる。
 * 水色の帯で選択中の範囲を見せる。6px 未満は無視。指では動かない）。ウィジェット固有の期間・リンクの一覧の中では、期間を変えない。
 * 計算は lib/target-strip.ts。データは既存の間引き API（センサーごと）から取る。受信の間隔の判定は、
 * サーバーが返す途切れの一覧（/readings/gaps）で行う（受信の全件は読まない）。
 *
 * 【誰が使うか】WidgetCard.tsx が、ウィジェットの種類が "TargetStrip" のときに出す。
 * 【引数（props）】widget = このウィジェット（センサーの ID と設定を持つ）。WidgetCard が渡す。
 */
import { useContext, useRef, useState, type MouseEvent, type PointerEvent } from "react";

import {
  LIVE_CHART_INTERVAL_MS,
  useDownsampledReadings,
  useReceiptGaps,
  useSensors,
} from "../../hooks/queries";
import { useLiveNow } from "../../hooks/useLiveNow";
import { LinkRangeContext, useWidgetRange } from "../../hooks/useWidgetRange";
import { graphSensorIds } from "../../lib/graph-config";
import { absoluteRange, resolveRange } from "../../lib/timeRange";
import { followsGlobal, useTimeRangeStore } from "../../store/useTimeRangeStore";
import {
  bucketTarget,
  buildCells,
  buildIntervalCells,
  cellIndexAt,
  formatTargetNumber,
  intervalFetchRange,
  stripSettingsFromConfig,
  stripWindow,
  summarizeCells,
  type CellState,
  type StripCell,
  type StripLevel,
  type StripSettings,
  type StripWindow,
} from "../../lib/target-strip";
import type { Sensor, Widget } from "../../types";
import { ErrorNotice } from "../ErrorNotice";

const CELL_CLASS: Record<CellState, string> = {
  ok: "bg-green-500",
  short: "bg-red-400",
  pending: "bg-gray-200 ring-1 ring-inset ring-gray-300",
  off: "bg-gray-100",
};
const CELL_LABEL: Record<CellState, string> = {
  ok: "達成",
  short: "未達",
  pending: "集計中",
  off: "対象外",
};
const DOT_CLASS: Record<StripLevel, string> = {
  ok: "bg-green-500",
  warn: "bg-amber-400",
  bad: "bg-red-500",
};
const DOT_LABEL: Record<StripLevel, string> = {
  ok: "正常",
  warn: "未達あり",
  bad: "未達が続いています",
};

const timeFormat = new Intl.DateTimeFormat("ja-JP", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const dateTimeFormat = new Intl.DateTimeFormat("ja-JP", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const formatNumber = formatTargetNumber;

/**
 * マスがこの数を超えたら、マスのすき間（1px）をなくす。
 * 以前は、マスの幅を 1px 以上・すき間を 1px にしていたため、マスが多い長い期間（8 時間以上で 289〜673 マス）は帯が枠より長くなり、
 * 右端（いちばん新しい側）が枠で切れて見えなかった（2026-12-22）。マスは枠に収まるよう、幅が 1px 未満になってもよい。
 */
const DENSE_CELL_COUNT = 150;

/** これより短いドラッグ（px）は、範囲の選択にしない（ただのクリック・手ぶれ） */
const MIN_DRAG_PX = 6;

/** ドラッグで期間を変えてよいか。ウィジェット固有の期間（rangeHours）を使っている間・リンクの一覧の中では変えない */
function useCanDragRange(widget: Widget): boolean {
  const inLinkList = useContext(LinkRangeContext) !== null;
  const globalChosen = useTimeRangeStore((s) => followsGlobal(s, widget));
  return !inLinkList && (globalChosen || !((widget.config.rangeHours ?? 0) > 0));
}

/** 1 行分の見た目（丸印・名前・達成率・帯）。件数の判定と、受信間隔の判定で共通。 */
function StripRowView({
  name,
  cells,
  hoverDetail,
  hours,
  canDragRange,
}: {
  name: string;
  cells: StripCell[];
  /** 帯のドラッグで、ダッシュボード全体の期間を変えてよいか */
  canDragRange: boolean;
  /** マスの hover に出す、判定の説明（例: 「達成（5 / 10）」「受信 1 回」） */
  hoverDetail: (cell: StripCell) => string;
  hours: number;
}) {
  const summary = summarizeCells(cells);
  // マウスを重ねた（指ならタップした）マスの番号と、そのマスの中心の位置（帯の左端から px）。その行だけが描き直される
  const [hover, setHover] = useState<{ index: number; centerX: number; width: number } | null>(
    null,
  );
  const locate = (event: { clientX: number; currentTarget: Element }) => {
    const strip = event.currentTarget;
    const cellElements = strip.children;
    // 帯の幅の等分では求めない（マスが多いと帯の枠からはみ出す）。マスの実際の位置から探す
    const index = cellIndexAt(
      event.clientX,
      cells.length,
      (i) => cellElements[i].getBoundingClientRect().left,
    );
    if (index === null) return null;
    const box = cellElements[index].getBoundingClientRect();
    const stripBox = strip.getBoundingClientRect();
    return { index, centerX: box.left + box.width / 2 - stripBox.left, width: stripBox.width };
  };
  const stepMs = cells.length > 1 ? cells[1].startMs - cells[0].startMs : 0;
  // ドラッグで期間を選ぶ（マウスの左ボタンだけ）。押した位置の時刻・画面の位置と、選択中の範囲（帯の左端からの px）
  // 同期するグラフの操作と同じ扱い（同期しないグラフは動かさない）
  const syncRange = useTimeRangeStore((s) => s.syncRange);
  const dragStart = useRef<{ clientX: number; time: number } | null>(null);
  const [selection, setSelection] = useState<{ left: number; width: number } | null>(null);
  /** 帯の上の位置（clientX）の時刻。マスの実際の位置から求め、帯の外は両端の時刻にする */
  const timeAt = (clientX: number, strip: Element): number | null => {
    if (cells.length === 0 || stepMs <= 0) return null;
    const cellElements = strip.children;
    const index = cellIndexAt(clientX, cells.length, (i) => cellElements[i].getBoundingClientRect().left) ?? 0;
    const box = cellElements[index].getBoundingClientRect();
    const ratio = box.width > 0 ? Math.min(1, Math.max(0, (clientX - box.left) / box.width)) : 0;
    return cells[index].startMs + ratio * stepMs;
  };
  const cancelDrag = () => {
    dragStart.current = null;
    setSelection(null);
  };
  // 期間が 1 日を超えるときは、日付も付ける（時刻だけだと、どの日か分からない）
  const formatStart = (ms: number) => (hours > 24 ? dateTimeFormat : timeFormat).format(ms);
  const hoveredCell = hover === null ? null : (cells[hover.index] ?? null);
  // 帯の上のマウス（指ならタップ）の操作。重ねたマスを札で示す
  const stripHandlers = {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (!canDragRange || event.pointerType !== "mouse" || event.button !== 0) return;
      const time = timeAt(event.clientX, event.currentTarget);
      if (time === null) return;
      dragStart.current = { clientX: event.clientX, time };
      if (typeof event.currentTarget.setPointerCapture === "function") event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      setHover(locate(event));
      const start = dragStart.current;
      if (!start) return;
      // ボタンが離れている（離したことが届かなかった）なら、選択をやめる
      if (event.buttons === 0) return cancelDrag();
      if (Math.abs(event.clientX - start.clientX) < MIN_DRAG_PX) return;
      const left = event.currentTarget.getBoundingClientRect().left;
      setSelection({ left: Math.min(start.clientX, event.clientX) - left, width: Math.abs(event.clientX - start.clientX) });
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      const start = dragStart.current;
      cancelDrag();
      if (!start || Math.abs(event.clientX - start.clientX) < MIN_DRAG_PX) return;
      const end = timeAt(event.clientX, event.currentTarget);
      const next = end === null ? null : absoluteRange(Math.min(start.time, end), Math.max(start.time, end));
      if (next) syncRange(next, "push");
    },
    onPointerCancel: cancelDrag,
    onLostPointerCapture: cancelDrag,
    onPointerLeave: (event: PointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== "touch") setHover(null);
    },
    onClick: (event: MouseEvent<HTMLDivElement>) => setHover(locate(event)),
  };
  // 札の文: 「10:15〜10:16 達成（受信 1 回）」（時刻と判定の間は全角の空白）
  const labelText =
    hoveredCell === null
      ? ""
      : `${formatStart(hoveredCell.startMs)}〜${stepMs > 0 ? timeFormat.format(hoveredCell.startMs + stepMs) : ""}\u3000${CELL_LABEL[hoveredCell.state]}（${hoverDetail(hoveredCell)}）`;
  return (
    <div className="grid items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(120px,190px)_minmax(0,1fr)]">
      <div className="flex min-w-0 items-center gap-2">
        <span
          role="img"
          aria-label={DOT_LABEL[summary.level]}
          title={DOT_LABEL[summary.level]}
          className={`h-3 w-3 flex-none rounded-full ${DOT_CLASS[summary.level]}`}
        />
        <span className="truncate font-mono text-sm font-medium text-gray-900" title={name}>
          {name}
        </span>
        <span className="whitespace-nowrap text-xs tabular-nums text-gray-500">
          {summary.percent === null ? "—" : `${summary.percent}%`}
        </span>
      </div>
      <div
        role="img"
        aria-label={`${name}: 表示期間（約 ${formatNumber(hours)} 時間）で ${summary.okCount} / ${summary.judged} マスが達成`}
        className={`relative flex h-5 min-w-0 select-none ${canDragRange ? "cursor-crosshair" : ""} ${cells.length > DENSE_CELL_COUNT ? "gap-0" : "gap-px"}`}
        {...stripHandlers}
      >
        {cells.map((cell, i) => (
          <div
            key={cell.startMs}
            className={`min-w-0 flex-1 rounded-[1px] ${CELL_CLASS[cell.state]} ${i === hover?.index ? "outline outline-2 outline-offset-1" : ""}`}
            style={i === hover?.index ? { outlineColor: "var(--fe-ink)" } : undefined}
          />
        ))}
        {/* ドラッグで選んでいる範囲（水色の薄い帯。計器グラフと同じ） */}
        {selection && (
          <div
            data-testid="strip-selection"
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0"
            style={{ left: selection.left, width: selection.width, background: "color-mix(in srgb, var(--fe-cyan, #22d3ee) 30%, transparent)" }}
          />
        )}
        {/* マスの上に、時刻・判定・内訳の札（グラフの値の札と同じ色。マスの位置に合わせ、端では内側に寄せる） */}
        {hoveredCell && hover !== null && (
          <div
            role="status"
            data-testid="strip-cell-label"
            className="pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-bold"
            style={{
              // 札は、マスの中心の上に置く。帯の左端・右端では、札が枠の外へ切れないよう、札の幅の分だけ内側へ寄せる
              left: `${Math.min(hover.centerX, hover.width)}px`,
              transform: `translateX(-${hover.width > 0 ? Math.min(100, Math.max(0, (hover.centerX / hover.width) * 100)) : 50}%)`,
              background: "var(--fe-panel)",
              borderColor: "var(--fe-ink)",
              color: "var(--fe-ink)",
            }}
          >
            {labelText}
          </div>
        )}
      </div>
    </div>
  );
}

interface RowProps {
  widget: Widget;
  sensor: Sensor | undefined;
  sensorId: string;
  window: StripWindow;
  settings: StripSettings;
  nowMs: number;
}

/** 件数の判定（生産の目標）。マスの合計が目標以上か。データは間引き API から取る。 */
function CountRow({ widget, sensor, sensorId, window, settings, nowMs }: RowProps) {
  const canDragRange = useCanDragRange(widget);
  const { data, isError, refetch } = useDownsampledReadings(
    sensorId,
    { from: window.from, to: window.to },
    window.bucketCount,
    true,
    LIVE_CHART_INTERVAL_MS,
  );
  const name = sensor?.name ?? sensorId;
  if (!data && isError) {
    return (
      <ErrorNotice
        message={`「${name}」の測定値を取得できませんでした。`}
        onRetry={() => void refetch()}
      />
    );
  }
  if (!data) return <p className="text-sm text-gray-500">{name} 読み込み中...</p>;

  const createdAtMs = sensor ? new Date(sensor.createdAt).getTime() : null;
  const cells = buildCells(data.buckets, window, nowMs, settings, widget.config, createdAtMs);
  const need = bucketTarget(settings.hourlyTarget, window.bucketMinutes);
  return (
    <StripRowView
      name={name}
      cells={cells}
      hoverDetail={(cell) => `${formatNumber(cell.sum)} / ${formatNumber(need)}`}
      hours={(window.to - window.from) / HOUR_MS}
      canDragRange={canDragRange}
    />
  );
}

const HOUR_MS = 60 * 60 * 1000;

/** 受信間隔の判定（受信の確認）。前回の受信から上限を超えて受信が無い時間にかかるマスを赤にする。 */
function IntervalRow({ widget, sensor, sensorId, window, settings, nowMs }: RowProps) {
  const canDragRange = useCanDragRange(widget);
  const fetchRange = intervalFetchRange(window, settings.maxGapSeconds);
  // 途切れの一覧（サーバーで判定）と、マスごとの受信回数（間引き API の件数）
  const gapsQuery = useReceiptGaps(
    sensorId,
    fetchRange,
    settings.maxGapSeconds,
    LIVE_CHART_INTERVAL_MS,
  );
  const countsQuery = useDownsampledReadings(
    sensorId,
    { from: window.from, to: window.to },
    window.bucketCount,
    true,
    LIVE_CHART_INTERVAL_MS,
  );
  const name = sensor?.name ?? sensorId;
  if ((!gapsQuery.data && gapsQuery.isError) || (!countsQuery.data && countsQuery.isError)) {
    const retry = () => {
      void gapsQuery.refetch();
      void countsQuery.refetch();
    };
    return <ErrorNotice message={`「${name}」の測定値を取得できませんでした。`} onRetry={retry} />;
  }
  if (!gapsQuery.data || !countsQuery.data)
    return <p className="text-sm text-gray-500">{name} 読み込み中...</p>;

  const { gaps, lastAt, truncated } = gapsQuery.data;
  const receipts = {
    gaps: gaps.map((g) => [new Date(g.start).getTime(), new Date(g.end).getTime()] as const),
    lastMs: lastAt ? new Date(lastAt).getTime() : null,
    // 途切れが多すぎて古い側が省かれたときは、返ってきたいちばん古い途切れより前を判定しない
    truncatedFromMs: truncated && gaps.length > 0 ? new Date(gaps[0].start).getTime() : null,
  };
  const createdAtMs = sensor ? new Date(sensor.createdAt).getTime() : null;
  const cells = buildIntervalCells(
    receipts,
    countsQuery.data.buckets,
    window,
    nowMs,
    settings,
    widget.config,
    createdAtMs,
    fetchRange.from,
  );
  return (
    <StripRowView
      name={name}
      cells={cells}
      hoverDetail={(cell) => `受信 ${cell.sum} 回`}
      hours={(window.to - window.from) / HOUR_MS}
      canDragRange={canDragRange}
    />
  );
}

export function TargetStripWidget({ widget }: { widget: Widget }) {
  const { data: sensors } = useSensors();
  const now = useLiveNow(LIVE_CHART_INTERVAL_MS);
  // 表示期間は、グラフと同じ（ダッシュボードの時間範囲。ウィジェット個別の期間があればそれ）
  const widgetRange = useWidgetRange(widget);
  const settings = stripSettingsFromConfig(widget.config);
  const ids = graphSensorIds(widget);

  if (ids.length === 0) {
    return (
      <p className="text-sm text-gray-500">
        センサーが設定されていません（編集モードで設定できます）
      </p>
    );
  }
  // センサーの一覧（名前・作成時刻）が来る前に描くと、作る前の期間が未達に見え、名前が ID のままになる
  if (!sensors) {
    return <p className="text-sm text-gray-500">読み込み中...</p>;
  }

  const range = resolveRange(widgetRange, now);
  const window = stripWindow(range, settings.bucketMinutes);
  const need = bucketTarget(settings.hourlyTarget, window.bucketMinutes);
  const Row = settings.judge === "interval" ? IntervalRow : CountRow;
  // 目盛りは、マスの開始時刻（始め・1/4・半分・3/4）と、右端は表示範囲の終わり（今を越えない）。長い期間は日付も付ける
  const spansDays = range.to - range.from > 24 * 60 * 60 * 1000;
  const tickFormat = spansDays ? dateTimeFormat : timeFormat;
  const ticks = [
    ...[0, 0.25, 0.5, 0.75].map((ratio) =>
      tickFormat.format(window.from + Math.round(ratio * window.bucketCount) * window.bucketMs),
    ),
    tickFormat.format(Math.min(range.to, now)),
  ];

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-auto">
      <p className="text-xs text-gray-500">
        1 マス = {window.bucketMinutes} 分
        {window.bucketMinutes > settings.bucketMinutes
          ? "（表示期間が長いので自動で広げています）"
          : ""}{" "}
        ／{" "}
        {settings.judge === "interval"
          ? `前回の受信から ${formatNumber(settings.maxGapSeconds)} 秒以内に次の受信があれば緑`
          : `目標 ${formatNumber(need)} 以上で緑（1 時間あたり ${formatNumber(settings.hourlyTarget)}）`}
      </p>
      <div className="flex flex-col gap-2">
        {ids.map((id) => (
          <Row
            key={id}
            widget={widget}
            sensor={sensors.find((s) => s.id === id)}
            sensorId={id}
            window={window}
            settings={settings}
            nowMs={now}
          />
        ))}
      </div>
      <div className="grid gap-x-3 text-[11px] tabular-nums text-gray-500 sm:grid-cols-[minmax(120px,190px)_minmax(0,1fr)]">
        <span className="hidden sm:block" />
        <div className="flex justify-between">
          {ticks.map((t, i) => (
            <span key={i}>{t}</span>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
        <span>
          <i className="mr-1 inline-block h-3 w-3 rounded-sm bg-green-500 align-[-2px]" />
          達成
        </span>
        <span>
          <i className="mr-1 inline-block h-3 w-3 rounded-sm bg-red-400 align-[-2px]" />
          未達
        </span>
        <span>
          <i className="mr-1 inline-block h-3 w-3 rounded-sm bg-gray-200 align-[-2px] ring-1 ring-inset ring-gray-300" />
          集計中
        </span>
        <span>
          <i className="mr-1 inline-block h-3 w-3 rounded-sm bg-gray-100 align-[-2px]" />
          対象外
        </span>
      </div>
    </div>
  );
}
