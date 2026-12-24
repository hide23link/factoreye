/**
 * ラインの部品「ライン全体図」。工程を左から右へ、並列の号機を縦に並べ、号機ごとの状態・今の間隔・生産数を出す。
 * 号機の測定値も出し、範囲外は赤と「⚠」、異常はコードの名前を出す。
 * 狭いとき（スマホなど）は上から下へ並べる。入りきらないときは表示を詰め、それでも入らなければ部品の中でスクロールする。
 *
 * 【誰が使うか】WidgetCard.tsx と DashboardLinkView.tsx が、種類が "LineFlow" のときに出す。
 */
import { Fragment } from "react";

import type { LineData } from "../../hooks/useLineData";
import { useNarrowScreen } from "../../hooks/useNarrowScreen";
import { PART_COLOR, PART_LABEL, PART_MARK, formatSeconds, passedSince, type StationView } from "../../lib/line-state";
import { isMeasured } from "../../lib/line-definition";
import type { Line, Widget } from "../../types";
import { LinePart } from "./LinePart";
import { useFit } from "./useFit";

export function LineFlowWidget({ widget }: { widget: Widget }) {
  return <LinePart widget={widget} minBody={100}>{(line, data) => <Flow line={line} data={data} />}</LinePart>;
}

/** この幅より狭いと、上から下へ並べる（px） */
const VERTICAL = 420;
/** PC で上から下へ並べるのに要る高さ（px） */
const TALL = 300;
/**
 * 表示の詰め方。入りきる最初のものを使う。
 * 0 = そのまま、1 = 名前と状態を 1 行にする、2 = 工程名を消して全部を続けて書く、3 = 間隔と生産数を消す、
 * 4 = 号機の印と名前だけを、矢印なしで詰めて並べる（小さい部品で、全部の号機が最初に見えるように）
 */
const DENSEST = 4;

function Flow({ line, data }: { line: Line; data: LineData }) {
  const { ref, level, width, height } = useFit(data.views.length, DENSEST);
  const phone = useNarrowScreen();
  const chips = level === DENSEST;
  // PC の低い部品は、狭くても縦に並べない（最初の 1〜2 台しか見えなくなるため）
  const vertical = !chips && width > 0 && width < VERTICAL && (phone || height >= TALL);
  return (
    <div ref={ref} className="min-h-0 flex-1 overflow-auto">
      <div className={`flex min-h-full items-stretch justify-center ${chips ? "gap-x-1 !gap-y-0.5" : ""} ${vertical ? "flex-col items-center" : "flex-row flex-wrap gap-y-1.5 [align-content:safe_center]"}`} aria-label="ライン全体図" role="group">
        {line.stages.map((stage, i) => (
          <Fragment key={stage.id}>
            {i > 0 && !chips && (
              <span aria-hidden="true" className="self-center px-0.5 font-bold text-[#1668d6]">
                {vertical ? "↓" : "→"}
              </span>
            )}
            <div className={chips ? "contents" : `flex min-w-0 flex-col justify-center gap-1 ${vertical ? "w-full max-w-xs" : `max-w-60 ${level >= 2 ? "flex-[1_1_7rem]" : "flex-[1_1_8rem]"}`}`}>
              {level < 2 && (
                <h3 className="break-words text-center text-xs font-bold text-[#4a5d85]">
                  {stage.name}
                  {stage.id === data.summary.stage?.id && <span className="ml-1 rounded bg-[#10346e] px-1 text-[10px] text-[#fff]">出口</span>}
                </h3>
              )}
              {data.views
                .filter((view) => view.stage.id === stage.id)
                .map((view) => (
                  <Station key={view.station.id} view={view} level={level} shiftStart={data.work.start} />
                ))}
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

function Station({ view, level, shiftStart }: { view: StationView; level: number; shiftStart: number }) {
  const { station, state, signals, interval, estimated } = view;
  const color = PART_COLOR[state];
  const count = passedSince(signals.passes, shiftStart) * station.perSignal;
  // 通信なしの号機の値は「—」
  const measures = view.items.filter((v) => v.item.kind === "value");
  const alarm = view.items.find((v) => v.item.kind === "alarm" && v.bad);
  const label = state === "alarm" && alarm ? alarm.text : PART_LABEL[state];
  const warned = measures.some((v) => v.bad);
  const counted = isMeasured(station);
  const values = state === "offline" ? "—" : `${estimated && interval !== null ? "約" : ""}${formatSeconds(interval)} / ${count.toLocaleString("ja-JP")}個`;
  const inline = level >= 2;
  return (
    <div
      className={`min-w-0 rounded-lg border-2 px-1.5 [overflow-wrap:anywhere] ${level === 0 ? "py-0.5" : "flex flex-wrap items-baseline gap-x-1.5"} ${inline ? "text-[11px]" : ""} ${state === "none" ? "border-dashed" : ""}`}
      style={{ borderColor: color, background: `color-mix(in srgb, ${color} 7%, #fff)` }}
      title={[`${station.name} ${label}`, ...view.items.map((v) => `${v.item.name} ${v.text}`)].join(" / ")}
    >
      <p className={`font-bold leading-tight ${inline ? "" : "text-sm"}`}>{station.name}</p>
      <p className={`whitespace-nowrap font-extrabold leading-tight ${inline ? "" : "text-sm"}`} style={{ color }}>
        {PART_MARK[state]} {level < 4 && label}
        {warned && <span className="text-[#c01d3b]"> ⚠</span>}
      </p>
      {level < 3 && counted && state !== "unset" && <p className={`tabular-nums leading-tight text-[#4a5d85] ${inline ? "" : "w-full text-xs"}`}>{values}</p>}
      {level === 0 && measures.length > 0 && (
        <p className="flex w-full flex-wrap gap-x-2 text-xs tabular-nums leading-tight">
          {measures.map((v) => (
            <span key={v.item.id} className={v.bad ? "font-extrabold text-[#c01d3b]" : ""}>
              {v.text}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
