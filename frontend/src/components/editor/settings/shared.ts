/**
 * 部品ごとの数字の札で共通に使う型。
 *
 * 【誰が使うか】editor/settings の各ファイル。
 */
import type { useWidgetActions } from "../../../hooks/useWidgetActions";
import type { Widget, WidgetConfig } from "../../../types";

export interface SettingProps {
  widget: Widget;
  actions: ReturnType<typeof useWidgetActions>;
}

/** 設定の一部だけを保存する関数（undefined の項目は未指定に戻る） */
export const saver =
  ({ widget, actions }: SettingProps) =>
  (change: Partial<WidgetConfig>) =>
    void actions.patchConfig(widget, change);

export const BREAK_OPTIONS = [
  { value: 0, label: "なし" },
  { value: 45, label: "45分" },
  { value: 60, label: "60分" },
];
