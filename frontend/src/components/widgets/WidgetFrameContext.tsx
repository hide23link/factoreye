/**
 * ウィジェットの枠（WidgetCard）が、中身のグラフに渡す、枠の機能への入口。
 * グラフの「⚙」の設定ダイアログが、設定を保存するのと、操作（全画面・表・CSV・リンク）を出すのに使う。
 * 枠が無い所（センサーの詳細・リンクの画面・試験）では何も渡らず、⚙ を出さない。
 * 設定を保存する入口（onPatchConfig）は、編集できるときだけ渡す（壁掛けの画面表示のあいだは渡さない。そのときの ⚙ は操作だけ）。
 *
 * 【誰が使うか】WidgetCard（渡す）、SensorGraphWidget・MultiSensorComparisonWidget・GraphBand（受け取る）。
 */
import { createContext, useContext, type ReactNode } from "react";

import type { WidgetConfig } from "../../types";

export interface WidgetFrame {
  /** 設定の一部を保存する（変えた項目だけの差分。undefined の項目は未指定に戻す）。無ければ、設定の項目を出さない */
  onPatchConfig?: (change: Partial<WidgetConfig>) => Promise<unknown> | void;
  /** 設定ダイアログの上部に出す操作。close = ダイアログを閉じる */
  renderActions?: (close: () => void) => ReactNode;
  /** 全画面を閉じた直後だけ true を 1 回返す。見出し帯が出たとき、⚙ にフォーカスを戻すために使う */
  takeSettingsFocus?: () => boolean;
  /** true なら、グラフの見出し帯に操作（◀ ▶・期間・⚙）を出さず、名前と期間だけにする（スマホの画面） */
  plain?: boolean;
}

export const WidgetFrameContext = createContext<WidgetFrame>({});

export function useWidgetFrame(): WidgetFrame {
  return useContext(WidgetFrameContext);
}
