/**
 * ラインの部品「間隔と生産数の推移」。見る対象（出口、号機）・重ねる号機（3 つまで）・期間を選んで、グラフを出す。
 *
 * 【誰が使うか】WidgetCard.tsx と DashboardLinkView.tsx が、種類が "LineChart" のときに出す。
 */
import { useLineConfig } from "../../hooks/queries";
import { isMeasured, placeName, stationsOf } from "../../lib/line-definition";
import { OVER_COLORS, spanMsOf } from "../../lib/line-chart";
import type { Line, LineSpan, Widget } from "../../types";
import { LinePart } from "./LinePart";
import { LineSelect } from "./LineSelect";
import { useViewSetting } from "./useViewSetting";
import { LineTrendChart } from "./LineTrendChart";

const MAX_OVER = 3;
const SPANS: ReadonlyArray<{ value: LineSpan; label: string }> = [
  { value: "auto", label: "期間: 自動" },
  { value: "5", label: "5分" },
  { value: "15", label: "15分" },
  { value: "60", label: "60分" },
  { value: "shift", label: "この直" },
  { value: "24h", label: "24時間" },
];

const choices = (line: Line) => line.stages.flatMap((stage) => stage.stations.filter(isMeasured).map((station) => ({ id: station.id, name: placeName(stage, station) })));

export function LineChartWidget({ widget }: { widget: Widget }) {
  const shifts = useLineConfig().data?.definition.shifts ?? [];
  const [stationId, setStationId] = useViewSetting(widget, "lineStationId");
  const [span = "auto", setSpan] = useViewSetting(widget, "lineSpan");
  const [overIds = [], setOverIds] = useViewSetting(widget, "lineOverIds");
  const spanMs = (line: Line, shiftStart: number) => spanMsOf(span, line, Date.now(), shiftStart);
  // 消した号機の指定は、出口・重ねなしに戻す
  const targetOf = (line: Line) => (stationsOf(line).some((s) => s.id === stationId) ? stationId : undefined);
  const overOf = (line: Line) => overIds.filter((id) => id !== targetOf(line) && stationsOf(line).some((s) => s.id === id)).slice(0, MAX_OVER);

  return (
    <LinePart
      widget={widget}
      minBody={150}
      spanMs={spanMs}
      controls={(line) => {
        const target = targetOf(line);
        const over = overOf(line);
        const others = choices(line).filter((c) => c.id !== target && !over.includes(c.id));
        return (
          <>
            <LineSelect
              label="見る対象"
              className="flex-[1_1_7rem]"
              value={target ?? ""}
              options={[{ value: "", label: "出口" }, ...choices(line).map((c) => ({ value: c.id, label: c.name }))]}
              onChange={(id) => setStationId(id || undefined)}
            />
            <LineSelect label="期間" value={span} options={SPANS} onChange={(value) => setSpan(value as LineSpan)} />
            {over.length < MAX_OVER && others.length > 0 && (
              <LineSelect label="重ねる項目" value="" options={[{ value: "", label: "＋重ねる" }, ...others.map((c) => ({ value: c.id, label: c.name }))]} onChange={(id) => setOverIds([...over, id])} />
            )}
            {over.map((id, i) => {
              const name = choices(line).find((c) => c.id === id)?.name ?? "";
              return (
                <button key={id} type="button" className="widget-no-drag max-w-full rounded-full [overflow-wrap:anywhere] border bg-[#fff] px-2 py-0.5 text-xs" style={{ borderColor: OVER_COLORS[i], color: OVER_COLORS[i] }} aria-label={`${name}の重ね表示をやめる`} onClick={() => setOverIds(over.filter((o) => o !== id))}>
                  {name} ×
                </button>
              );
            })}
          </>
        );
      }}
    >
      {(line, data) => {
        const target = targetOf(line);
        const views = target ? data.views.filter((v) => v.station.id === target) : data.summary.outputs;
        const over = overOf(line).flatMap((id) => data.views.filter((v) => v.station.id === id));
        return views.length === 0 ? (
          <p className="p-2 text-sm text-[#4a5d85]">個数か間隔のセンサーが設定された号機がありません。</p>
        ) : (
          <LineTrendChart line={line} data={data} views={views} over={over} spanMs={spanMs(line, data.work.start)} shifts={shifts} />
        );
      }}
    </LinePart>
  );
}
