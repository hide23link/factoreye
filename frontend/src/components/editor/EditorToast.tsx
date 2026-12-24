/**
 * 画面下の通知（「削除しました［元に戻す］」など）。操作つきの通知は 6 秒、ほかは 2.6 秒で消える。
 * 読み上げソフトにも伝わるよう、role="status" にする。
 *
 * 【誰が使うか】DashboardView。
 */
import { useEffect, useState } from "react";

import { useEditorStore } from "../../store/useEditorStore";

const EDGE_GAP = 20;

/** 画面の下に固定された棚・メニューの、いちばん上の辺から少し離した位置（下からの px） */
function gapAboveBottomBars(): number {
  const tops = [...document.querySelectorAll('[data-tray-dock], nav[aria-label="画面の切り替え"]')]
    .map((bar) => bar.getBoundingClientRect())
    // 横のメニュー（PC の左）や、画面の外にあるものは除く
    .filter((box) => box.height > 0 && box.top > window.innerHeight / 3 && box.top < window.innerHeight)
    .map((box) => box.top);
  return tops.length > 0 ? window.innerHeight - Math.min(...tops) + 8 : EDGE_GAP;
}

export function EditorToast() {
  const toast = useEditorStore((s) => s.toast);
  const clear = useEditorStore((s) => s.clearToast);

  // 通知が変わるたびに、消すまでの時間を数え直す
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(clear, toast.action ? 6000 : 2600);
    return () => clearTimeout(timer);
  }, [toast, clear]);

  // 下の棚・スマホの下のメニューがあるときは、その上に出す（ボタンに重ねない）。
  // 画面が切り替わる途中は棚がまだ無いので、描き終わったあとにもう一度測る
  const [bottom, setBottom] = useState(EDGE_GAP);
  useEffect(() => {
    if (!toast) return;
    const measure = () => setBottom(gapAboveBottomBars());
    measure();
    const timer = setTimeout(measure, 150);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <div role="status" aria-live="polite" style={{ bottom }} className="pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4">
      {toast && (
        <div className="pointer-events-auto flex max-w-full items-center gap-3 rounded-lg bg-gray-900 px-3.5 py-2 text-sm text-white shadow-lg">
          <span>{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                toast.action?.run();
                clear();
              }}
              className="min-h-9 shrink-0 whitespace-nowrap rounded border border-white/70 px-3 text-xs hover:bg-white/10"
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
