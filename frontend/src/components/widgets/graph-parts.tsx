/**
 * グラフ系ウィジェット（センサーグラフ・複数センサー比較）で共通の部品。
 *
 * 【誰が使うか】SensorGraphWidget、MultiSensorComparisonWidget、GraphLinkView（LinkGraphView の型）。
 */
import { CartesianGrid, ReferenceArea, ReferenceLine } from "recharts";

import type { ThresholdBand, ThresholdLine } from "../../lib/graph-config";
import type { AlarmBand } from "../../lib/threshold-bands";
import { timeTicks } from "../../lib/trend-stack";

/** グラフの区間数（表示の横幅に合わせた本数の目安。API の上限は 1000） */
export const GRAPH_BUCKETS = 500;

/**
 * リンクの画面（グラフ 1 つを 1 画面で見る）が、グラフに渡す表示の指定。
 * 渡すと、ダッシュボードの期間（useTimeRangeStore）を読まず、この範囲で描く。
 * 指の操作はリンクの画面が受けるので、グラフのドラッグ選択・吹き出し・凡例・見出しは出さない（線・色・縦軸は同じ）。
 */
export interface LinkGraphView {
  /** 表示する範囲（ミリ秒）。指を動かしている間は、指に合わせて毎回変わる */
  bounds: { from: number; to: number };
  /**
   * 取得する範囲（ミリ秒）。指を離して少ししてから決まる（指を動かすたびに取り直さないため）。
   * 決まるまでは、前に取れたデータを、表示する範囲の横軸に描く
   */
  fetchBounds: { from: number; to: number };
  /** 今を見ているか（true なら、グラフの設定の間隔で取り直す） */
  live: boolean;
  /** タップした時刻（リンクの画面が、上の数字に出す）。グラフには縦線を引かない（点の横の値の札を出す）。無ければ null */
  cursorTime: number | null;
  /** ダッシュボード全体の一覧のとき true。グラフの枠の touch-action を pan-y にして、グラフの上からも縦にスクロールできるようにする */
  scrollY?: boolean;
}

/** グラフの枠の touch-action。リンクの 1 グラフ画面は none（指の操作を全部こちらで受ける）、一覧・ふつうのダッシュボードは pan-y（縦はスクロール） */
export function graphTouchAction(linkView: LinkGraphView | undefined): "none" | "pan-y" {
  return linkView && !linkView.scrollY ? "none" : "pan-y";
}

const THRESHOLD_COLOR: Record<ThresholdLine["severity"], string> = { warning: "var(--fe-amb)", critical: "var(--fe-red)" };

/** しきい値の線（軽故障は橙、重故障は赤の破線）。recharts のグラフの子として並べる */
export function renderThresholdLines(lines: ThresholdLine[]) {
  return lines.map((line) => (
    <ReferenceLine
      key={`${line.severity}-${line.label}`}
      y={line.value}
      stroke={THRESHOLD_COLOR[line.severity]}
      strokeDasharray="5 4"
      ifOverflow="extendDomain"
      label={{ value: `${line.label} ${line.value}`, position: "insideTopRight", fontSize: 10, fill: THRESHOLD_COLOR[line.severity] }}
    />
  ));
}

/** しきい値の色の帯（軽故障は橙、重故障は赤）。端のない側は ends（グラフの下端・上端、bandEnds）まで塗る。範囲の外へはみ出す分は、グラフの枠で切る */
export function renderThresholdBands(bands: ThresholdBand[], ends: { low: number; high: number }) {
  return bands.map((band) => (
    <ReferenceArea
      key={`${band.severity}-${band.from ?? "min"}-${band.to ?? "max"}`}
      y1={band.from ?? ends.low}
      y2={band.to ?? ends.high}
      fill={THRESHOLD_COLOR[band.severity]}
      fillOpacity={0.12}
      stroke="none"
      ifOverflow="hidden"
    />
  ));
}

/** 警報の帯 1 つの絵。塗り（透明度 0.16）と上辺の 3px の線。幅は最低 2px（1 点だけの帯でも見えるように） */
function drawAlarmBand({ x, y, width, height }: { x?: number; y?: number; width?: number; height?: number }, color: string) {
  const left = x ?? 0;
  const top = y ?? 0;
  const barWidth = Math.max(2, width ?? 0);
  return (
    <g data-testid="threshold-band" pointerEvents="none">
      <rect x={left} y={top} width={barWidth} height={height ?? 0} style={{ fill: color }} fillOpacity={0.16} />
      <rect x={left} y={top} width={barWidth} height={3} style={{ fill: color }} />
    </g>
  );
}

/**
 * 警報の帯（しきい値を超えた時間の縦の帯。注意＝橙、警報＝赤）。recharts のグラフの子として、線より前に並べる。
 * 左右の端は、表示範囲（from〜to）の中に収める。
 */
export function renderAlarmBands(bands: ReadonlyArray<AlarmBand>, from: number, to: number) {
  return bands.map((band) => (
    <ReferenceArea
      key={`alarm-band-${band.startMs}`}
      x1={Math.max(band.startMs, from)}
      x2={Math.min(band.endMs, to)}
      ifOverflow="hidden"
      shape={(props: { x?: number; y?: number; width?: number; height?: number }) => drawAlarmBand(props, THRESHOLD_COLOR[band.level])}
    />
  ));
}

/** 値の文字（今の値の札・凡例の表・ツールチップ）。端数の多い値が幅に入らないため、有効数字 4 桁に丸める */
export function formatYTick(value: number): string {
  return String(roundForDisplay(value));
}

/** 縦軸の目盛りの文字。formatYTick と同じ丸めに、3 桁区切りを付ける（例: 76500 → 「76,500」）。値の札・表は formatYTick のまま */
export function formatAxisTick(value: number): string {
  return roundForDisplay(value).toLocaleString("ja-JP", { maximumFractionDigits: 20 });
}

function roundForDisplay(value: number): number {
  // 100 以上は小数 2 桁まで（有効数字 4 桁だと、1028.3 も 1028.5 も「1028」になり、狭い幅の値の目盛りが区別できない）
  return Math.abs(value) >= 100 ? Number(value.toFixed(2)) : Number(value.toPrecision(4));
}

/** ツールチップの値の文字。長い小数にならないよう有効数字 4 桁に丸め、単位があれば付ける（例: 「83.6 ℃」） */
export function formatTooltipValue(value: unknown, unit: string | undefined): string {
  const number = typeof value === "number" ? value : Number(value);
  const text = Number.isFinite(number) ? formatYTick(number) : String(value);
  return unit ? `${text} ${unit}` : text;
}

/**
 * 目盛りの線（実線）。横は縦軸の目盛りの高さに引き、縦は 2 段にする（Ambient と同じ）:
 * 主（濃い）= 横軸の時刻の目盛りの位置、副（薄い）= 主と主のあいだの真ん中。
 * recharts のグラフの子として並べる（配列の要素に key を付けてある）。
 * 例: renderGraphGrid({ from, to }) → 横線と主の縦線の CartesianGrid、副の縦線の CartesianGrid
 */
export function renderGraphGrid(bounds: { from: number; to: number }) {
  const major = timeTicks(bounds.from, bounds.to);
  const step = major.length >= 2 ? major[1] - major[0] : 0;
  // 副の線: 主と主のあいだ（両端の外側も、範囲に入るものは引く）
  const minor =
    step > 0 ? [major[0] - step / 2, ...major.map((time) => time + step / 2)].filter((time) => time >= bounds.from && time <= bounds.to) : [];
  return [
    <CartesianGrid key="grid-major" verticalValues={major} stroke="var(--fe-grid-major)" />,
    <CartesianGrid key="grid-minor" horizontal={false} verticalValues={minor} stroke="var(--fe-grid)" />,
  ];
}

/**
 * 縦軸の名前（グラフの左端・右端に縦書き）。YAxis の label に渡す。名前が無ければ undefined（何も出さない）。
 * 例: <YAxis label={axisNameLabel("温度 (℃)", "left")} width={70} />
 */
export function axisNameLabel(text: string | undefined, side: "left" | "right") {
  if (!text) return undefined;
  return {
    value: text,
    angle: side === "left" ? -90 : 90,
    position: side === "left" ? ("insideLeft" as const) : ("insideRight" as const),
    offset: 4,
    style: { textAnchor: "middle" as const, fill: "var(--fe-ink)", fontSize: 12, fontWeight: 700 },
  };
}

/** 縦軸の名前を置く分を含めた、縦軸の幅（目盛りの文字 + 縦書きの名前） */
export const Y_AXIS_WIDTH = 72;

/**
 * 縦軸の名前の文字。データが 1 つなら「温度 (℃)」、複数なら「温度・湿度 (℃)」（単位が同じとき）か「温度・湿度」（違うとき）。
 * 例: axisName(["温度"], "℃") → "温度 (℃)"、axisName(["温度", "湿度"], "") → "温度・湿度"
 */
export function axisName(names: string[], unit: string): string {
  const joined = names.join("・");
  return unit ? `${joined} (${unit})` : joined;
}
