/**
 * ラインの部品（数値と状態・全体図・推移・履歴）に共通の外枠。定義を読み、表示するラインを選び、
 * ラインが無いときの案内と「ラインを作る」、測定値の読み込み中・失敗の表示を出す。
 * 配色は「ラインモニター」と同じく、画面の明暗の設定に関係なく、明るい青に固定する。
 *
 * 【誰が使うか】同じフォルダの 4 つの部品。children には、読み込めたラインと測定値の結果を渡す。
 */
import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { useLineConfig, useSensors } from "../../hooks/queries";
import { useLineData, type LineData } from "../../hooks/useLineData";
import { lineFromMonitor } from "../../lib/line-definition";
import { useLineDialogStore } from "../../store/useLineDialogStore";
import { useUiStore } from "../../store/useUiStore";
import type { DashboardDetail, Line, Widget } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { BUTTON, SELECT, SHELL } from "./line-style";
import { useViewSetting } from "./useViewSetting";

interface Props {
  widget: Widget;
  /** 推移のように、本日より前まで読むときの長さ */
  spanMs?: number | ((line: Line) => number);
  /** 上の行に足す操作 */
  controls?: (line: Line, data: LineData) => ReactNode;
  children: (line: Line, data: LineData) => ReactNode;
}

export function LinePart({ widget, ...rest }: Props) {
  const { data: config, isError, refetch } = useLineConfig();
  const [lineId, setLineId] = useViewSetting(widget, "lineId");
  const open = useLineDialogStore((s) => s.open);
  const kiosk = useUiStore((s) => s.kiosk);
  const queryClient = useQueryClient();
  const { data: sensors } = useSensors();

  if (!config) {
    return isError ? <ErrorNotice message="ラインの定義を取得できませんでした。" onRetry={() => void refetch()} /> : <p className="text-sm text-gray-500">読み込み中...</p>;
  }
  const { lines } = config.definition;
  const line = lineId ? lines.find((l) => l.id === lineId) : lines[0];

  if (lines.length === 0) {
    const create = () => {
      const old = queryClient.getQueryData<DashboardDetail>(["dashboard", widget.dashboardId])?.widgets.find((w) => w.type === "LineMonitor" && (w.config.sensorIds?.length ?? 0) > 0);
      const seed = old ? lineFromMonitor(old, (id) => sensors?.find((s) => s.id === id)?.name) : null;
      open({ create: true, seed });
    };
    return (
      <div className={`${SHELL} items-center justify-center text-center`}>
        <p className="text-sm">ラインがまだありません。工程と号機を登録すると表示できます。</p>
        {!kiosk && (
          <button type="button" className={`${BUTTON} !px-4 !py-2 !text-sm`} onClick={create}>
            ラインを作る
          </button>
        )}
      </div>
    );
  }

  const selector = (
    <select aria-label="表示するライン" className={`${SELECT} flex-[1_1_8rem]`} value={line?.id ?? ""} onChange={(e) => setLineId(e.target.value)}>
      {!line && <option value="">（削除されたライン）</option>}
      {lines.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
        </option>
      ))}
    </select>
  );
  if (!line) {
    return (
      <div className={`${SHELL} items-center justify-center text-center`}>
        <p className="text-sm">表示していたラインは削除されました。選び直してください。</p>
        {selector}
      </div>
    );
  }
  return <LineBody line={line} selector={lines.length > 1 ? selector : null} onSettings={kiosk ? null : () => open({ lineId: line.id })} {...rest} />;
}

function LineBody({ line, selector, onSettings, spanMs = 0, controls, children }: Omit<Props, "widget"> & { line: Line; selector: ReactNode; onSettings: (() => void) | null }) {
  const data = useLineData(line, typeof spanMs === "function" ? spanMs(line) : spanMs);
  return (
    <div className={SHELL}>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        {selector ?? (
          <p className="min-w-0 flex-[1_1_8rem] break-words text-sm font-bold" title={line.name}>
            {line.name}
          </p>
        )}
        {controls?.(line, data)}
        {onSettings && (
          <button type="button" className={BUTTON} onClick={onSettings} aria-label="ラインの設定" title="ラインの設定">
            ⚙ 設定
          </button>
        )}
      </div>
      {data.status === "error" ? (
        <ErrorNotice message="測定値を取得できませんでした。" onRetry={data.retry} />
      ) : data.status === "loading" ? (
        <p className="p-2 text-sm text-[#4a5d85]">読み込み中...</p>
      ) : (
        children(line, data)
      )}
    </div>
  );
}
