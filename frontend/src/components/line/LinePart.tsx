/**
 * ラインの部品（数値と状態・全体図・推移・履歴）に共通の外枠。定義を読み、表示するラインを選び、
 * ラインが無いときの案内と「ラインを作る」、測定値の読み込み中・失敗の表示を出す。
 * 配色は「ラインモニター」と同じく、画面の明暗の設定に関係なく、明るい青に固定する。
 *
 * 【誰が使うか】同じフォルダの 4 つの部品。children には、読み込めたラインと測定値の結果を渡す。
 */
import { useRef, type ReactNode } from "react";

import { useLineConfig } from "../../hooks/queries";
import { useElementSize } from "../../hooks/useElementSize";
import { useLineData, type LineData } from "../../hooks/useLineData";
import { useNarrowScreen } from "../../hooks/useNarrowScreen";
import { useLineDialogStore } from "../../store/useLineDialogStore";
import { useLineSelectStore } from "../../store/useLineSelectStore";
import { useUiStore } from "../../store/useUiStore";
import { shiftAt } from "../../lib/shifts";
import type { Line, Shift, Widget } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { BUTTON, SHELL } from "./line-style";
import { LineSelect } from "./LineSelect";
import { useViewSetting } from "./useViewSetting";

interface Props {
  widget: Widget;
  /** 中身に要る高さ（px）。上の行の下にこれだけ残らないときは、中身を先に出し、上の行は下へ回す（スクロールで届く） */
  minBody: number;
  /** 推移のように、この直より前まで読むときの長さ */
  spanMs?: number | ((line: Line, shiftStart: number) => number);
  /** 上の行に足す操作 */
  controls?: (line: Line, data: LineData) => ReactNode;
  children: (line: Line, data: LineData) => ReactNode;
}

export function LinePart({ widget, ...rest }: Props) {
  const { data: config, isError, refetch } = useLineConfig();
  const [lineId, setLineId] = useViewSetting(widget, "lineId");
  const open = useLineDialogStore((s) => s.open);
  const picked = useLineSelectStore((s) => s.picked[widget.dashboardId]);
  const hasList = useLineSelectStore((s) => (s.lists[widget.dashboardId] ?? 0) > 0);
  const kiosk = useUiStore((s) => s.kiosk);

  if (!config) {
    return isError ? <ErrorNotice message="ラインの定義を取得できませんでした。" onRetry={() => void refetch()} /> : <p className="text-sm text-gray-500">読み込み中...</p>;
  }
  const { lines, shifts } = config.definition;
  // 部品でラインを決めていなければ、ライン一覧で選んだライン（選んでいなければ先頭）
  const followed = lines.find((l) => l.id === picked) ?? lines[0];
  const line = lineId ? lines.find((l) => l.id === lineId) : followed;
  const follows = hasList || picked !== undefined;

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

  const selector = (
    <LineSelect
      label="表示するライン"
      className="flex-[1_1_6rem] font-bold"
      value={follows && !lineId ? "" : (line?.id ?? "?")}
      options={[
        ...(line ? [] : [{ value: "?", label: "（削除されたライン）" }]),
        ...(follows ? [{ value: "", label: `${followed?.name}（選択中）` }] : []),
        ...lines.map((l) => ({ value: l.id, label: l.name })),
      ]}
      onChange={(id) => setLineId(id || undefined)}
    />
  );
  if (!line) {
    return (
      <div className={`${SHELL} items-center justify-center text-center`}>
        <p className="text-sm">表示していたラインは削除されました。選び直してください。</p>
        {selector}
      </div>
    );
  }
  return <LineBody line={line} shifts={shifts} selector={lines.length > 1 ? selector : null} onSettings={kiosk ? null : () => open({ lineId: line.id })} {...rest} />;
}

function LineBody({ line, shifts, selector, onSettings, spanMs = 0, minBody, controls, children }: Omit<Props, "widget"> & { line: Line; shifts: Shift[]; selector: ReactNode; onSettings: (() => void) | null }) {
  const data = useLineData(line, shifts, typeof spanMs === "function" ? spanMs(line, shiftAt(shifts, Date.now()).start) : spanMs);
  const shell = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const { height } = useElementSize(shell);
  const { height: barHeight } = useElementSize(bar);
  // スマホは中身に合わせて高さが決まるので、並べ替えない
  const phone = useNarrowScreen();
  const contentFirst = !phone && height > 0 && height - barHeight < minBody;
  return (
    <div ref={shell} className={`${SHELL} overflow-auto`}>
      <div ref={bar} className={`flex shrink-0 flex-wrap items-center gap-1.5 ${contentFirst ? "order-last" : ""}`}>
        {selector ?? (
          <p className="min-w-0 flex-[1_1_6rem] break-words text-sm font-bold" title={line.name}>
            {line.name}
          </p>
        )}
        {controls?.(line, data)}
        {onSettings && (
          <button type="button" className={BUTTON} onClick={onSettings} aria-label="ラインの設定" title="ラインの設定">
            ⚙
          </button>
        )}
      </div>
      <div className={`flex min-h-0 flex-col ${contentFirst ? "h-full shrink-0" : "flex-1"}`}>
        {data.status === "error" ? (
          <ErrorNotice message="測定値を取得できませんでした。" onRetry={data.retry} />
        ) : data.status === "loading" ? (
          <p className="p-2 text-sm text-[#4a5d85]">読み込み中...</p>
        ) : (
          children(line, data)
        )}
      </div>
    </div>
  );
}
