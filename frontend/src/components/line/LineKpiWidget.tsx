/**
 * ラインの部品「数値と状態」。ラインの状態、生産数と目標、ライン速度、今の間隔、停止・遅れと失った時間を出す（出口の工程）。
 * 異常と測定値の範囲外は、状態の下に「⚠」で出す。
 *
 * 【誰が使うか】WidgetCard.tsx と DashboardLinkView.tsx が、種類が "LineKpi" のときに出す。
 */
import { useRef, type ReactNode } from "react";

import type { LineData } from "../../hooks/useLineData";
import { useElementSize } from "../../hooks/useElementSize";
import { useNarrowScreen } from "../../hooks/useNarrowScreen";
import { PART_COLOR, PART_LABEL, PART_MARK, formatSeconds } from "../../lib/line-state";
import { formatDuration } from "../../lib/line-definition";
import type { Line, Widget } from "../../types";
import { BOX } from "./line-style";
import { LinePart } from "./LinePart";

export function LineKpiWidget({ widget }: { widget: Widget }) {
  return <LinePart widget={widget} minBody={90}>{(line, data) => <Kpi line={line} data={data} />}</LinePart>;
}

/** この幅より狭いと、状態を 1 段にして、残りを 2 列にする（px） */
const WIDE = 620;
/** 枠がこの高さより低いと、札をやめて 1 行ずつの文にする（px。幅が狭いと札が縦に並ぶので、高さがもっと要る） */
const LOW_WIDE = 96;
const LOW_NARROW = 240;
/** 横並びの札で、この高さより低いと字を小さくする（px） */
const DENSE = 125;

function Kpi({ line, data }: { line: Line; data: LineData }) {
  const ref = useRef<HTMLDivElement>(null);
  const { width, height } = useElementSize(ref);
  // スマホは中身に合わせて高さが決まるので、高さでは詰めない
  const phone = useNarrowScreen();
  const wide = width >= WIDE;
  const low = !phone && height > 0 && height < (wide ? LOW_WIDE : LOW_NARROW);
  const dense = !phone && wide && height > 0 && height < DENSE;
  const { summary } = data;
  const color = PART_COLOR[summary.state];
  const target = line.shiftTarget;
  const rate = target && summary.produced !== null ? Math.round((summary.produced / target) * 100) : null;
  const unsure = summary.state === "stop" && line.offlineSeconds > 0 && summary.outputs.some((v) => !v.periodic && v.signalStops.length === 0);
  const estimated = summary.outputs.some((v) => v.estimated && v.interval !== null);

  // 目標の割合と、今の時刻までの計画との差
  const diff = summary.planned !== null && summary.produced !== null ? summary.produced - summary.planned : null;
  const targetNote = !target ? "目標は未設定" : rate === null || diff === null ? `目標 ${target.toLocaleString("ja-JP")} 個` : `目標の${rate}%\u3000計画比 ${diff >= 0 ? "+" : "−"}${Math.abs(diff).toLocaleString("ja-JP")}`;
  const stateText = `${PART_MARK[summary.state]} ${PART_LABEL[summary.state]}`;
  const produced = summary.produced === null ? "—" : summary.produced.toLocaleString("ja-JP");
  const speed = summary.speed === null ? "—" : summary.speed.toFixed(0);
  const interval = summary.interval === null ? "—" : `${estimated ? "約" : ""}${formatSeconds(summary.interval)}`;
  const troubles = summary.stage === null && !data.views.some((v) => v.items.length > 0) ? "—" : String(summary.troubles);
  const outlet = summary.stage ? `状態（出口: ${summary.stage.name}）` : "状態";
  const more = summary.warns.length - 1;
  const warns = summary.warns.length > 0 ? `⚠ ${summary.warns[0]}${more > 0 ? ` ほか${more}件` : ""}` : null;
  const size = dense ? "text-xl" : "text-2xl";

  // ref を付ける要素は、どちらの形でも同じ位置の div にする（大きさの監視が付け替わらないように）
  if (low) {
    return (
      <div ref={ref} className={`flex min-h-0 flex-1 flex-wrap items-baseline justify-center gap-x-2 overflow-auto px-1 text-[11px] leading-tight tabular-nums [align-content:safe_center] ${BOX}`}>
        <span className="text-sm font-extrabold" style={{ color }} data-testid="line-kpi-state">
          {stateText}
        </span>
        {warns && <span className="font-bold text-[#c01d3b]">{warns}</span>}
        <span>生産 {produced}個</span>
        <span>速度 {speed}%</span>
        <span>間隔 {interval}</span>
        <span>停止・遅れ {troubles}回</span>
      </div>
    );
  }

  return (
    <div ref={ref} className={`grid min-h-0 flex-1 gap-1.5 overflow-auto ${wide ? "grid-cols-[1.35fr_repeat(4,minmax(0,1fr))]" : "grid-cols-2 content-start"}`}>
      <Tile label={dense ? "状態" : outlet} title={warns ? summary.warns.join("、") : outlet} color={color} className={wide ? "" : "col-span-2"}>
        <p className={`${size} font-extrabold`} style={{ color }} data-testid="line-kpi-state">
          {stateText}
        </p>
        {warns && <p className="text-[11px] font-bold text-[#c01d3b] [overflow-wrap:anywhere]">{warns}</p>}
        {unsure && !dense && <p className="text-[11px] text-[#4a5d85]">通信なしとは区別できません（物が通らない間の受信がないため）</p>}
      </Tile>
      <Tile label="生産数（この直）" note={targetNote}>
        <Value value={produced} unit="個" dense={dense} />
        {rate !== null && !dense && (
          <div className="h-2 overflow-hidden rounded-full bg-[#c5dcf5]">
            <div className="h-full rounded-full bg-[#0c7a39]" style={{ width: `${Math.min(100, rate)}%` }} />
          </div>
        )}
      </Tile>
      <Tile label="ライン速度" note={`目標 ${100 - line.tolerancePercent}〜${100 + line.tolerancePercent}%`}>
        <Value value={speed} unit="%" dense={dense} />
      </Tile>
      <Tile label="今の間隔" note={`基準 ${formatSeconds(summary.base)} ±${line.tolerancePercent}%`}>
        <Value value={interval} dense={dense} />
      </Tile>
      <Tile label="停止・遅れ（この直）" note={`失った時間 ${formatDuration(summary.lostSeconds)}`}>
        <Value value={troubles} unit="回" dense={dense} />
      </Tile>
    </div>
  );
}

function Tile({ label, title, note, color, className = "", children }: { label: string; title?: string; note?: string; color?: string; className?: string; children: ReactNode }) {
  return (
    <div className={`flex min-w-0 flex-col justify-center gap-0.5 border-l-4 px-2 py-1 text-center ${BOX} ${className}`} style={color ? { borderLeftColor: color } : undefined} title={title}>
      <p className="text-xs font-bold text-[#4a5d85]">{label}</p>
      {children}
      {note && <p className="text-[11px] tabular-nums text-[#4a5d85]">{note}</p>}
    </div>
  );
}

function Value({ value, unit, dense }: { value: string; unit?: string; dense: boolean }) {
  return (
    <p className={`break-words font-extrabold tabular-nums leading-tight ${dense ? "text-xl" : "text-2xl sm:text-3xl"}`}>
      {value}
      {unit && <span className="ml-0.5 text-sm">{unit}</span>}
    </p>
  );
}
