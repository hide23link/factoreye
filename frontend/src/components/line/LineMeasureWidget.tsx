/**
 * ラインの部品「測定値と信号」。号機の項目（温度・電流などの測定値、運転信号、異常コード）ごとに、今の値・範囲・直近 30 分の線を出す。
 * 範囲（上限・下限）はセンサーのアラームしきい値。通信なしの号機の値は「—」。
 *
 * 【誰が使うか】WidgetCard.tsx と DashboardLinkView.tsx が、種類が "LineMeasure" のときに出す。
 */
import { SPARK_MS, type LineData } from "../../hooks/useLineData";
import { useNarrowScreen } from "../../hooks/useNarrowScreen";
import { placeName } from "../../lib/line-definition";
import { rangeText, type ItemView } from "../../lib/line-items";
import type { StationView } from "../../lib/line-state";
import type { Widget } from "../../types";
import { BOX } from "./line-style";
import { LinePart } from "./LinePart";
import { useFit } from "./useFit";

export function LineMeasureWidget({ widget }: { widget: Widget }) {
  return <LinePart widget={widget} minBody={90}>{(_line, data) => <Measures data={data} />}</LinePart>;
}

/** 詰め方: 0 = そのまま、1 = 線を消す、2 = 範囲も消して小さくする */
const DENSEST = 2;

function Measures({ data }: { data: LineData }) {
  const tiles = data.views.flatMap((view) => view.items.map((item) => ({ view, item })));
  const fit = useFit(tiles.length, DENSEST);
  // スマホは中身に合わせて高さが決まるので、詰めない
  const phone = useNarrowScreen();
  const level = phone ? 0 : fit.level;
  return (
    <div ref={fit.ref} className="min-h-0 flex-1 overflow-auto">
      {tiles.length === 0 ? (
        <p className="p-2 text-sm text-[#4a5d85]">このラインには、測定値や信号の項目がありません。「ラインの設定」で号機に追加してください。</p>
      ) : (
        <div className={`grid gap-1.5 ${level === 2 ? "grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]"}`}>
          {tiles.map(({ view, item }) => (
            <Tile key={item.item.id} view={view} item={item} level={level} now={data.now} />
          ))}
        </div>
      )}
    </div>
  );
}

function Tile({ view, item, level, now }: { view: StationView; item: ItemView; level: number; now: number }) {
  const place = placeName(view.stage, view.station);
  return (
    <div className={`min-w-0 border-l-4 px-2 py-0.5 [overflow-wrap:anywhere] ${BOX}`} style={item.bad ? { borderLeftColor: "#c01d3b" } : undefined} title={`${place} ${item.item.name} ${item.text}${item.item.kind === "value" && item.sensor ? `（${rangeText(item)}）` : ""}`} data-testid="line-measure">
      <p className="text-[11px] leading-tight text-[#4a5d85]">{place}</p>
      <p className="text-xs font-bold leading-tight">{item.item.name}</p>
      <p className={`font-extrabold tabular-nums leading-tight ${level === 2 ? "text-base" : "text-2xl"} ${item.bad ? "text-[#c01d3b]" : ""}`}>
        {item.bad && "⚠ "}
        {item.text}
      </p>
      {level < 2 && item.item.kind === "value" && item.sensor && <p className="text-[11px] leading-tight text-[#4a5d85]">{rangeText(item)}</p>}
      {level === 0 && item.item.kind === "value" && item.value !== null && <Spark item={item} now={now} />}
    </div>
  );
}

/** 直近 30 分の線 */
function Spark({ item, now }: { item: ItemView; now: number }) {
  const points = item.samples.filter((s) => s.time >= now - SPARK_MS);
  if (points.length < 2) return null;
  const values = points.map((s) => s.avg);
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const line = points.map((s) => `${((s.time - (now - SPARK_MS)) / SPARK_MS) * 100},${21 - ((s.avg - low) / span) * 18}`).join(" ");
  return (
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" className="block h-6 w-full" role="img" aria-label="直近30分の線">
      <polyline fill="none" stroke={item.bad ? "#c01d3b" : "#1668d6"} strokeWidth={1.5} vectorEffect="non-scaling-stroke" points={line} />
    </svg>
  );
}
