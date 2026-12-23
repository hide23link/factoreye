/**
 * ラインの部品「数値と状態」。ラインの状態、生産数と目標、ライン速度、今の間隔、停止・遅れと失った時間を出す（出口の工程）。
 *
 * 【誰が使うか】WidgetCard.tsx と DashboardLinkView.tsx が、種類が "LineKpi" のときに出す。
 */
import { useRef, type ReactNode } from "react";

import type { LineData } from "../../hooks/useLineData";
import { useElementSize } from "../../hooks/useElementSize";
import { PART_COLOR, PART_LABEL, PART_MARK, formatSeconds } from "../../lib/line-state";
import { formatDuration } from "../../lib/line-definition";
import type { Line, Widget } from "../../types";
import { BOX } from "./line-style";
import { LinePart } from "./LinePart";

export function LineKpiWidget({ widget }: { widget: Widget }) {
  return <LinePart widget={widget}>{(line, data) => <Kpi line={line} data={data} />}</LinePart>;
}

/** この幅より狭いと、状態を 1 段にして、残りを 2 列にする（px） */
const WIDE = 620;

function Kpi({ line, data }: { line: Line; data: LineData }) {
  const ref = useRef<HTMLDivElement>(null);
  const { width } = useElementSize(ref);
  const wide = width >= WIDE;
  const { summary } = data;
  const color = PART_COLOR[summary.state];
  const target = line.shiftTarget;
  const rate = target && summary.produced !== null ? Math.round((summary.produced / target) * 100) : null;
  const unsure = summary.state === "stop" && line.offlineSeconds > 0 && summary.outputs.some((v) => !v.periodic);
  const estimated = summary.outputs.some((v) => v.estimated && v.interval !== null);

  return (
    <div ref={ref} className={`grid min-h-0 flex-1 gap-1.5 overflow-auto ${wide ? "grid-cols-[1.35fr_repeat(4,minmax(0,1fr))]" : "grid-cols-2 content-start"}`}>
      <Tile label={summary.stage ? `状態（出口: ${summary.stage.name}）` : "状態"} color={color} className={wide ? "" : "col-span-2"}>
        <p className="text-2xl font-extrabold" style={{ color }} data-testid="line-kpi-state">
          {PART_MARK[summary.state]} {PART_LABEL[summary.state]}
        </p>
        {unsure && <p className="text-[11px] text-[#4a5d85]">通信なしとは区別できません（物が通らない間の受信がないため）</p>}
      </Tile>
      <Tile label="本日の生産数" note={target ? `目標 ${target.toLocaleString("ja-JP")} 個（${rate ?? "—"}%）` : "目標は未設定"}>
        <Value value={summary.produced === null ? "—" : summary.produced.toLocaleString("ja-JP")} unit="個" />
        {rate !== null && (
          <div className="h-2 overflow-hidden rounded-full bg-[#c5dcf5]">
            <div className="h-full rounded-full bg-[#0c7a39]" style={{ width: `${Math.min(100, rate)}%` }} />
          </div>
        )}
      </Tile>
      <Tile label="ライン速度" note={`目標 ${100 - line.tolerancePercent}〜${100 + line.tolerancePercent}%`}>
        <Value value={summary.speed === null ? "—" : summary.speed.toFixed(0)} unit="%" />
      </Tile>
      <Tile label="今の間隔" note={`基準 ${formatSeconds(summary.base)} ±${line.tolerancePercent}%`}>
        <Value value={summary.interval === null ? "—" : `${estimated ? "約" : ""}${formatSeconds(summary.interval)}`} />
      </Tile>
      <Tile label="停止・遅れ（本日）" note={`失った時間 ${formatDuration(summary.lostSeconds)}`} className={wide ? "" : "col-span-2"}>
        <Value value={summary.outputs.length === 0 ? "—" : String(summary.troubles)} unit="回" />
      </Tile>
    </div>
  );
}

function Tile({ label, note, color, className = "", children }: { label: string; note?: string; color?: string; className?: string; children: ReactNode }) {
  return (
    <div className={`flex min-w-0 flex-col justify-center gap-0.5 border-l-4 px-2 py-1 text-center ${BOX} ${className}`} style={color ? { borderLeftColor: color } : undefined}>
      <p className="text-xs font-bold text-[#4a5d85]">{label}</p>
      {children}
      {note && <p className="text-[11px] tabular-nums text-[#4a5d85]">{note}</p>}
    </div>
  );
}

function Value({ value, unit }: { value: string; unit?: string }) {
  return (
    <p className="break-words text-2xl font-extrabold tabular-nums leading-tight sm:text-3xl">
      {value}
      {unit && <span className="ml-0.5 text-sm">{unit}</span>}
    </p>
  );
}
