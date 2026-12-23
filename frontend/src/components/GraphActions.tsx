/**
 * グラフの ⚙（設定ダイアログ）の上部に出す操作。全画面・表・CSV の保存・リンクのコピーをまとめる。
 *
 * ダイアログを開いている間だけ描くので、CSV のためのデータ取得は、開いたときの表示範囲で 1 回だけ行う
 * （閉じている間は取得しない）。
 *
 * 【誰が使うか】WidgetCard が、グラフの設定ダイアログに渡す。
 * 【引数（props）】widget・dashboard = 対象とその持ち主、onClose = ダイアログを閉じる、
 *   onFullscreen = 「全画面で見る」（全画面の中では渡さず、ボタンを出さない）、
 *   table = 表の開閉（全画面の中では渡さない）。
 */
import { useEffect, useRef, useState } from "react";

import { useSensors } from "../hooks/queries";
import { takeSnapshot, useWidgetSeries } from "../hooks/useWidgetSeries";
import { buildCsv, csvFileName, downloadCsv } from "../lib/csv";
import { buildGraphLinkUrl, graphName, isGraphWidget } from "../lib/graph-link";
import { buildCsvRows, linkMinutes, linkNote, periodLabel } from "../lib/widget-table";
import { useTimeRangeStore } from "../store/useTimeRangeStore";
import type { DashboardDetail, Widget } from "../types";

/** 「コピーしました」を出しておく時間（ミリ秒） */
export const COPY_NOTICE_MS = 1500;

const BUTTON =
  "min-h-11 rounded border border-gray-300 px-4 text-[15px] text-gray-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50";

export interface GraphActionsProps {
  widget: Widget;
  dashboard: DashboardDetail;
  onClose: () => void;
  onFullscreen?: () => void;
  table?: { shown: boolean; toggle: () => void };
}

export function GraphActions({ widget, dashboard, onClose, onFullscreen, table }: GraphActionsProps) {
  const dashboardRange = useTimeRangeStore((s) => s.range);
  const { data: sensors } = useSensors();
  const [snapshot] = useState(() => takeSnapshot(widget, dashboardRange));
  const exportData = useWidgetSeries(widget, snapshot);
  // 「コピーしました」などの文字（null は出していない）
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const noticeTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    },
    [],
  );
  const canLink = isGraphWidget(widget);

  const csvState = exportData.isError ? "（取得に失敗）" : exportData.ready ? "" : "（取得中…）";
  const saveCsv = () =>
    downloadCsv(
      csvFileName(graphName(widget, sensors), periodLabel(snapshot.range, snapshot.bounds)),
      buildCsv(buildCsvRows(exportData.series, exportData.rows)),
    );
  const copyLink = async () => {
    let notice = "コピーしました";
    try {
      const base = `${window.location.origin}${window.location.pathname}`;
      await navigator.clipboard.writeText(buildGraphLinkUrl(base, dashboard.id, widget.id, linkMinutes(snapshot.range, snapshot.bounds)));
    } catch {
      notice = "コピーできませんでした";
    }
    setCopyNotice(notice);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setCopyNotice(null), COPY_NOTICE_MS);
  };
  // 全画面・表は、押したらダイアログを閉じて見せる
  const closeThen = (run: () => void) => () => {
    onClose();
    run();
  };

  return (
    <div className="border-b border-gray-200 px-4 py-3">
      <div className="flex flex-wrap gap-2">
        {onFullscreen && (
          <button type="button" className={BUTTON} onClick={closeThen(onFullscreen)}>
            全画面で見る
          </button>
        )}
        {table && (
          <button type="button" className={BUTTON} onClick={closeThen(table.toggle)}>
            {table.shown ? "表を閉じる" : "データを表で見る"}
          </button>
        )}
        <button type="button" className={BUTTON} disabled={!exportData.ready} onClick={saveCsv}>
          CSV を保存{csvState}
        </button>
        {canLink && (
          <button type="button" className={BUTTON} onClick={() => void copyLink()}>
            {copyNotice ?? "この期間のリンクをコピー"}
          </button>
        )}
      </div>
      {canLink && <p className="mt-1.5 text-xs text-gray-500">{linkNote(snapshot.range, snapshot.bounds)}</p>}
    </div>
  );
}
