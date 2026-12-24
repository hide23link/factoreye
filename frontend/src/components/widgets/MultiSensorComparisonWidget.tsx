/**
 * 複数のセンサーの値を、1つのグラフに重ねて比較するウィジェット。
 *
 * 表示する時間範囲は、ダッシュボードで 1 つだけ持つ（useTimeRangeStore）。
 * センサーごとに間引いたデータを取り（useQueries）、区間の開始時刻をそろえて1本の表にしてから描く。
 * 同じ範囲・同じ区間数で取るので、時間軸はすべてのセンサーで一致する。
 *
 * 【誰が使うか】WidgetCard.tsx が、ウィジェットの種類が "MultiSensorComparison" のときに出す。
 * リンクの画面（GraphLinkView）も、同じ線・色・縦軸で描くために使う。
 * 【引数（props）】widget = このウィジェット（センサーの ID や設定を持つ）。WidgetCard が渡す。
 * linkView = リンクの画面のときだけ、GraphLinkView が渡す（範囲・今か・タップした時刻。graph-parts の LinkGraphView）。
 */
import { keepPreviousData, useQueries } from "@tanstack/react-query";
import { resolveRefetchMs } from "../../lib/refresh-interval";
import { useRefreshStore } from "../../store/useRefreshStore";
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

import { useLatestReadings, useSensors } from "../../hooks/queries";
import { useCursorZoom } from "../../hooks/useCursorZoom";
import { useDragSelect } from "../../hooks/useDragSelect";
import { useLiveNow } from "../../hooks/useLiveNow";
import { fetchSensorReadingsDownsampled } from "../../lib/api";
import { RAW_SUFFIX, buildRows, normalizeRows, stackedHeight, fetchSpec, withEmptyBuckets } from "../../lib/graph-series";
import { seriesLineRows, timeTicks } from "../../lib/trend-stack";
import { formatChartTime, showsDateOnAxis } from "../../lib/time";
import {
  maxRangeForBuild,
  resolveRange,
  zoomAround,
} from "../../lib/timeRange";
import { followsGlobal, ownPeriodKey, useTimeRangeStore } from "../../store/useTimeRangeStore";
import { useEditorStore } from "../../store/useEditorStore";
import type { Widget } from "../../types";
import {
  effectiveRange,
  graphColor,
  autoAxisRange,
  axisTicks,
  bandEnds,
  graphAxisSides,
  graphDataOptions,
  graphSensorIds,
  graphYAxisPlan,
  graphStyle,
  thresholdOverlay,
} from "../../lib/graph-config";
import { visibleSensorIds } from "../../lib/graph-settings";
import { useCoarsePointer } from "../../hooks/useCoarsePointer";
import {
  GRAPH_BUCKETS,
  emptyRows,
  Y_AXIS_WIDTH,
  TICK_FONT_SIZE,
  GRAPH_MARGIN,
  graphAxisTitles,
  axisNameLabel,
  formatAxisTick,
  renderGraphGrid,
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
import { PointValueLabel, type PointSeries } from "./PointValueLabel";
import { LegendTable, type LegendTableItem } from "./LegendTable";
import { isDimmed, tableCursorTime, toggleSelection, valueAtCursor } from "../../lib/legend-table";
import { useCursorTimeStore } from "../../store/useCursorTimeStore";
import { useState } from "react";

/**
 * 複数センサーの比較グラフ。比較するセンサーは graphSensorIds（config.sensorIds）で決まる。
 * センサーグラフ（SensorGraph）でセンサーを2つ以上にしたときも、これで描く。
 * 線・面・棒の種類と、線の色（config.colors）、ウィジェット固有の期間も反映する。
 */
export function MultiSensorComparisonWidget({ widget, linkView }: { widget: Widget; linkView?: LinkGraphView }) {
  const { data: sensors } = useSensors();
  // 設定ダイアログで「表示」を外したセンサーは、グラフ・凡例・今の値の札から外す（色は、センサー全体の並びの番号で引く）
  const allSensorIds = graphSensorIds(widget);
  const sensorIds = visibleSensorIds(widget);
  const colorOf = (sensorId: string) => graphColor(widget, allSensorIds.indexOf(sensorId));
  // 凡例の表の「今の値」に使う、全センサーの最新の測定値（1 回の取得で、ほかのウィジェットと共有）
  const { data: latest } = useLatestReadings();
  const latestById = new Map((latest?.readings ?? []).map((reading) => [reading.sensorId, reading.value]));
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
  // 直近モードでは、横軸（表示範囲）を設定の間隔（既定 30 秒）ごとに動かす
  // 描画のたびに Date.now() を読むと、取得の完了による再描画で取得のキーが毎秒変わり、毎秒取り直すため、useNow の値を使う
  const options = graphDataOptions(widget.config, sensorIds.length);
  const now = useLiveNow(options.refreshMs);
  // 期間は、そのグラフだけの期間（見出し帯のプルダウン・◀ ▶・ドラッグ・ホイール。保存しない）を、
  // 設定の「期間」・ダッシュボード全体の期間より優先する。リンクの画面は、期間の操作をリンクの画面が受ける
  const periodControl = useGraphPeriod(effectiveRange(widget, dashboardRange, globalChosen), now, maxRangeForBuild(), earliestCreatedMs(sensors, sensorIds), periodKey, independent ? undefined : syncRange, widget.id);
  const range = periodControl.range;
  const bounds = linkView?.bounds ?? resolveRange(range, now);
  // リンクの画面では、取得の範囲は表示の範囲と別に決まる（指を動かす間は取り直さない）
  const fetchBounds = linkView?.fetchBounds ?? bounds;
  const live = linkView ? linkView.live : range.mode === "relative";
  // 指の画面では、なぞっても数字を出さず（スクロールの邪魔になる）、タップしたときだけ出す。なぞって期間を選ぶ操作もしない
  const coarse = useCoarsePointer();
  // ドラッグで選んだ範囲を期間にする（同期するグラフは全体の期間、同期しないグラフはそのグラフだけ）
  const drag = useDragSelect((from, to) => {
    if (!linkView) periodControl.drag(from, to, bounds.to - bounds.from);
  });
  // リンクの画面は、指の操作を自分で受ける（ドラッグ選択・吹き出しを付けない）
  const pointerHandlers = withSharedCursor(!linkView, (bounds.to - bounds.from) / GRAPH_BUCKETS, coarse || linkView ? {} : drag.handlers, widget.id);
  // マウス（指ならタップ）の位置。値の札が使う（位置が変わっても、グラフ全体は描き直さない）
  const pointer = usePointerTracker(coarse && !linkView, linkView ? undefined : widget.id);
  // Ctrl（⌘）＋ホイールで、カーソルの時刻を中心に拡大・縮小する
  const chartRef = useCursorZoom(drag.hoverTime, (anchor, factor) => {
    if (!linkView) periodControl.setRange(zoomAround(range, anchor, factor, now, maxRangeForBuild()));
  });

  // 範囲・区間数は、ウィジェットの取得と同じ queryKey の形にする（グラフ用の取得を共有する）
  // 画面の更新間隔の選択（各グラフの設定に従う以外なら、間隔を上書きする）
  const refreshChoice = useRefreshStore((s) => s.choice);
  const spec = fetchSpec(options, fetchBounds, GRAPH_BUCKETS);
  // 合計は、横軸を区間の区切りまで広げる（今の区間と左端の区間の棒が、枠で切れないように）。リンクの画面は表示の範囲のまま
  const axisBounds = options.aggregation === "sum" && !linkView ? spec : bounds;
  const results = useQueries({
    queries: sensorIds.map((sensorId) => ({
      queryKey: [
        "readings-downsampled",
        sensorId,
        Math.round(spec.from / 1000),
        Math.round(spec.to / 1000),
        spec.buckets,
      ],
      queryFn: () =>
        fetchSensorReadingsDownsampled(
          sensorId,
          new Date(spec.from).toISOString(),
          new Date(spec.to).toISOString(),
          spec.buckets,
        ),
      refetchInterval: live ? resolveRefetchMs(refreshChoice, options.refreshMs) : false,
      // 範囲が変わって新しい取得の間も、前のデータを表示し続ける（線が消えて描き直されるのを防ぐ）
      placeholderData: keepPreviousData,
    })),
  });
  // 凡例の表で選んだセンサー（空なら全部表示）。保存しない
  const [selected, setSelected] = useState<string[]>([]);
  // 共有のカーソルの時刻（動かしていなければ null。そのときの表の値は最新）
  const cursorTime = useCursorTimeStore((s) => s.time);

  if (sensorIds.length === 0) {
    return <p className="text-sm text-gray-500">比較対象のセンサーが設定されていません</p>;
  }

  const formatTime = (ms: number) => formatChartTime(ms, showsDateOnAxis(bounds.from, bounds.to));

  // 区間の中央の時刻ごとに、各センサーの値（平均・最大・最小）を1行にまとめる。
  // 積み上げでは欠けを埋め、0〜100% にそろえるときは、センサーごとに換算する（元の値はツールチップ用に残す）
  const inputs = sensorIds.flatMap((sensorId, i) => {
    const data = results[i]?.data;
    return data ? [{ sensorId, bucketSeconds: data.bucketSeconds, buckets: withEmptyBuckets(data.buckets, spec, options.aggregation, Date.now()) }] : [];
  });
  const rawRows = buildRows(inputs, options.aggregation, { fillGaps: options.stack !== "none" });
  // 以下 chartData は値の計算用。グラフに渡す行（chartRows）は、データが無いとき両端の空の行にする
  const chartData = options.axisMode === "normalized" ? normalizeRows(rawRows, sensorIds) : rawRows;
  // 全センサーの取得が済んで、データが 1 件も無いとき（読み込み中は空の行を使わない）
  const noDataInRange = results.every((result) => result.data) && chartData.length === 0;
  const chartRows = noDataInRange ? (emptyRows(bounds) as unknown as typeof chartData) : chartData;
  // しきい値の線は、センサーが1つのときだけ重ねる（複数だと、どのセンサーの線か分からなくなるため）
  const onlySensor = sensorIds.length === 1 ? sensors?.find((s) => s.id === sensorIds[0]) : undefined;
  const style = graphStyle(widget.config);
  const overlay = thresholdOverlay(widget.config, onlySensor);
  const { lines, bands } = overlay;
  const percentStack = options.stack === "percent";
  // しきい値の帯を塗る範囲の端（帯を出すのはセンサー1つのときだけ）
  const ends = bandEnds(
    widget.config,
    chartData.flatMap((row) => (typeof row[sensorIds[0]] === "number" ? [row[sensorIds[0]]] : [])),
    overlay.axisValues,
  );
  // 単位が2種類以上なら、縦軸を左右の2つにする（実際の値のときだけ。積み上げ・0〜100% は1つの軸）
  const axis = graphAxisSides(widget.config, sensorIds, (id) => sensors?.find((s) => s.id === id)?.unit);
  const dualAxis = axis.dual && options.axisMode === "shared" && options.stack === "none";
  // 左の軸の範囲は、左に描くセンサーの値から決める（右の軸のセンサーは、右の軸の自動に任せる）
  const leftValues = chartData.flatMap((row) =>
    sensorIds.flatMap((id) => (axis.sides[id] !== "right" || !dualAxis) && typeof row[id] === "number" ? [row[id] as number] : []),
  );
  // 合計（個数）の縦軸は、指定がなければ 0 から
  const isSum = options.aggregation === "sum";
  const axisPlan = graphYAxisPlan(isSum ? { ...widget.config, yAxisMin: widget.config.yAxisMin ?? 0 } : widget.config, options, overlay.axisValues, leftValues);
  // 右の軸も、値に余白をとる（幅の狭い値が、軸の端に貼りついて消えたように見えないように）
  const rightRange = dualAxis
    ? autoAxisRange(
        chartData.flatMap((row) =>
          sensorIds.flatMap((id) => (axis.sides[id] === "right" && typeof row[id] === "number" ? [row[id] as number] : [])),
        ),
      )
    : undefined;
  const rightDomain: [number | "auto", number | "auto"] = [
    widget.config.yAxisRightMin ?? (isSum ? 0 : rightRange?.low) ?? "auto",
    widget.config.yAxisRightMax ?? rightRange?.high ?? "auto",
  ];
  const chartMargin = GRAPH_MARGIN;
  const formatYAxis = {
    values: formatAxisTick,
    percent: (v: number) => `${Math.round(v)}%`,
    percentStack: (v: number) => `${Math.round(v * 100)}%`,
  }[axisPlan.scale];
  // 積み上げるときは、すべての面・棒を同じ積み上げグループに入れる
  const stackId = options.stack === "none" ? undefined : "stack";

  const graphType = widget.config.graphType ?? "line";

  // 凡例に出す名前: 利用者が付けた名前（空欄なら、センサーの名前）
  const nameOf = (sensorId: string) =>
    widget.config.seriesNames?.[sensorId]?.trim() || sensors?.find((s) => s.id === sensorId)?.name || (sensors ? "削除したセンサー" : "");
  // 凡例の表（複数センサーのときだけ。リンクの画面・凡例「出さない」・表の設定を切にしたときは出さない。切のときは、元の凡例を位置の設定どおりに出す）
  const showLegendTable = sensorIds.length >= 2 && !linkView && style.legendPosition !== "off" && widget.config.showLegendTable !== false;
  // 合計は区間が長いので、区間の幅の半分まではその区間の値とみなす
  const cursorToleranceMs =
    options.aggregation === "sum"
      ? (spec.to - spec.from) / spec.buckets / 2
      : (2 * (fetchBounds.to - fetchBounds.from)) / GRAPH_BUCKETS;
  // 表の値は、換算前・埋め草なしの実測の行から取る（0〜100% への換算値や、積み上げのために埋めた値を出さない）
  const measuredRows = options.axisMode === "normalized" || options.stack !== "none" ? buildRows(inputs, options.aggregation) : rawRows;
  // 共有のカーソルが、このグラフの表示範囲の外にあるときは、最新の値を出す
  const tableCursor = tableCursorTime(cursorTime, bounds.from, bounds.to);
  const lastMeasured = (sensorId: string) => {
    const row = [...measuredRows].reverse().find((r) => typeof r[sensorId] === "number");
    return row ? row[sensorId] : undefined;
  };
  const legendItems: LegendTableItem[] = sensorIds.map((sensorId) => ({
    sensorId,
    name: nameOf(sensorId),
    color: colorOf(sensorId),
    unit: sensors?.find((s) => s.id === sensorId)?.unit ?? "",
    // カーソルがあればその時刻の値（線と同じ実測の行）、なければ最新の値。取れなければ「---」
    // 合計の「最新」は、最新の測定値ではなく、いちばん新しい区間の合計
    value: tableCursor === null ? ((options.aggregation === "sum" ? undefined : latestById.get(sensorId)) ?? lastMeasured(sensorId)) : valueAtCursor(measuredRows, sensorId, tableCursor, cursorToleranceMs),
  }));
  // 選ばれていない線は薄くする
  const dim = (sensorId: string) => (isDimmed(selected, sensorId) ? 0.15 : 1);

  // マウスを重ねた点の横の値の札（縦線・全系列の吹き出しの代わり。リンクの画面でも出す）。
  // 線が描かれる高さ（plotted）と、札に出す値（shown）を分ける: 0〜100% にそろえたときは換算前の値、積み上げは線の高さが合計になる
  const pointSeries: PointSeries[] = sensorIds.map((sensorId, i) => ({
    name: nameOf(sensorId),
    color: colorOf(sensorId),
    unit: sensors?.find((s) => s.id === sensorId)?.unit ?? "",
    yAxisId: dualAxis ? axis.sides[sensorId] : undefined,
    points: chartData.flatMap((row) => {
      const value = row[sensorId];
      if (typeof value !== "number") return [];
      const raw = row[`${sensorId}${RAW_SUFFIX}`];
      return [{ time: Number(row.time), plotted: stackedHeight(row, sensorIds, i, options.stack), shown: typeof raw === "number" ? raw : value }];
    }),
  }));
  const pointLabel = style.showTooltip ? (
    <PointValueLabel key="point-label" tracker={pointer.tracker} series={pointSeries} spanMs={bounds.to - bounds.from} bar={graphType === "bar"} />
  ) : null;

  // 縦軸の名前（グラフの左右の端に縦書き）。設定で入力した名前があれば、それを出す
  const axisTitles = graphAxisTitles(widget, sensors);

  // 3種類のグラフで共通の部品（軸・目盛り・凡例・ドラッグ選択・しきい値の線）
  const parts = [
    ...(style.showGrid ? renderGraphGrid(axisBounds) : []),
    <XAxis
      key="x"
      dataKey="time"
      type="number"
      domain={[axisBounds.from, axisBounds.to]}
      // リンクの画面では、取得の範囲が表示の範囲より広いことがある。はみ出す線は枠で切る（軸を広げない）
      allowDataOverflow={linkView !== undefined || noDataInRange}
      // 目盛りは切りのよい時刻（10:00・10:10 …）。recharts に任せると、範囲の端から等分した半端な時刻になる
      ticks={timeTicks(axisBounds.from, axisBounds.to)}
      tickFormatter={formatTime}
      tick={{ fontSize: TICK_FONT_SIZE }}
      axisLine={false}
    />,
    ...(dualAxis
      ? [
          <YAxis
            reversed={widget.config.yReverse === true}
            // データが無い範囲でも、決めた範囲（0〜1）の目盛りを出す（recharts は、値が全部空だと目盛りを出さない）
            allowDataOverflow={noDataInRange}
            key="y-left"
            yAxisId="left"
            orientation="left"
            domain={axisPlan.domain}
            ticks={axisPlan.scale === "values" ? axisTicks(axisPlan.domain) : undefined}
            width={Y_AXIS_WIDTH}
            axisLine={false}
            tick={{ fontSize: TICK_FONT_SIZE }}
            tickFormatter={formatAxisTick}
            label={axisNameLabel(axisTitles.left, "left")}
          />,
          <YAxis
            reversed={widget.config.yReverse === true}
            // データが無い範囲でも、決めた範囲（0〜1）の目盛りを出す（recharts は、値が全部空だと目盛りを出さない）
            allowDataOverflow={noDataInRange}
            key="y-right"
            yAxisId="right"
            orientation="right"
            domain={rightDomain}
            ticks={axisTicks(rightDomain)}
            width={Y_AXIS_WIDTH}
            axisLine={false}
            tick={{ fontSize: TICK_FONT_SIZE }}
            tickFormatter={formatAxisTick}
            label={axisNameLabel(axisTitles.right, "right")}
          />,
        ]
      : [
          <YAxis
            reversed={widget.config.yReverse === true}
            // データが無い範囲でも、決めた範囲（0〜1）の目盛りを出す（recharts は、値が全部空だと目盛りを出さない）
            allowDataOverflow={noDataInRange}
            key="y"
            domain={axisPlan.domain}
            ticks={axisPlan.scale === "values" ? axisTicks(axisPlan.domain) : undefined}
            width={Y_AXIS_WIDTH}
            axisLine={false}
            tick={{ fontSize: TICK_FONT_SIZE }}
            tickFormatter={formatYAxis}
            label={axisNameLabel(axisTitles.left, "left")}
          />,
        ]),
    // リンクの画面は、上の今の値に色の印を出すので、凡例を出さない。凡例の表を出すときも、重なるので出さない
    style.legendPosition === "off" || linkView || showLegendTable ? null : (
      <Legend
        key="legend"
        iconType="plainline" iconSize={20}
        wrapperStyle={{ fontSize: 12 }}
        layout={style.legendPosition === "right" ? "vertical" : "horizontal"}
        verticalAlign={style.legendPosition === "right" ? "middle" : "bottom"}
        align={style.legendPosition === "right" ? "right" : "center"}
      />
    ),
    ...renderThresholdBands(bands, ends),
    ...renderThresholdLines(lines),
    drag.selection ? <ReferenceArea key="sel" x1={drag.selection.x1} x2={drag.selection.x2} /> : null,
  ];
  // 各センサーの区間は時刻が揃わないことが多いため（= 行のほとんどは自分の値が無い）、
  // 線・面には、センサーごとに自分の点だけの行（受信が止まった所は値の無い行で切る）を渡す（seriesLineRows）。
  // 積み上げは、共通の行（欠けを埋めたもの）のまま、connectNulls でつなぐ（積み上げの計算に共通の行が要るため）。
  // 5 秒ごとの更新で描き直されて見えないよう、アニメーションは止める
  const ownRows = (sensorId: string, i: number) => {
    if (stackId) return {};
    // 区間の幅は、そのセンサーの取得結果から。まだ取れていなければ、表示範囲を区間の数で割った幅
    const data = results[i]?.data;
    const bucketMs = data ? data.bucketSeconds * 1000 : (fetchBounds.to - fetchBounds.from) / GRAPH_BUCKETS;
    return { data: seriesLineRows(chartData, sensorId, bucketMs), connectNulls: false };
  };
  const series = sensorIds.map((sensorId, i) => {
    const color = colorOf(sensorId);
    // 二軸のときは、センサーごとに載せる軸を指定する（指定しないと、どの軸にも載らない）
    const yAxisId = dualAxis ? axis.sides[sensorId] : undefined;
    if (graphType === "bar") {
      return (
        <Bar
          key={sensorId}
          yAxisId={yAxisId}
          dataKey={sensorId}
          name={nameOf(sensorId)}
          fill={color}
          fillOpacity={dim(sensorId)}
          stackId={stackId}
          isAnimationActive={false}
        />
      );
    }
    if (graphType === "area") {
      return (
        <Area
          key={sensorId}
          yAxisId={yAxisId}
          dataKey={sensorId}
          name={nameOf(sensorId)}
          stroke={color}
          type={style.curveType}
          strokeWidth={style.lineWidth}
          dot={style.showPoints}
          activeDot={false}
          fill={color}
          stackId={stackId}
          fillOpacity={style.fillOpacity * dim(sensorId)}
          strokeOpacity={dim(sensorId)}
          isAnimationActive={false}
          connectNulls
          {...ownRows(sensorId, i)}
        />
      );
    }
    return (
      <Line
        key={sensorId}
        yAxisId={yAxisId}
        type={style.curveType}
        dataKey={sensorId}
        name={nameOf(sensorId)}
        stroke={color}
        strokeWidth={style.lineWidth}
        strokeOpacity={dim(sensorId)}
        dot={style.showPoints}
        activeDot={false}
        isAnimationActive={false}
        connectNulls
        {...ownRows(sensorId, i)}
      />
    );
  });

  return (
    <div className="relative flex h-full flex-col">
      {/* 1 つのセンサーのときだけ、センサーの名前を見出しに出す（複数のときは見出しを出さない） */}
      {!linkView && (
        <GraphBand
          title={`${widget.config.title?.trim() || sensorIds.map(nameOf).join("・")}${spec.widenedMinutes ? `（${spec.widenedMinutes}分ごと）` : ""}`}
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
              <BarChart data={chartRows} margin={chartMargin} stackOffset={percentStack ? "expand" : "none"} {...pointerHandlers}>
                {parts}
                {series}
                {pointLabel}
              </BarChart>
            ) : graphType === "area" ? (
              <AreaChart data={chartRows} margin={chartMargin} stackOffset={percentStack ? "expand" : "none"} {...pointerHandlers}>
                {parts}
                {series}
                {pointLabel}
              </AreaChart>
            ) : (
              <LineChart data={chartRows} margin={chartMargin} {...pointerHandlers}>
                {parts}
                {series}
                {pointLabel}
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>
      {showLegendTable && (
        <LegendTable
          items={legendItems}
          selected={selected}
          onToggle={(id, multi) => setSelected((current) => toggleSelection(current, id, multi))}
          decimals={widget.config.decimals}
          atCursor={tableCursor !== null}
        />
      )}
    </div>
  );
}
