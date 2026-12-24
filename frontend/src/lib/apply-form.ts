/**
 * 部品の「形」の切り替えを保存する（払う・矢印キー・下の棚の「形」の札で同じ）。
 *
 * 【誰が使うか】WidgetCard と、下の棚の数字の行。
 */
import type { FormChange } from "./widget-forms";
import type { Widget } from "../types";
import type { useWidgetActions } from "../hooks/useWidgetActions";

export function applyForm(actions: ReturnType<typeof useWidgetActions>, widget: Widget, change: FormChange): void {
  if ("type" in change) void actions.changeForm(widget, change.type);
  else void actions.patchConfig(widget, change.config);
}
