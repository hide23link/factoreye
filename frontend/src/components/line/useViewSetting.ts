import { useState } from "react";

import type { Widget, WidgetConfig } from "../../types";
import { useWidgetFrame } from "../widgets/WidgetFrameContext";

/** 部品の中で変えられる表示の設定。保存できる画面では部品に保存し、できない画面（リンク）ではその場だけ変える */
export function useViewSetting<K extends keyof WidgetConfig>(widget: Widget, key: K): [WidgetConfig[K], (value: WidgetConfig[K]) => void] {
  const { onPatchConfig } = useWidgetFrame();
  const [local, setLocal] = useState<{ value: WidgetConfig[K] } | null>(null);
  const value = !onPatchConfig && local ? local.value : widget.config[key];
  const change = (next: WidgetConfig[K]) => {
    if (onPatchConfig) void onPatchConfig({ [key]: next });
    else setLocal({ value: next });
  };
  return [value, change];
}
