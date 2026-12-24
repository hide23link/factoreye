/**
 * 「画面の明るさ」設定パネル（設定画面）。暗い（初期値）・端末に合わせる・明るい、を左右の切り替えで選ぶ。
 * 選ぶとすぐ切り替わる。保存先は 2 つから選べる:
 * - この端末だけ（既定）: この端末のブラウザにだけ保存する。ほかの人の画面は変わらない
 * - 全員の初期値にする: サーバーに保存する（PUT /api/settings/display）。この端末で選んでいない端末は、この値で始まる。
 *   選んだこの端末も、自分の選択を消して、この値に従う
 * 画面表示モード（壁掛けモニター）は、この設定とは別に「常に暗い」とする（キオスクの画面側の決まり）。
 *
 * 【誰が使うか】SettingsPage.tsx が、「画面の明るさ」で出す。引数（props）はない。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { updateDisplaySettings } from "../../lib/api";
import type { ThemeMode } from "../../lib/theme";
import { useThemeStore } from "../../store/useThemeStore";
import { useUiStore } from "../../store/useUiStore";
import { SlideSwitch } from "../grab/SlideSwitch";

/** 保存先の選択肢。device=この端末だけ、everyone=全員の初期値 */
type SaveScope = "device" | "everyone";

const MODES: { value: ThemeMode; label: string }[] = [
  { value: "dark", label: "暗い" },
  { value: "system", label: "端末に合わせる" },
  { value: "light", label: "明るい" },
];

const SCOPES: { value: SaveScope; label: string }[] = [
  { value: "device", label: "この端末だけ" },
  { value: "everyone", label: "全員の初期値にする" },
];

/** 「今の表示」の文字。例: 暗い、端末に合わせる（今は明るい） */
function describeMode(mode: ThemeMode, applied: "dark" | "light"): string {
  if (mode === "dark") return "暗い";
  if (mode === "light") return "明るい";
  return `端末に合わせる（今は${applied === "light" ? "明るい" : "暗い"}）`;
}

/** 設定パネル。 */
export function DisplaySettingsPanel() {
  const queryClient = useQueryClient();
  const mode = useThemeStore((s) => s.mode);
  const applied = useThemeStore((s) => s.applied);
  const saved = useThemeStore((s) => s.saved);
  const setMode = useThemeStore((s) => s.setMode);
  const followServerDefault = useThemeStore((s) => s.followServerDefault);
  const setView = useUiStore((s) => s.setView);
  const [scope, setScope] = useState<SaveScope>("device");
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

  /** 明るさを選んだとき。保存先に合わせて、この端末か全員の初期値に保存する */
  const choose = (next: ThemeMode) => {
    if (scope === "everyone") saveDefault.mutate(next);
    else {
      setError(null);
      setMode(next);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="mb-1 text-lg font-bold text-gray-900">画面の明るさ</h2>
        <p className="text-sm text-gray-500">
          選ぶとすぐ切り替わります。色の意味（しきい値・注意・警報）は、どちらでも同じです。
        </p>
      </div>
      <section className="flex flex-col items-start gap-2 rounded-xl border border-gray-200 bg-white p-3">
        <h3 className="text-sm font-bold text-gray-900">明るさ</h3>
        <SlideSwitch label="画面の明るさ" value={mode} options={MODES} onChange={choose} />
        <p className="text-xs text-gray-500">暗いは監視室・夜間・壁掛け向け（初期値）。明るいは日中の事務所向けです。</p>
      </section>

      <section className="flex flex-col items-start gap-2 rounded-xl border border-gray-200 bg-white p-3">
        <h3 className="text-sm font-bold text-gray-900">どこまで変えるか</h3>
        <SlideSwitch label="どこに保存するか" value={scope} options={SCOPES} onChange={setScope} />
        <p className="text-xs text-gray-500">
          「この端末だけ」は、ほかの人の画面を変えません。「全員の初期値にする」は、この端末で明るさを選んでいない人の画面が、この値で始まります。
        </p>
        <p className="text-xs text-gray-500">画面表示モード（壁掛けモニター）は、この設定とは別に「常に暗い」で表示します。</p>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3 rounded border border-gray-200 bg-white p-3">
        <span className="flex-1 text-xs text-gray-500">
          今の表示: <b className="font-num text-gray-900">{describeMode(mode, applied)}</b>
          {!saved && <span className="ml-1">（全員の初期値）</span>}
        </span>
        <button type="button" onClick={() => setView("main")} className="h-8 rounded bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-700">
          計器盤へ
        </button>
      </div>
    </div>
  );
}
