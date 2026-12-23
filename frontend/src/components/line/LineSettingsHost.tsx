/**
 * 「ラインの設定」の窓を出す場所。開いていないときは何も読み込まない。
 *
 * 【誰が使うか】App.tsx（ダッシュボードの画面と、リンクの画面）。開くのは store/useLineDialogStore.ts。
 */
import { Suspense } from "react";

import { lazyNamed } from "../../lib/lazyWithRetry";
import { useLineDialogStore } from "../../store/useLineDialogStore";
import { ChunkErrorBoundary } from "../ChunkErrorBoundary";

const LineSettingsDialog = lazyNamed(() => import("./LineSettingsDialog"), "LineSettingsDialog");

export function LineSettingsHost() {
  const target = useLineDialogStore((s) => s.target);
  if (!target) return null;
  return (
    <ChunkErrorBoundary>
      <Suspense fallback={null}>
        <LineSettingsDialog target={target} />
      </Suspense>
    </ChunkErrorBoundary>
  );
}
