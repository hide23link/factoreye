/**
 * 画面の明るさを、全員の初期値としてサーバーに保存する。
 *
 * 【誰が使うか】設定の「画面の明るさ」（PC とスマホ）。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { updateDisplaySettings } from "../lib/api";
import type { ThemeMode } from "../lib/theme";
import { useThemeStore } from "../store/useThemeStore";

export function useDisplayDefault() {
  const queryClient = useQueryClient();
  const followServerDefault = useThemeStore((s) => s.followServerDefault);
  const [error, setError] = useState<string | null>(null);

  // 全員の初期値として保存する。保存できたら、この端末の選択を消して、その値に従う
  const saveDefault = useMutation({
    mutationFn: (next: ThemeMode) => updateDisplaySettings({ defaultTheme: next }),
    onSuccess: (_data, next) => {
      void queryClient.invalidateQueries({ queryKey: ["display-settings"] });
      followServerDefault(next);
      setError(null);
    },
    onError: () => setError("全員の初期値を保存できませんでした。もう一度お試しください。"),
  });

  return { saveDefault, error, setError };
}
