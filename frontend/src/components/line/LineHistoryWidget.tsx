/**
 * ラインの部品「停止・遅れ・異常の履歴」。本日の停止・遅れ・通信なしを新しい順に出し、号機で絞れる。
 * （直の設定を入れるまでは、直ではなく本日の記録。異常は PLC の項目を足すときに入れる）
 *
 * 【誰が使うか】WidgetCard.tsx と DashboardLinkView.tsx が、種類が "LineHistory" のときに出す。
 */
import { useRef, useState } from "react";

import type { LineData } from "../../hooks/useLineData";
import { useElementSize } from "../../hooks/useElementSize";
import { useNarrowScreen } from "../../hooks/useNarrowScreen";
import { placeName } from "../../lib/line-definition";
import type { HistoryRow } from "../../lib/line-state";
import { formatChartTime } from "../../lib/time";
import type { Widget } from "../../types";
import { BOX } from "./line-style";
import { LineSelect } from "./LineSelect";
import { LinePart } from "./LinePart";
import { useViewSetting } from "./useViewSetting";

export function LineHistoryWidget({ widget }: { widget: Widget }) {
  const [stationId, setStationId] = useViewSetting(widget, "lineStationId");
  return (
    <LinePart
      widget={widget}
      minBody={100}
      controls={(line) => (
        <LineSelect
          label="地点で絞る"
          className="flex-[1_1_5rem]"
          value={stationId ?? ""}
          options={[{ value: "", label: "すべての地点" }, ...line.stages.flatMap((stage) => stage.stations.map((station) => ({ value: station.id, label: placeName(stage, station) })))]}
          onChange={(id) => setStationId(id || undefined)}
        />
      )}
    >
      {(_line, data) => <History data={data} stationId={stationId} />}
    </LinePart>
  );
}

/** この幅より狭いと、場所の列を内容の上に移す（px） */
const WITH_PLACE = 420;
/** この幅より狭いと、表にせず、1 件を縦に並べる（px） */
const TABLE = 230;
/** 部品の中でスクロールさせない画面（スマホ）で、最初に出す件数 */
const PHONE_ROWS = 10;
/** 一度に描く件数の上限 */
const MAX_ROWS = 100;

const EMPTY = "本日の停止・遅れはありません";
const KIND = { stop: ["停止", "#c01d3b"], slow: ["注意", "#b45309"], offline: ["通信なし", "#64748b"] } as const;

function History({ data, stationId }: { data: LineData; stationId: string | undefined }) {
  const ref = useRef<HTMLDivElement>(null);
  const { width } = useElementSize(ref);
  const phone = useNarrowScreen();
  const [all, setAll] = useState(false);
  const rows = data.history.filter((row) => !stationId || row.stationId === stationId);
  const shown = rows.slice(0, phone && !all ? PHONE_ROWS : MAX_ROWS);
  const withPlace = width === 0 || width >= WITH_PLACE;

  const narrow = width > 0 && width < TABLE;

  return (
    <div ref={ref} className={`min-h-0 flex-1 overflow-auto ${BOX}`}>
      {narrow ? (
        <ul className="text-xs tabular-nums">
          {shown.map((row) => (
            <Item key={`${row.stationId}-${row.kind}-${row.time}`} row={row} />
          ))}
          {rows.length === 0 && <li className="px-1.5 py-2 text-[#4a5d85]">{EMPTY}</li>}
        </ul>
      ) : (
      <table className="w-full text-xs tabular-nums">
        <thead>
          <tr className="bg-[#ddecfd] text-left">
            <th className="w-[1%] whitespace-nowrap px-1.5 py-1">時刻</th>
            {withPlace && <th className="px-1.5 py-1">場所</th>}
            <th className="px-1.5 py-1">内容</th>
            <th className="w-[1%] whitespace-nowrap px-1.5 py-1">状態</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => (
            <Row key={`${row.stationId}-${row.kind}-${row.time}`} row={row} withPlace={withPlace} />
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={4} className="px-1.5 py-2 text-[#4a5d85]">
                {EMPTY}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      )}
      {phone && !all && rows.length > PHONE_ROWS && (
        <button type="button" className="w-full py-2 text-xs font-semibold text-[#1668d6]" onClick={() => setAll(true)}>
          もっと見る（全 {rows.length} 件）
        </button>
      )}
    </div>
  );
}

const stateWord = (row: HistoryRow) => (row.ongoing && row.kind === "stop" ? "停止中" : KIND[row.kind][0]);

function Item({ row }: { row: HistoryRow }) {
  return (
    <li className="border-b border-[#cfe0f5] px-1.5 py-1 [overflow-wrap:anywhere]">
      <span className="flex flex-wrap justify-between gap-x-2 font-bold">
        <span>{formatChartTime(row.time, false)}</span>
        <span style={{ color: KIND[row.kind][1] }}>{stateWord(row)}</span>
      </span>
      <span className="block text-[11px] text-[#4a5d85]">{row.place}</span>
      {row.text}
    </li>
  );
}

function Row({ row, withPlace }: { row: HistoryRow; withPlace: boolean }) {
  const color = KIND[row.kind][1];
  return (
    <tr className="border-b border-[#cfe0f5] align-top">
      <td className="whitespace-nowrap px-1.5 py-1 font-bold">{formatChartTime(row.time, false)}</td>
      {withPlace && <td className="break-words px-1.5 py-1">{row.place}</td>}
      <td className="break-words px-1.5 py-1">
        {!withPlace && <span className="block text-[11px] text-[#4a5d85]">{row.place}</span>}
        {row.text}
      </td>
      <td className="whitespace-nowrap px-1.5 py-1 font-bold" style={{ color }}>
        {stateWord(row)}
      </td>
    </tr>
  );
}
