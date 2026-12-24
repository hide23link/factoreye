/**
 * 画面全体の更新間隔の選択ボタン、手動更新ボタン（⟳）、最終更新時刻を出す部品。
 *
 * - 選択（⏱ を押すと開く）: 各グラフの設定（既定。ボタンは「自動」）/ Off（「手動」。橙）/ 10 秒 / 30 秒 / 1 分 / 5 分（10 秒は OSS だけ）
 * - ⟳: ウィジェットの測定値の取得だけを取り直し、画面の現在時刻を進める。Off のときに使う
 * - 更新の対象はウィジェット（グラフ・数値・ゲージなど）だけ。センサー一覧・警報・全体監視は今までの間隔
 * - 最終更新: グラフ用の取得で、最後にデータが届いた時刻（例: 更新 07:51:41）。幅が狭いときは ⟳ の title に出す
 *
 * 【誰が使うか】TimeRangeControls が、時間の操作の並びに置く（狭い画面では「操作」の中）。
 * 【引数（props）】なし。選択は useRefreshStore に直接読み書きする。
 */
import { notifyManager, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { availableRefreshChoices, formatUpdatedAt, isWidgetQueryKey, latestUpdatedAt, type RefreshChoice } from "../lib/refresh-interval";
import { TOOLBAR_BUTTON } from "../lib/toolbar-style";
import { useRefreshStore } from "../store/useRefreshStore";
import { PopoverButton } from "./PopoverButton";

const IS_MULTI_TENANT = import.meta.env.VITE_AUTH_MODE === "multi_tenant";

// ボタンに出す、今の選択の短い文字（"graph" = 各グラフの設定どおりに自動で更新）
const SHORT_LABELS: Record<RefreshChoice, string> = { graph: "自動", off: "手動", "10": "10秒", "30": "30秒", "60": "1分", "300": "5分" };

export function RefreshControls() {
  const queryClient = useQueryClient();
  const choice = useRefreshStore((s) => s.choice);
  const setChoice = useRefreshStore((s) => s.setChoice);
  const markManualRefresh = useRefreshStore((s) => s.markManualRefresh);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  // 取得のキャッシュが変わるたびに、最終更新時刻を求め直す
  useEffect(() => {
    const cache = queryClient.getQueryCache();
    // 実際に取得が成功した時刻（dataUpdatedAt）の最新。表示と実データを食い違わせない
    const refresh = () => setUpdatedAt(latestUpdatedAt(cache.findAll({ predicate: (q) => isWidgetQueryKey(q.queryKey) }).map((q) => q.state)));
    refresh();
    // 別の部品の描画中にキャッシュが増えることがあるので、後でまとめて反映する（描画中の setState を避ける）
    return cache.subscribe(notifyManager.batchCalls(refresh));
  }, [queryClient]);

  const choices = availableRefreshChoices(IS_MULTI_TENANT);
  const current = choices.find((c) => c.value === choice)?.label ?? "";
  const updated = updatedAt !== null ? `更新 ${formatUpdatedAt(updatedAt)}` : "";

  return (
    <span className="inline-flex items-center gap-1" data-testid="refresh-controls">
      <PopoverButton
        label={`更新間隔: ${current}`}
        face={
          <>
            <span aria-hidden="true">⏱</span>
            <span className={`text-xs ${choice === "off" ? "font-bold text-orange-600" : ""}`}>{SHORT_LABELS[choice]}</span>
          </>
        }
      >
        {(close) => (
          <div role="group" aria-label="更新間隔の選択" className="flex min-w-48 flex-col">
            <p className="px-2 pb-1 text-xs text-gray-500">ウィジェット（グラフなど）の更新間隔</p>
            {choices.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-pressed={c.value === choice}
                title="更新の対象は、ウィジェット（グラフ・数値・ゲージなど）の測定値です。センサー一覧・警報・全体監視は、今までの間隔のままです"
                onClick={() => {
                  setChoice(c.value);
                  close();
                }}
                className={`min-h-10 rounded px-2 text-left sm:min-h-8 ${c.value === choice ? "bg-blue-50 font-bold text-blue-700" : "hover:bg-gray-100"}`}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}
      </PopoverButton>
      <button
        type="button"
        aria-label="ウィジェットを今すぐ更新"
        title={`ウィジェット（グラフなど）を今すぐ取り直す${updated && `（${updated}）`}`}
        onClick={() => {
          // 現在時刻を進め（直近のグラフは新しい範囲を取る）、ウィジェットの測定値の取得だけを取り直す
          markManualRefresh();
          void queryClient.invalidateQueries({ predicate: (q) => isWidgetQueryKey(q.queryKey) });
        }}
        className={TOOLBAR_BUTTON}
      >
        ⟳
      </button>
      {/* 最終更新の時刻は、幅に余裕があるときだけ出す（無いときは ⟳ の title で分かる） */}
      <span className="hidden whitespace-nowrap text-xs text-gray-500 min-[1800px]:inline" data-testid="refresh-status">
        {updated}
      </span>
    </span>
  );
}
