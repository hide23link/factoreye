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

import { useDownsampledReadings, useLatestReadings, useSensors } from "../../hooks/queries";
import { useCursorZoom } from "../../hooks/useCursorZoom";
import { useDragSelect } from "../../hooks/useDragSelect";
import { useLiveNow } from "../../hooks/useLiveNow";
import { bucketValue, summarizeBuckets } from "../../lib/graph-series";
import { formatChartTime } from "../../lib/time";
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
  spanHours,
  zoomAround,
} from "../../lib/timeRange";
import { compareAvailability, compareName, compareOffsetMs, describeCompare, type CompareMode } from "../../lib/compare-range";
import { useCompareReadings } from "../../hooks/useCompareReadings";
import { bandAt, computeBands, describeBand, toBandSamples } from "../../lib/threshold-bands";
import { breakAtGaps, gapThreshold, pointNear, timeTicks, trendLimits, type TrendPoint } from "../../lib/trend-stack";
import { useGraphViewStore } from "../../store/useGraphViewStore";
import { useTimeRangeStore } from "../../store/useTimeRangeStore";
import { useEditorStore } from "../../store/useEditorStore";
import type { Widget } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { useCoarsePointer } from "../../hooks/useCoarsePointer";
import {
  GRAPH_BUCKETS,
  Y_AXIS_WIDTH,
  axisName,
  axisNameLabel,
  formatTooltipValue,
  renderGraphGrid,
  formatAxisTick,
  renderAlarmBands,
  renderThresholdBands,
  renderThresholdLines,
  type LinkGraphView,
  graphTouchAction,
} from "./graph-parts";
import { useGraphValueMeasure } from "../../hooks/useGraphValueMeasure";
import { withSharedCursor } from "../../lib/shared-cursor";
import { usePointerTracker } from "../../hooks/usePointerTracker";
import { useGraphPeriod } from "../../hooks/useGraphPeriod";
import { GraphBand } from "./GraphBand";
import { GraphSettingsDialog } from "./GraphSettingsDialog";
import { useWidgetFrame } from "./WidgetFrameContext";
import { PointValueLabel } from "./PointValueLabel";
import { GraphValueProbe, GraphValues, type GraphValueItem } from "./GraphValues";
import { GraphViewControls } from "./GraphViewControls";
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
  // 右の「今の値」に使う、全センサーの最新の測定値（1 回の取得で、ほかのウィジェットと共有）
  const { data: latest } = useLatestReadings();
  const dashboardRange = useTimeRangeStore((s) => s.range);
  // 編集モードでは、見出し帯の操作を隠す（枠の大きさ・中身の位置を、閲覧と編集で変えないため）
  const editing = useEditorStore((s) => s.editing);
  // ⚙ の設定ダイアログ。設定を保存する入口は、枠が渡す（編集できるときだけ）
  const frame = useWidgetFrame();
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 直近モードでは、横軸（表示範囲）を時間経過で動かす。動かすのは 設定の間隔（既定 30 秒）ごと
  // 描画のたびに Date.now() を読むと、取得の完了による再描画で秒が変わるたびに取得のキーが変わり、
  // 取得 → 再描画 → 新しいキー → 取得、の連鎖で毎秒取り直すため、現在時刻は useNow の値を使う
  const options = graphDataOptions(widget.config, 1);
  const now = useLiveNow(options.refreshMs);
  // 期間は、そのグラフだけの期間（見出し帯のプルダウン・◀ ▶・ドラッグ・ホイール。保存しない）を、
  // 設定の「期間」・ダッシュボード全体の期間より優先する。リンクの画面は、期間の操作をリンクの画面が受ける
  const periodControl = useGraphPeriod(effectiveRange(widget, dashboardRange), now, maxRangeForBuild());
  const range = periodControl.range;
  const bounds = linkView?.bounds ?? resolveRange(range, now);
  // リンクの画面では、取得の範囲は表示の範囲と別に決まる（指を動かす間は取り直さない）
  const fetchBounds = linkView?.fetchBounds ?? bounds;
  const { data, isError, refetch } = useDownsampledReadings(
    widget.sensorId,
    fetchBounds,
    GRAPH_BUCKETS,
    linkView ? linkView.live : range.mode === "relative",
    options.refreshMs,
  );
  // 指の画面では、なぞっても数字を出さず（スクロールの邪魔になる）、タップしたときだけ出す。なぞって期間を選ぶ操作もしない
  const coarse = useCoarsePointer();
  // ドラッグで選んだ範囲は、そのグラフだけの期間にする（全体の期間は変えない・ブラウザの履歴にも積まない）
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
  // 右の今の値の札を置く高さ（グラフの中で測る）
  const [valueMeasure, setValueMeasure] = useGraphValueMeasure();
  // 警報の帯を出すか（この端末の設定。見出しで切り替える）
  const showBands = useGraphViewStore((s) => s.showBands);
  // 昨日・先週の重ね。リンクの画面・棒グラフ・保持期間の外になる範囲では出さない
  const selectedCompare = useGraphViewStore((s) => s.compare);
  const isBar = widget.config.graphType === "bar";
  const compareMode: CompareMode =
    linkView || isBar || !compareAvailability(selectedCompare, bounds.from, now, maxRangeForBuild()).ok ? "none" : selectedCompare;
  // 比較の線のデータ。同じ間引き API を、範囲をずらして取る（取れなくても、今の線には影響しない）
  const compareData = useCompareReadings(widget.sensorId, fetchBounds, compareMode, GRAPH_BUCKETS, (fetchBounds.to - fetchBounds.from) / GRAPH_BUCKETS);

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

  const hours = linkView ? (bounds.to - bounds.from) / 3_600_000 : spanHours(range, now);
  const formatTime = (ms: number) => formatChartTime(ms, hours);

  // 区間の中央の時刻に、区間の平均を置く（区間の幅の半分ずらす）
  const halfBucketMs = (data.bucketSeconds * 1000) / 2;
  const chartData = data.buckets.map((b) => ({
    time: new Date(b.start).getTime() + halfBucketMs,
    value: bucketValue(b, options.aggregation),
  }));
  // グラフに渡す行。受信が止まった所には値の無い行を入れて、線を切る（計器グラフと同じ判定。止まったのを直線で隠さない）
  const lineRows = breakAtGaps<{ time: number; value: number | null }>(chartData, halfBucketMs * 2, (time) => ({ time, value: null }));

  // 比較の線の点（今の時刻の位置へ進める）。今の線とは別のデータ（Line の data）で重ねるので、今の線の欠測の見え方は変わらない
  const compareOffset = compareOffsetMs(compareMode);
  const comparePoints: TrendPoint[] =
    compareMode !== "none" && compareData
      ? compareData.buckets.map((b) => ({ time: new Date(b.start).getTime() + compareOffset + halfBucketMs, value: bucketValue(b, options.aggregation) }))
      : [];
  // 欠測には値の無い行を入れて、比較の線もつなげない（今の線と同じ判定）
  const compareRows = breakAtGaps<{ time: number; compare: number | null }>(
    comparePoints.map((point) => ({ time: point.time, compare: point.value })),
    halfBucketMs * 2,
    (time) => ({ time, compare: null }),
  );
  const compareLabel = compareName(compareMode);
  const compareLine =
    compareMode === "none" ? null : (
      <Line
        key="compare"
        data={compareRows}
        type="linear"
        dataKey="compare"
        name={compareLabel}
        stroke="var(--fe-mut)"
        strokeWidth={1.4}
        strokeDasharray="4 3"
        dot={false}
        tooltipType="none"
        isAnimationActive={false}
      />
    );

  const color = graphColor(widget, 0);
  // 縦軸の名前（グラフの左端に縦書き。例: 「温度 (℃)」）
  const yAxisLabel = axisNameLabel(axisName([sensor?.name ?? "値"], sensor?.unit ?? ""), "left");
  const chartMargin = undefined;
  // 目盛りの線（実線。縦は主・副の 2 段）
  const gridLines = widget.config.showGrid === false ? null : renderGraphGrid(bounds);
  // 今の値の札。高さは最新の測定値、まだ無ければグラフの最後の点
  const latestValue = latest?.readings.find((reading) => reading.sensorId === widget.sensorId)?.value;
  const lastPlotted = [...chartData].reverse().find((point) => typeof point.value === "number")?.value;
  const valueItems: GraphValueItem[] = [
    {
      name: sensor?.name ?? "値",
      color,
      unit: sensor?.unit ?? "",
      value: latestValue,
      position: latestValue ?? lastPlotted ?? undefined,
      stats: summarizeBuckets(data.buckets),
    },
  ];
  const valueProbe = linkView ? null : <GraphValueProbe items={valueItems} onMeasure={setValueMeasure} />;
  const graphType = widget.config.graphType ?? "line";
  const style = graphStyle(widget.config);
  const overlay = thresholdOverlay(widget.config, sensor);
  const { lines, bands } = overlay;
  // 警報の帯。しきい値の線・色の帯の設定（thresholdMode）とは別。線の点と同じ値で判定する（しきい値が未設定なら帯なし）
  const linePoints: TrendPoint[] = chartData.flatMap((point) => (typeof point.value === "number" ? [{ time: point.time, value: point.value }] : []));
  const alarmBands =
    showBands && sensor
      ? computeBands(toBandSamples(data.buckets, data.bucketSeconds), trendLimits(sensor), gapThreshold(linePoints, data.bucketSeconds * 1000))
      : [];
  const alarmBandElements = renderAlarmBands(alarmBands, bounds.from, bounds.to);
  const yDomain = graphYDomain(
    widget.config,
    overlay.axisValues,
    // 縦軸の範囲は、今日と比較の両方が入るようにそろえる
    [...chartData, ...comparePoints].flatMap((point) => (typeof point.value === "number" ? [point.value] : [])),
  );
  // 縦軸の目盛りは等間隔の切りのよい数（範囲が数で決まっているときだけ。axisTicks）
  const yTicks = axisTicks(yDomain);
  const ends = bandEnds(
    widget.config,
    chartData.map((point) => point.value),
    overlay.axisValues,
  );

  // 横軸の共通の設定（時刻の数値を、表示用の文字列に変換する）
  const xAxisProps = {
    dataKey: "time",
    type: "number" as const,
    domain: [bounds.from, bounds.to] as [number, number],
    // リンクの画面では、取得の範囲が表示の範囲より広いことがある。はみ出す線は枠で切る（軸を広げない）
    allowDataOverflow: linkView !== undefined,
    // 目盛りは切りのよい時刻（10:00・10:10 …）。recharts に任せると、範囲の端から等分した半端な時刻（9:58:22 など）になる
    ticks: timeTicks(bounds.from, bounds.to),
    tickFormatter: formatTime,
    tick: { fontSize: 10 },
    axisLine: false,
  };
  // 値の札に、時刻の下へ添える文。警報の帯の中なら「警報 11:42〜12:58 最高 89.2」、比較の線があれば「昨日 62.4（差 +4.1）」
  // （比較の線は今の線と別のデータなので、札の値の行ではなく、ここで出す）
  const pointNotes = (time: number): string[] => {
    const format = (value: number) => formatTooltipValue(value, sensor?.unit);
    const notes: string[] = [];
    const band = bandAt(alarmBands, time, halfBucketMs);
    if (band) notes.push(describeBand(band, formatTime, format));
    const comparePoint = compareMode === "none" ? null : pointNear(comparePoints, time, halfBucketMs * 2);
    if (comparePoint) notes.push(describeCompare(compareMode, comparePoint.value, chartData.find((point) => point.time === time)?.value ?? null, format));
    return notes;
  };
  const seriesName = sensor?.name ?? "値";
  const selection = drag.selection;
  const showTooltip = style.showTooltip;
  // 凡例は下の中央に、短い線と名前だけ（今の値は、右の札に任せる）
  const legend = style.legendPosition === "off" ? null : <Legend iconType="plainline" verticalAlign="bottom" align="center" wrapperStyle={{ fontSize: 12 }} />;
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
      notes={pointNotes}
      bar={isBar}
    />
  ) : null;

  return (
    <div className="relative flex h-full flex-col">
      {/* リンクの画面は、上にグラフの名前と今の値を出すので、見出しを出さない */}
      {!linkView && (
        <GraphBand
          title={widget.config.title?.trim() || sensor?.name || "センサー"}
          control={periodControl}
          rangeFrom={bounds.from}
          rangeTo={bounds.to}
          locked={editing}
          onOpenSettings={frame.onPatchConfig ? () => setSettingsOpen(true) : undefined}
        />
      )}
      {settingsOpen && frame.onPatchConfig && (
        <GraphSettingsDialog widget={widget} sensors={sensors} onSave={frame.onPatchConfig} onClose={() => setSettingsOpen(false)} />
      )}
      {!linkView && (
        <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <GraphViewControls rangeFrom={bounds.from} nowMs={now} compareDisabledReason={isBar ? "棒グラフでは、昨日・先週を重ねられません" : undefined} />
        </div>
      )}
      <div className="flex min-h-0 flex-1 gap-1.5">
      <div ref={chartRef} className="min-h-0 min-w-0 flex-1 select-none" style={{ touchAction: graphTouchAction(linkView) }} {...pointer.handlers}>
        <ResponsiveContainer width="100%" height="100%">
          {graphType === "bar" ? (
            <BarChart data={chartData} margin={chartMargin} {...pointerHandlers}>
              {gridLines}
              {legend}
              <XAxis {...xAxisProps} />
              <YAxis domain={yDomain} ticks={yTicks} width={Y_AXIS_WIDTH} axisLine={false} tick={{ fontSize: 10 }} tickFormatter={formatAxisTick} label={yAxisLabel} />
              {alarmBandElements}
              <Bar dataKey="value" name={seriesName} fill={color} isAnimationActive={false} />
              {renderThresholdBands(bands, ends)}
              {renderThresholdLines(lines)}
              {selection && <ReferenceArea x1={selection.x1} x2={selection.x2} />}
              {pointLabel}
              {valueProbe}
            </BarChart>
          ) : graphType === "area" ? (
            <AreaChart data={lineRows} margin={chartMargin} {...pointerHandlers}>
              {gridLines}
              {legend}
              <XAxis {...xAxisProps} />
              <YAxis domain={yDomain} ticks={yTicks} width={Y_AXIS_WIDTH} axisLine={false} tick={{ fontSize: 10 }} tickFormatter={formatAxisTick} label={yAxisLabel} />
              {alarmBandElements}
              {compareLine}
              <Area
                dataKey="value"
                name={seriesName}
                type={style.curveType}
                stroke={color}
                strokeWidth={style.lineWidth}
                fill={color}
                fillOpacity={style.fillOpacity}
                dot={style.showPoints}
                isAnimationActive={false}
              />
              {renderThresholdBands(bands, ends)}
              {renderThresholdLines(lines)}
              {selection && <ReferenceArea x1={selection.x1} x2={selection.x2} />}
              {pointLabel}
              {valueProbe}
            </AreaChart>
          ) : (
            <LineChart data={lineRows} margin={chartMargin} {...pointerHandlers}>
              {gridLines}
              {legend}
              <XAxis {...xAxisProps} />
              <YAxis domain={yDomain} ticks={yTicks} width={Y_AXIS_WIDTH} axisLine={false} tick={{ fontSize: 10 }} tickFormatter={formatAxisTick} label={yAxisLabel} />
              {alarmBandElements}
              {compareLine}
              <Line
                type={style.curveType}
                dataKey="value"
                name={seriesName}
                stroke={color}
                strokeWidth={style.lineWidth}
                dot={style.showPoints}
                isAnimationActive={false}
              />
              {renderThresholdBands(bands, ends)}
              {renderThresholdLines(lines)}
              {selection && <ReferenceArea x1={selection.x1} x2={selection.x2} />}
              {pointLabel}
              {valueProbe}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
      {/* 右に、今の値（リンクの画面では出さない） */}
      {!linkView && (
        <GraphValues items={valueItems} decimals={widget.config.decimals} measure={valueMeasure} />
      )}
      </div>
    </div>
  );
}
