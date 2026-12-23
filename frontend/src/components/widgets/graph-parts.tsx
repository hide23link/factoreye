/**
 * グラフ系ウィジェット（センサーグラフ・複数センサー比較）で共通の部品。
 *
 * 【誰が使うか】SensorGraphWidget、MultiSensorComparisonWidget、GraphLinkView（LinkGraphView の型）。
 */
import { CartesianGrid, ReferenceArea, ReferenceLine, type LabelProps } from "recharts";
import { axisSensorNames } from "../../lib/axis-kind";
import { graphAxisSides, graphDataOptions, graphSensorIds } from "../../lib/graph-config";
import { visibleSensorIds } from "../../lib/graph-settings";
import type { Sensor, Widget } from "../../types";

import { displayUnit } from "../../lib/units";
import type { ThresholdBand, ThresholdLine } from "../../lib/graph-config";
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
  return unit ? `${text} ${displayUnit(unit)}` : text;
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
 * データが 1 つも無い範囲でグラフに渡す行（範囲の両端に、値の無い行）。
 * recharts は行が 0 件だと軸の目盛りを描かない。行があれば、指定した目盛り（縦 0〜1・横の時刻）を描く。
 */
export function emptyRows(bounds: { from: number; to: number }): Array<{ time: number; value: null }> {
  return [
    { time: bounds.from, value: null },
    { time: bounds.to, value: null },
  ];
}

/** 目盛りの文字の大きさ（モックと同じ 11px） */
export const TICK_FONT_SIZE = 11;

/** グラフの余白。上を 14px あけて、いちばん上の目盛りの数字が上端に貼りつかないようにする（モックと同じ） */
export const GRAPH_MARGIN = { top: 14, right: 5, bottom: 5, left: 5 };

/** 縦軸の名前の文字の大きさ（px）。縦書きなので、文字数 × これ ＝ 名前の長さ */
const AXIS_NAME_FONT_SIZE = 12;

/**
 * 名前を、軸の高さ（px）に収まる長さにする。収まらなければ、末尾を「…」にして切る。
 * 全角も半角も 1 文字 12px として数える（半角は余るが、はみ出すよりよい）。
 * 例: fitAxisName("リビング 電波強度・洋室 電波強度", 120) → "リビング 電波強…"
 */
export function fitAxisName(text: string, heightPx: number): string {
  const maxChars = Math.max(1, Math.floor(heightPx / AXIS_NAME_FONT_SIZE));
  return text.length <= maxChars ? text : `${text.slice(0, Math.max(0, maxChars - 1))}…`;
}

/**
 * 縦軸の名前（グラフの左端・右端に縦書き）。YAxis の label に渡す。名前が無ければ undefined（何も出さない）。
 * 軸の高さに収まらない名前は、fitAxisName で「…」にして切る（全文はマウスを重ねたときの title に残す）。
 * 例: <YAxis label={axisNameLabel("温度 (℃)", "left")} width={70} />
 */
export function axisNameLabel(text: string | undefined, side: "left" | "right") {
  if (!text) return undefined;
  return {
    value: text,
    content: (props: LabelProps) => {
      // 軸の枠（左上の位置と大きさ）。recharts の型は広いので、使う形に絞る
      const box = (props.viewBox ?? {}) as { x?: number; y?: number; width?: number; height?: number };
      const centerX = side === "left" ? (box.x ?? 0) + 9 : (box.x ?? 0) + (box.width ?? 0) - 9;
      const centerY = (box.y ?? 0) + (box.height ?? 0) / 2;
      return (
        <g>
          <title>{text}</title>
          <text
            className="recharts-label"
            x={centerX}
            y={centerY}
            transform={`rotate(${side === "left" ? -90 : 90}, ${centerX}, ${centerY})`}
            textAnchor="middle"
            dominantBaseline="central"
            fill="var(--fe-ink)"
            fontSize={AXIS_NAME_FONT_SIZE}
            fontWeight={700}
          >
            {fitAxisName(text, box.height ?? Infinity)}
          </text>
        </g>
      );
    },
  };
}

/** 縦軸の名前を置く分を含めた、縦軸の幅（目盛りの文字 + 縦書きの名前） */
export const Y_AXIS_WIDTH = 72;


/**
 * 縦軸の名前の文字。名前の重複は 1 つにまとめ、3 つ以上のときは「A・B ほか N 本」に縮める。
 * 単位は、1 つだけのときに「(℃)」を付ける（呼び出し側が、単位が混ざるときは空にして渡す）。
 * 例: axisName(["温度"], "°C") → "温度 (℃)"、axisName(["A","B","C","D"], "dBm") → "A・B ほか 2 本 (dBm)"
 */
export function axisName(names: string[], unit: string): string {
  const unique = [...new Set(names)];
  const joined = unique.length > 2 ? `${unique[0]}・${unique[1]} ほか ${unique.length - 2} 本` : unique.join("・");
  const shownUnit = displayUnit(unit);
  // 名前が無い（単位から種類名が決まらない）ときは、単位だけ（例: 「%」）
  if (!joined) return shownUnit;
  return shownUnit ? `${joined} (${shownUnit})` : joined;
}

/** 縦軸の名前の最大の文字数（軸の高さに収まらない分は、表示のとき「…」にする） */
export const AXIS_NAME_MAX_LENGTH = 30;

/**
 * グラフの左右の縦軸に出る、自動の名前と、実際に出す名前（利用者が config.axisNames に入力していれば、その文字）。
 * 自動の名前は、軸に載るセンサーの単位がすべて同じなら単位から決めた種類名 1 つ（決まらない % などは単位だけ）、混ざれば表示名の並び。
 * 0〜100% にそろえた・百分率で積み上げたグラフは、実際の値でないことを名前で示す。右の名前は、左右 2 軸のときだけ（それ以外は ""）。
 * widget = 描くグラフ（設定ダイアログは、下書きを反映した widget を渡して「自動の名前」を知る）。
 */
export function graphAxisTitles(
  widget: Pick<Widget, "type" | "sensorId" | "config">,
  sensors: ReadonlyArray<Pick<Sensor, "id" | "name" | "unit">> | undefined,
): { left: string; right: string; autoLeft: string; autoRight: string } {
  const config = widget.config;
  const several = graphSensorIds(widget).length > 1;
  const ids = several ? visibleSensorIds(widget) : graphSensorIds(widget);
  const sensorOf = (id: string) => sensors?.find((s) => s.id === id);
  const unitOf = (id: string) => sensorOf(id)?.unit;
  let autoLeft: string;
  let autoRight = "";
  // MultiSensorComparison は、センサーが 1 つでも、凡例の名前・軸の単位を使う（下の複数の決め方）
  if (!several && widget.type === "SensorGraph") {
    const sensor = ids[0] ? sensorOf(ids[0]) : undefined;
    autoLeft = axisName(sensor ? axisSensorNames([sensor.unit], [sensor.name]) : ["値"], sensor?.unit ?? "");
  } else {
    const options = graphDataOptions(config, ids.length);
    const axis = graphAxisSides(config, ids, unitOf);
    const dual = axis.dual && options.axisMode === "shared" && options.stack === "none";
    const namesFor = (list: string[]) =>
      axisSensorNames(
        list.map((id) => unitOf(id) ?? ""),
        list.map((id) => config.seriesNames?.[id]?.trim() || sensorOf(id)?.name || id),
      );
    const on = (side: "left" | "right") => namesFor(ids.filter((id) => axis.sides[id] === side));
    autoLeft =
      options.axisMode === "normalized"
        ? axisName(["0〜100% にそろえた値"], "")
        : options.stack === "percent"
          ? axisName(["割合"], "%")
          : axisName(dual ? on("left") : namesFor(ids), axis.leftUnit);
    if (dual) autoRight = axisName(on("right"), axis.rightUnit);
  }
  return {
    autoLeft,
    autoRight,
    left: config.axisNames?.left?.trim() || autoLeft,
    right: autoRight ? config.axisNames?.right?.trim() || autoRight : "",
  };
}
