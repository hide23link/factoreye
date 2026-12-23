/**
 * 1センサーの測定値を、折れ線・棒・面グラフで表示するウィジェット。
 *
 * 表示する時間範囲は、ダッシュボードで 1 つだけ持つ（useTimeRangeStore）。
 * 範囲が長くても重くならないよう、生データではなく間引いたデータ（区間ごとの平均）を描く。
 * グラフ上でドラッグすると、その期間に拡大する。
 *
 * 【誰が使うか】WidgetCard.tsx が、ウィジェットの種類が "SensorGraph" のときに出す。
 * リンクの画面（GraphLinkView）も、同じ線・色・縦軸で描くために使う。
 * 【引数（props）】widget = このウィジェット（センサーの ID や設定を持つ）。WidgetCard が渡す。
 * linkView = リンクの画面のときだけ、GraphLinkView が渡す（範囲・今か・タップした時刻。graph-parts の LinkGraphView）。
 */
import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Legend,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";

import { useDownsampledReadings, useSensors } from "../../hooks/queries";
import { useCursorZoom } from "../../hooks/useCursorZoom";
import { useDragSelect } from "../../hooks/useDragSelect";
import { useLiveNow } from "../../hooks/useLiveNow";
import { bucketValue, fetchSpec, withEmptyBuckets } from "../../lib/graph-series";
import { formatChartTime, showsDateOnAxis } from "../../lib/time";
import {
  effectiveRange,
  graphColor,
  graphSensorIds,
  bandEnds,
  graphDataOptions,
  graphStyle,
  graphYDomain,
  axisTicks,
  thresholdOverlay,
} from "../../lib/graph-config";
import {
  maxRangeForBuild,
  resolveRange,
  zoomAround,
} from "../../lib/timeRange";
import { breakAtGaps, timeTicks } from "../../lib/trend-stack";
import { followsGlobal, ownPeriodKey, useTimeRangeStore } from "../../store/useTimeRangeStore";
import { useEditorStore } from "../../store/useEditorStore";
import type { Widget } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { useCoarsePointer } from "../../hooks/useCoarsePointer";
import {
  GRAPH_BUCKETS,
  emptyRows,
  Y_AXIS_WIDTH,
  TICK_FONT_SIZE,
  GRAPH_MARGIN,
  graphAxisTitles,
  axisNameLabel,
  renderGraphGrid,
  formatAxisTick,
  renderThresholdBands,
  renderThresholdLines,
  type LinkGraphView,
  graphTouchAction,
} from "./graph-parts";
import { withSharedCursor } from "../../lib/shared-cursor";
import { usePointerTracker } from "../../hooks/usePointerTracker";
import { useGraphPeriod } from "../../hooks/useGraphPeriod";
import { earliestCreatedMs } from "../../lib/graph-period";
import { GraphBand } from "./GraphBand";
import { GraphSettingsDialog } from "./GraphSettingsDialog";
import { useWidgetFrame } from "./WidgetFrameContext";
import { PointValueLabel } from "./PointValueLabel";
import { MultiSensorComparisonWidget } from "./MultiSensorComparisonWidget";

export { GRAPH_BUCKETS };

/**
 * センサーのグラフ。設定（色・グラフの種類・Y 軸の範囲）は widget.config に入っている。
 * センサーが2つ以上のときは、複数の線を重ねる描画（MultiSensorComparisonWidget）に任せる。
 * hooks を条件で呼び分けないよう、1つのセンサー用の本体は別の関数にしている。
 */
export function SensorGraphWidget({ widget, linkView }: { widget: Widget; linkView?: LinkGraphView }) {
  return graphSensorIds(widget).length > 1 ? (
    <MultiSensorComparisonWidget widget={widget} linkView={linkView} />
  ) : (
    <SingleSensorGraph widget={widget} linkView={linkView} />
  );
}

function SingleSensorGraph({ widget, linkView }: { widget: Widget; linkView?: LinkGraphView }) {
  const { data: sensors } = useSensors();
  // 同期しないグラフは、上の帯で決めた期間に合わせる（同期するグラフの操作につられて動かないように）
  const independent = widget.config.independentTime === true;
  const dashboardRange = useTimeRangeStore((s) => (independent ? s.barRange : s.range));
  const syncRange = useTimeRangeStore((s) => s.syncRange);
  // 期間を操作したあとは、設定の「表示期間の既定」ではなく全体に合わせる（既定を保存した直後は、新しい既定）
  const globalChosen = useTimeRangeStore((s) => followsGlobal(s, widget));
  const periodKey = useTimeRangeStore((s) => ownPeriodKey(s, widget.id));
  // 編集モードでは、見出し帯の操作を隠す（枠の大きさ・中身の位置を、閲覧と編集で変えないため）
  const editing = useEditorStore((s) => s.editing);
  // ⚙ の設定ダイアログ。設定を保存する入口（編集できるときだけ）と操作（全画面・表・CSV・リンク）は、枠が渡す
  const frame = useWidgetFrame();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const hasSettings = Boolean(frame.onPatchConfig || frame.renderActions);
  // 直近モードでは、横軸（表示範囲）を時間経過で動かす。動かすのは 設定の間隔（既定 30 秒）ごと
  // 描画のたびに Date.now() を読むと、取得の完了による再描画で秒が変わるたびに取得のキーが変わり、
  // 取得 → 再描画 → 新しいキー → 取得、の連鎖で毎秒取り直すため、現在時刻は useNow の値を使う
  const options = graphDataOptions(widget.config, 1);
  const now = useLiveNow(options.refreshMs);
  // 期間は、そのグラフだけの期間（見出し帯のプルダウン・◀ ▶・ドラッグ・ホイール。保存しない）を、
  // 設定の「期間」・ダッシュボード全体の期間より優先する。リンクの画面は、期間の操作をリンクの画面が受ける
  const periodControl = useGraphPeriod(effectiveRange(widget, dashboardRange, globalChosen), now, maxRangeForBuild(), earliestCreatedMs(sensors, widget.sensorId ? [widget.sensorId] : []), periodKey, independent ? undefined : syncRange, widget.id);
  const range = periodControl.range;
  const bounds = linkView?.bounds ?? resolveRange(range, now);
  // リンクの画面では、取得の範囲は表示の範囲と別に決まる（指を動かす間は取り直さない）
  const fetchBounds = linkView?.fetchBounds ?? bounds;
  const spec = fetchSpec(options, fetchBounds, GRAPH_BUCKETS);
  // 合計は、横軸を区間の区切りまで広げる（今の区間と左端の区間の棒が、枠で切れないように）。リンクの画面は表示の範囲のまま
  const axisBounds = options.aggregation === "sum" && !linkView ? spec : bounds;
  const { data, isError, refetch } = useDownsampledReadings(
    widget.sensorId,
    spec,
    spec.buckets,
    linkView ? linkView.live : range.mode === "relative",
    options.refreshMs,
  );
  // 指の画面では、なぞっても数字を出さず（スクロールの邪魔になる）、タップしたときだけ出す。なぞって期間を選ぶ操作もしない
  const coarse = useCoarsePointer();
  // ドラッグで選んだ範囲を期間にする（同期するグラフは全体の期間、同期しないグラフはそのグラフだけ）
  const drag = useDragSelect((from, to) => {
    if (!linkView) periodControl.drag(from, to, bounds.to - bounds.from);
  });
  // リンクの画面は、指の操作を自分で受ける（ドラッグ選択・吹き出しを付けない）。
  // それ以外は、動かした位置を、全グラフ共有のカーソルの時刻にする（指ならタップ・ドラッグも。1 区間に丸めて、描画 1 回にまとめる）
  const pointerHandlers = withSharedCursor(!linkView, (bounds.to - bounds.from) / GRAPH_BUCKETS, coarse || linkView ? {} : drag.handlers, widget.id);
  // Ctrl（⌘）＋ホイールで、カーソルの時刻を中心に拡大・縮小する
  const chartRef = useCursorZoom(drag.hoverTime, (anchor, factor) => {
    if (!linkView) periodControl.setRange(zoomAround(range, anchor, factor, now, maxRangeForBuild()));
  });
  // マウス（指ならタップ）の位置。値の札が使う（位置が変わっても、グラフ全体は描き直さない）
  const pointer = usePointerTracker(coarse && !linkView, linkView ? undefined : widget.id);
  const sensor = sensors?.find((s) => s.id === widget.sensorId);
  if (!widget.sensorId) {
    return <p className="text-sm text-gray-500">センサーが設定されていません</p>;
  }
  if (!data && isError) {
    return <ErrorNotice message="グラフのデータを取得できませんでした。" onRetry={() => void refetch()} />;
  }
  // 最初の 1 回だけ「読み込み中」を出す（以後は前のデータを残して、取り直す）
  if (!data) {
    return <p className="text-sm text-gray-500">読み込み中...</p>;
  }

  const formatTime = (ms: number) => formatChartTime(ms, showsDateOnAxis(bounds.from, bounds.to));

  // 区間の中央の時刻に、区間の平均を置く（区間の幅の半分ずらす）
  const halfBucketMs = (data.bucketSeconds * 1000) / 2;
  const chartData = withEmptyBuckets(data.buckets, spec, options.aggregation, Date.now()).map((b) => ({
    time: new Date(b.start).getTime() + halfBucketMs,
    value: bucketValue(b, options.aggregation),
  }));
  // グラフに渡す行。受信が止まった所には値の無い行を入れて、線を切る（止まったのを直線で隠さない）
  const gapRows = breakAtGaps<{ time: number; value: number | null }>(chartData, halfBucketMs * 2, (time) => ({ time, value: null }));
  // データが 1 つも無い範囲は、範囲の両端に値の無い行を置く（行が無いと recharts が軸の目盛りを描かないため）
  const lineRows = gapRows.length > 0 ? gapRows : emptyRows(bounds);

  const color = graphColor(widget, 0);
  // 縦軸の名前（グラフの左端に縦書き。例: 「温度 (℃)」）
  const yAxisLabel = axisNameLabel(graphAxisTitles(widget, sensors).left, "left");
  const chartMargin = GRAPH_MARGIN;
  // 目盛りの線（実線。縦は主・副の 2 段）
  const gridLines = widget.config.showGrid === false ? null : renderGraphGrid(axisBounds);
  const graphType = widget.config.graphType ?? "line";
  const style = graphStyle(widget.config);
  const overlay = thresholdOverlay(widget.config, sensor);
  const { lines, bands } = overlay;
  // 合計（個数）の縦軸は、指定がなければ 0 から
  const isSum = options.aggregation === "sum";
  const yDomain = graphYDomain(
    isSum ? { ...widget.config, yAxisMin: widget.config.yAxisMin ?? 0 } : widget.config,
    overlay.axisValues,
    chartData.flatMap((point) => (typeof point.value === "number" ? [point.value] : [])),
  );
  // 縦軸の目盛りは等間隔の切りのよい数（範囲が数で決まっているときだけ。axisTicks）
  const yTicks = axisTicks(yDomain);
  // データが無い範囲でも、決めた範囲（0〜1）の目盛りを出す（recharts は、値が全部空だと目盛りを出さない）
  const keepEmptyAxis = chartData.length === 0;
  const ends = bandEnds(
    widget.config,
    chartData.map((point) => point.value),
    overlay.axisValues,
  );

  // 横軸の共通の設定（時刻の数値を、表示用の文字列に変換する）
  const xAxisProps = {
    dataKey: "time",
    type: "number" as const,
    domain: [axisBounds.from, axisBounds.to] as [number, number],
    // リンクの画面では、取得の範囲が表示の範囲より広いことがある。はみ出す線は枠で切る（軸を広げない）
    allowDataOverflow: linkView !== undefined,
    // 目盛りは切りのよい時刻（10:00・10:10 …）。recharts に任せると、範囲の端から等分した半端な時刻（9:58:22 など）になる
    ticks: timeTicks(axisBounds.from, axisBounds.to),
    tickFormatter: formatTime,
    tick: { fontSize: TICK_FONT_SIZE },
    axisLine: false,
  };
  const seriesName = sensor?.name ?? "値";
  const selection = drag.selection;
  const showTooltip = style.showTooltip;
  // 凡例は下の中央に、短い線と名前だけ（今の値は、右の札に任せる）
  const legend = style.legendPosition === "off" ? null : <Legend iconType="plainline" iconSize={20} verticalAlign="bottom" align="center" wrapperStyle={{ fontSize: 12 }} />;
  // マウスを重ねた点の横の値の札（縦線・全系列の吹き出しの代わり。リンクの画面でも出す）
  const pointLabel = showTooltip ? (
    <PointValueLabel
      tracker={pointer.tracker}
      series={[
        {
          name: seriesName,
          color,
          unit: sensor?.unit ?? "",
          points: chartData.flatMap((point) => (typeof point.value === "number" ? [{ time: point.time, plotted: point.value, shown: point.value }] : [])),
        },
      ]}
      spanMs={bounds.to - bounds.from}
      bar={graphType === "bar"}
    />
  ) : null;

  return (
    <div className="relative flex h-full flex-col">
      {/* リンクの画面は、上にグラフの名前と今の値を出すので、見出しを出さない */}
      {!linkView && (
        <GraphBand
          title={`${widget.config.title?.trim() || sensor?.name || "センサー"}${spec.widenedMinutes ? `（${spec.widenedMinutes}分ごと）` : ""}`}
          control={periodControl}
          rangeFrom={bounds.from}
          rangeTo={bounds.to}
          locked={editing}
          onOpenSettings={hasSettings ? () => setSettingsOpen(true) : undefined}
        />
      )}
      {settingsOpen && hasSettings && (
        <GraphSettingsDialog
          widget={widget}
          sensors={sensors}
          onSave={frame.onPatchConfig}
          actions={frame.renderActions?.(() => setSettingsOpen(false))}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      <div className="flex min-h-0 flex-1 gap-1.5">
      <div ref={chartRef} className="min-h-0 min-w-0 flex-1 select-none" style={{ touchAction: graphTouchAction(linkView) }} {...pointer.handlers}>
        <ResponsiveContainer width="100%" height="100%">
          {graphType === "bar" ? (
            <BarChart data={lineRows} margin={chartMargin} {...pointerHandlers}>
              {gridLines}
              {legend}
              <XAxis {...xAxisProps} />
              <YAxis reversed={widget.config.yReverse === true} allowDataOverflow={keepEmptyAxis} domain={yDomain} ticks={yTicks} width={Y_AXIS_WIDTH} axisLine={false} tick={{ fontSize: TICK_FONT_SIZE }} tickFormatter={formatAxisTick} label={yAxisLabel} />
              <Bar dataKey="value" name={seriesName} fill={color} isAnimationActive={false} />
              {renderThresholdBands(bands, ends)}
              {renderThresholdLines(lines)}
              {selection && <ReferenceArea x1={selection.x1} x2={selection.x2} />}
              {pointLabel}
            </BarChart>
          ) : graphType === "area" ? (
            <AreaChart data={lineRows} margin={chartMargin} {...pointerHandlers}>
              {gridLines}
              {legend}
              <XAxis {...xAxisProps} />
              <YAxis reversed={widget.config.yReverse === true} allowDataOverflow={keepEmptyAxis} domain={yDomain} ticks={yTicks} width={Y_AXIS_WIDTH} axisLine={false} tick={{ fontSize: TICK_FONT_SIZE }} tickFormatter={formatAxisTick} label={yAxisLabel} />
              <Area
                dataKey="value"
                name={seriesName}
                type={style.curveType}
                stroke={color}
                strokeWidth={style.lineWidth}
                fill={color}
                fillOpacity={style.fillOpacity}
                dot={style.showPoints}
                activeDot={false}
                isAnimationActive={false}
              />
              {renderThresholdBands(bands, ends)}
              {renderThresholdLines(lines)}
              {selection && <ReferenceArea x1={selection.x1} x2={selection.x2} />}
              {pointLabel}
            </AreaChart>
          ) : (
            <LineChart data={lineRows} margin={chartMargin} {...pointerHandlers}>
              {gridLines}
              {legend}
              <XAxis {...xAxisProps} />
              <YAxis reversed={widget.config.yReverse === true} allowDataOverflow={keepEmptyAxis} domain={yDomain} ticks={yTicks} width={Y_AXIS_WIDTH} axisLine={false} tick={{ fontSize: TICK_FONT_SIZE }} tickFormatter={formatAxisTick} label={yAxisLabel} />
              <Line
                type={style.curveType}
                dataKey="value"
                name={seriesName}
                stroke={color}
                strokeWidth={style.lineWidth}
                dot={style.showPoints}
                activeDot={false}
                isAnimationActive={false}
              />
              {renderThresholdBands(bands, ends)}
              {renderThresholdLines(lines)}
              {selection && <ReferenceArea x1={selection.x1} x2={selection.x2} />}
              {pointLabel}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
      </div>
    </div>
  );
}
