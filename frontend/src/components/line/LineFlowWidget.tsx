/**
 * ラインの部品「ライン全体図」。工程を左から右へ、並列の号機を縦に並べ、号機ごとの状態・今の間隔・生産数を出す。
 * 狭いとき（スマホなど）は上から下へ並べる。入りきらないときは表示を詰め、それでも入らなければ部品の中でスクロールする。
 *
 * 【誰が使うか】WidgetCard.tsx と DashboardLinkView.tsx が、種類が "LineFlow" のときに出す。
 */
import { Fragment, useLayoutEffect, useRef, useState } from "react";

import type { LineData } from "../../hooks/useLineData";
import { useElementSize } from "../../hooks/useElementSize";
import { PART_COLOR, PART_LABEL, PART_MARK, formatSeconds, passedSince, type StationView } from "../../lib/line-state";
import type { Line, Widget } from "../../types";
import { LinePart } from "./LinePart";

export function LineFlowWidget({ widget }: { widget: Widget }) {
  return <LinePart widget={widget}>{(line, data) => <Flow line={line} data={data} />}</LinePart>;
}

/** この幅より狭いと、上から下へ並べる（px） */
const VERTICAL = 420;
/**
 * 表示の詰め方。入りきる最初のものを使う。
 * 0 = そのまま、1 = 名前と状態を 1 行にする、2 = 工程名を消して全部を続けて書く、3 = 間隔と生産数を消す（最後の手段）
 */
const DENSEST = 3;

function useFit(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const size = useElementSize(ref);
  const key = `${size.width}x${size.height}:${count}`;
  const [fit, setFit] = useState({ key, level: 0 });
  const level = fit.key === key ? fit.level : 0;
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && level < DENSEST && el.scrollHeight > el.clientHeight + 1) setFit({ key, level: level + 1 });
  }, [key, level]);
  return { ref, level, width: size.width };
}

function Flow({ line, data }: { line: Line; data: LineData }) {
  const { ref, level, width } = useFit(data.views.length);
  const vertical = width > 0 && width < VERTICAL;
  return (
    <div ref={ref} className="min-h-0 flex-1 overflow-auto">
      <div className={`flex min-h-full items-stretch justify-center ${vertical ? "flex-col items-center" : "flex-row flex-wrap content-center gap-y-1.5"}`} aria-label="ライン全体図" role="group">
        {line.stages.map((stage, i) => (
          <Fragment key={stage.id}>
            {i > 0 && (
              <span aria-hidden="true" className="self-center px-0.5 font-bold text-[#1668d6]">
                {vertical ? "↓" : "→"}
              </span>
            )}
            <div className={`flex min-w-0 flex-col justify-center gap-1 ${vertical ? "w-full max-w-xs" : `max-w-60 ${level >= 2 ? "flex-[1_1_7rem]" : "flex-[1_1_8rem]"}`}`}>
              {level < 2 && (
                <h3 className="break-words text-center text-xs font-bold text-[#4a5d85]">
                  {stage.name}
                  {stage.id === data.summary.stage?.id && <span className="ml-1 rounded bg-[#10346e] px-1 text-[10px] text-[#fff]">出口</span>}
                </h3>
              )}
              {data.views
                .filter((view) => view.stage.id === stage.id)
                .map((view) => (
                  <Station key={view.station.id} view={view} level={level} dayStart={data.dayStart} />
                ))}
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

function Station({ view, level, dayStart }: { view: StationView; level: number; dayStart: number }) {
  const { station, state, signals, interval, estimated } = view;
  const color = PART_COLOR[state];
  const count = passedSince(signals.passes, dayStart) * station.perSignal;
  // 通信なしの号機の値は「—」
  const values = state === "offline" ? "—" : `${estimated && interval !== null ? "約" : ""}${formatSeconds(interval)} / ${count.toLocaleString("ja-JP")}個`;
  const inline = level >= 2;
  return (
    <div
      className={`min-w-0 rounded-lg border-2 px-1.5 [overflow-wrap:anywhere] ${level === 0 ? "py-0.5" : "flex flex-wrap items-baseline gap-x-1.5"} ${inline ? "text-[11px]" : ""} ${state === "none" ? "border-dashed" : ""}`}
      style={{ borderColor: color, background: `color-mix(in srgb, ${color} 7%, #fff)` }}
      title={station.name}
    >
      <p className={`font-bold leading-tight ${inline ? "" : "text-sm"}`}>{station.name}</p>
      <p className={`whitespace-nowrap font-extrabold leading-tight ${inline ? "" : "text-sm"}`} style={{ color }}>
        {PART_MARK[state]} {PART_LABEL[state]}
      </p>
      {level < DENSEST && state !== "none" && state !== "unset" && <p className={`tabular-nums leading-tight text-[#4a5d85] ${inline ? "" : "w-full text-xs"}`}>{values}</p>}
    </div>
  );
}
