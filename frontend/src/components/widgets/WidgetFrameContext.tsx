/**
 * ウィジェットの枠（WidgetCard）が、中身のグラフに渡す、枠の機能への入口。
 * グラフの見出し帯の「⤢（全画面）」ボタンが枠の全画面の表示を開くのと、「⚙」の設定ダイアログが設定を保存するのに使う。
 * 枠が無い所（全画面の表示の中・リンクの画面・試験）では何も渡らず、ボタンを出さない。
 * 設定を保存する入口（onPatchConfig）は、編集できるときだけ渡す（壁掛けの画面表示のあいだは渡さない）。
 *
 * 【誰が使うか】WidgetCard（渡す）、GraphBand（受け取る）。
 */
import { createContext, useContext } from "react";

import type { WidgetConfig } from "../../types";

export interface WidgetFrame {
  /** 全画面で開く。無ければ、全画面のボタンを出さない */
  onFullscreen?: () => void;
  /** 設定の一部を保存する（変えた項目だけの差分。undefined の項目は未指定に戻す）。無ければ、⚙ を出さない */
  onPatchConfig?: (change: Partial<WidgetConfig>) => Promise<unknown> | void;
}

export const WidgetFrameContext = createContext<WidgetFrame>({});

export function useWidgetFrame(): WidgetFrame {
  return useContext(WidgetFrameContext);
}
