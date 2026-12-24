/**
 * ラインの部品「ライン一覧」。全ラインを 1 行ずつ、状態・間隔・生産数・目標の割合で出す。
 * 行を押すと、同じダッシュボードのラインの部品（ラインを決めていないもの）が、そのラインになる。
 *
 * 【誰が使うか】WidgetCard.tsx と DashboardLinkView.tsx が、種類が "LineList" のときに出す。
 */
import { useEffect, useRef } from "react";

import { useLineConfig } from "../../hooks/queries";
import { useElementSize } from "../../hooks/useElementSize";
import { useLineList, type LineRow } from "../../hooks/useLineList";
import { PART_COLOR, PART_LABEL, PART_MARK, formatSeconds, type PartState } from "../../lib/line-state";
import { useLineDialogStore } from "../../store/useLineDialogStore";
import { useLineSelectStore } from "../../store/useLineSelectStore";
import { useUiStore } from "../../store/useUiStore";
import type { Line, Shift, Widget } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { BOX, BUTTON, SHELL } from "./line-style";

/** この幅より狭いと、「目標に対して」の列を出さない（px） */
const WITH_TARGET = 560;
/** この幅より狭いと、「間隔」の列も出さない（px） */
const WITH_INTERVAL = 360;
/** この幅より狭いと、状態を名前の下に重ねる（px）。列を並べると、名前の幅がなくなる */
const STACKED = 280;
/** 件数を出す順（悪いものから） */
const ORDER: readonly PartState[] = ["alarm", "stop", "partial", "offline", "slow", "fast", "ok", "run", "meas", "waiting", "rest", "unset", "none"];

export function LineListWidget({ widget }: { widget: Widget }) {
  const { data: config, isError, refetch } = useLineConfig();
  const open = useLineDialogStore((s) => s.open);
  const kiosk = useUiStore((s) => s.kiosk);
  const addList = useLineSelectStore((s) => s.addList);
  useEffect(() => addList(widget.dashboardId), [addList, widget.dashboardId]);

  if (!config) {
    return isError ? <ErrorNotice message="ラインの定義を取得できませんでした。" onRetry={() => void refetch()} /> : <p className="text-sm text-gray-500">読み込み中...</p>;
  }
  const { lines, shifts } = config.definition;
  if (lines.length === 0) {
    return (
      <div className={`${SHELL} items-center justify-center text-center`}>
        <p className="text-sm">ラインがまだありません。工程と号機を登録すると表示できます。</p>
        {!kiosk && (
          <button type="button" className={`${BUTTON} !px-4 !py-2 !text-sm`} onClick={() => open({ create: true })}>
            ラインを作る
          </button>
        )}
      </div>
    );
  }
  return <List dashboardId={widget.dashboardId} lines={lines} shifts={shifts} onSettings={kiosk ? null : (lineId) => open({ lineId })} />;
}

function List({ dashboardId, lines, shifts, onSettings }: { dashboardId: string; lines: Line[]; shifts: Shift[]; onSettings: ((lineId: string) => void) | null }) {
  const { rows, retry } = useLineList(lines, shifts);
  const picked = useLineSelectStore((s) => s.picked[dashboardId]);
  const pick = useLineSelectStore((s) => s.pick);
  const ref = useRef<HTMLDivElement>(null);
  const { width } = useElementSize(ref);
  const selected = lines.find((l) => l.id === picked) ?? lines[0];
  const withTarget = width === 0 || width >= WITH_TARGET;
  const withInterval = width === 0 || width >= WITH_INTERVAL;
  const stacked = width > 0 && width < STACKED;
  const counts = ORDER.map((state) => ({ state, count: rows.filter((r) => r.summary?.state === state).length })).filter((c) => c.count > 0);

  return (
    <div ref={ref} className={`${SHELL} overflow-hidden`}>
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold">
        {counts.map(({ state, count }) => (
          <span key={state} style={{ color: PART_COLOR[state] }}>
            {PART_MARK[state]} {PART_LABEL[state]} {count}
          </span>
        ))}
        {onSettings && (
          <button type="button" className={`${BUTTON} ml-auto`} onClick={() => onSettings(selected.id)} aria-label="ラインの設定" title="ラインの設定">
            ⚙
          </button>
        )}
      </div>
      {rows.some((r) => r.failed) && <ErrorNotice message="一部のラインの測定値を取得できませんでした。" onRetry={retry} />}
      <div className={`min-h-0 flex-1 overflow-auto ${BOX}`}>
        <table className="w-full table-fixed text-xs tabular-nums">
          <colgroup>
            <col />
            {!stacked && <col className="w-[7.5rem]" />}
            {withInterval && <col className="w-[4.5rem]" />}
            <col className={stacked ? "w-[3.5rem]" : "w-[4.5rem]"} />
            {withTarget && <col className="w-[8.5rem]" />}
          </colgroup>
          <thead>
            <tr className="sticky top-0 bg-[#ddecfd] text-left">
              <th className="px-1.5 py-1">ライン</th>
              {!stacked && <th className="px-1.5 py-1">状態</th>}
              {withInterval && <th className="px-1.5 py-1">間隔</th>}
              <th className="px-1.5 py-1">生産数</th>
              {withTarget && <th className="px-1.5 py-1">目標に対して</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Row key={row.line.id} row={row} selected={row.line === selected} stacked={stacked} withInterval={withInterval} withTarget={withTarget} onPick={() => pick(dashboardId, row.line.id)} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Row({ row, selected, stacked, withInterval, withTarget, onPick }: { row: LineRow; selected: boolean; stacked: boolean; withInterval: boolean; withTarget: boolean; onPick: () => void }) {
  const { line, summary, failed } = row;
  const produced = summary?.produced ?? null;
  const rate = line.shiftTarget && produced !== null ? Math.round((produced / line.shiftTarget) * 100) : null;
  const warns = summary?.warns ?? [];

  const state = (
    <>
      {summary ? `${PART_MARK[summary.state]} ${PART_LABEL[summary.state]}` : failed ? "取得できません" : "…"}
      {warns.length > 0 && (
        <span className="ml-1 whitespace-nowrap text-[#c01d3b]" title={warns.join("、")}>
          ⚠{warns.length}
        </span>
      )}
    </>
  );
  const color = summary ? PART_COLOR[summary.state] : undefined;

  return (
    <tr className={`widget-no-drag cursor-pointer border-b border-[#cfe0f5] ${selected ? "bg-[#dcebff]" : ""}`} onClick={onPick}>
      <td className="px-1.5 py-1">
        {/* キーボードでも選べるように、名前はボタンにする */}
        <button type="button" className="min-h-8 w-full text-left font-bold [overflow-wrap:anywhere] pointer-coarse:min-h-10" aria-pressed={selected} onClick={onPick}>
          {line.name}
          {stacked && (
            <span className="block" style={{ color }}>
              {state}
            </span>
          )}
        </button>
      </td>
      {!stacked && (
        <td className="px-1.5 py-1 font-bold" style={{ color }}>
          {state}
        </td>
      )}
      {/* 停止中などは interval が null（出口の号機の今の間隔が無い） */}
      {withInterval && <td className="px-1.5 py-1">{formatSeconds(summary?.interval ?? null)}</td>}
      <td className="break-words px-1.5 py-1">{produced === null ? "—" : produced.toLocaleString("ja-JP")}</td>
      {withTarget && (
        <td className="px-1.5 py-1">
          {rate === null ? (
            "—"
          ) : (
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-14 overflow-hidden rounded-full bg-[#c5dcf5]">
                <span className="block h-full bg-[#1668d6]" style={{ width: `${Math.min(100, rate)}%` }} />
              </span>
              {rate}%
            </span>
          )}
        </td>
      )}
    </tr>
  );
}
