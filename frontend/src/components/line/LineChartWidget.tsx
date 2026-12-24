/**
 * ラインの部品「間隔と生産数の推移」。見る対象（出口、号機、測定値）・重ねる項目（号機の間隔・測定値を 3 つまで）・期間を選んで、グラフを出す。
 * 対象と重ねる項目の指定は、号機の ID か "v:測定値の項目の ID"。
 *
 * 【誰が使うか】WidgetCard.tsx と DashboardLinkView.tsx が、種類が "LineChart" のときに出す。
 */
import { useLineConfig } from "../../hooks/queries";
import { isMeasured, placeName, stationsOf } from "../../lib/line-definition";
import { OVER_COLORS, spanMsOf } from "../../lib/line-chart";
import type { LineData } from "../../hooks/useLineData";
import type { Line, LineSpan, Widget } from "../../types";
import { LinePart } from "./LinePart";
import { LineSelect } from "./LineSelect";
import { useViewSetting } from "./useViewSetting";
import { LineTrendChart } from "./LineTrendChart";
import { LineValueChart } from "./LineValueChart";

const MAX_OVER = 3;
const SPANS: ReadonlyArray<{ value: LineSpan; label: string }> = [
  { value: "auto", label: "期間: 自動" },
  { value: "5", label: "5分" },
  { value: "15", label: "15分" },
  { value: "60", label: "60分" },
  { value: "shift", label: "この直" },
  { value: "24h", label: "24時間" },
];

const VALUE = "v:";

/** 選べる対象: 計測している号機と、測定値の項目 */
function choices(line: Line) {
  const places = line.stages.flatMap((stage) => stage.stations.map((station) => ({ station, name: placeName(stage, station) })));
  return [
    ...places.filter(({ station }) => isMeasured(station)).map(({ station, name }) => ({ id: station.id, name })),
    ...places.flatMap(({ station, name }) => station.items.filter((item) => item.kind === "value").map((item) => ({ id: `${VALUE}${item.id}`, name: `${name} ${item.name}` }))),
  ];
}

/** 指定（対象と重ねる項目）を、号機と測定値に分けて取り出す */
function pick(line: Line, data: LineData, ids: readonly string[]) {
  const names = new Map(choices(line).map((c) => [c.id, c.name]));
  const items = data.views.flatMap((view) => view.items);
  const picked = ids.map((id, i) => ({ id, name: names.get(id) ?? "", color: OVER_COLORS[i] }));
  return {
    over: picked.flatMap(({ id, color }) => data.views.filter((v) => v.station.id === id).map((view) => ({ view, color }))),
    values: picked.flatMap(({ id, name, color }) => items.filter((v) => `${VALUE}${v.item.id}` === id).map((item) => ({ item, name, color }))),
  };
}

export function LineChartWidget({ widget }: { widget: Widget }) {
  const shifts = useLineConfig().data?.definition.shifts ?? [];
  const [targetId, setTargetId] = useViewSetting(widget, "lineStationId");
  const [span = "auto", setSpan] = useViewSetting(widget, "lineSpan");
  const [overIds = [], setOverIds] = useViewSetting(widget, "lineOverIds");
  const spanMs = (line: Line, shiftStart: number) => spanMsOf(span, line, Date.now(), shiftStart);
  // 消した指定は、出口・重ねなしに戻す。どの工程も計測していないラインの「出口」は、最初の測定値にする
  const targetOf = (line: Line) => {
    const list = choices(line);
    if (list.some((c) => c.id === targetId)) return targetId;
    return stationsOf(line).some(isMeasured) ? undefined : list[0]?.id;
  };
  const overOf = (line: Line) => overIds.filter((id) => id !== targetOf(line) && choices(line).some((c) => c.id === id)).slice(0, MAX_OVER);

  return (
    <LinePart
      widget={widget}
      minBody={150}
      spanMs={spanMs}
      controls={(line) => {
        const target = targetOf(line);
        const over = overOf(line);
        const list = choices(line);
        const others = list.filter((c) => c.id !== target && !over.includes(c.id));
        const outlet = stationsOf(line).some(isMeasured) ? [{ value: "", label: "出口" }] : [];
        return (
          <>
            <LineSelect
              label="見る対象"
              className="flex-[1_1_7rem]"
              value={target ?? ""}
              options={[...outlet, ...list.map((c) => ({ value: c.id, label: c.name }))]}
              onChange={(id) => setTargetId(id || undefined)}
            />
            <LineSelect label="期間" value={span} options={SPANS} onChange={(value) => setSpan(value as LineSpan)} />
            {over.length < MAX_OVER && others.length > 0 && (
              <LineSelect label="重ねる項目" value="" options={[{ value: "", label: "＋重ねる" }, ...others.map((c) => ({ value: c.id, label: c.name }))]} onChange={(id) => setOverIds([...over, id])} />
            )}
            {over.map((id, i) => {
              const name = list.find((c) => c.id === id)?.name ?? "";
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
        const { over, values } = pick(line, data, overOf(line));
        const span = spanMs(line, data.work.start);
        const main = data.views.flatMap((v) => v.items).find((v) => `${VALUE}${v.item.id}` === target);
        if (main) {
          const name = choices(line).find((c) => c.id === target)?.name ?? "";
          return <LineValueChart data={data} item={main} name={name} over={over} values={values} spanMs={span} shifts={shifts} />;
        }
        const views = target ? data.views.filter((v) => v.station.id === target) : data.summary.outputs;
        return views.length === 0 ? (
          <p className="p-2 text-sm text-[#4a5d85]">個数か間隔のセンサーが設定された号機がありません。</p>
        ) : (
          <LineTrendChart line={line} data={data} views={views} over={over} values={values} spanMs={span} shifts={shifts} />
        );
      }}
    </LinePart>
  );
}
