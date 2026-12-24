/**
 * バックエンドの接続状態（/health の結果）を持つストア。
 * 画面の上部の表示（HealthBadge）が、この値を読む。
 *
 * 【誰が使うか】App.tsx の HealthBadge（画面の上部の接続表示）。
 */
import { create } from "zustand";

import { fetchHealth, type HealthResponse } from "../lib/api";

/** 接続状態（最後の応答、エラー、確認中かどうか）と、確かめ直す関数。 */
interface HealthState {
  health: HealthResponse | null;
  error: string | null;
  loading: boolean;
  check: () => Promise<void>;
}

export const useHealthStore = create<HealthState>((set) => ({
  health: null,
  error: null,
  loading: false,
  // バックエンドの /health を呼んで、結果かエラーを記録する
  check: async () => {
    // 前の結果は、新しい結果が出るまで残す（切れている間に「つながっている」と見せない）
    set({ loading: true });
    try {
      const health = await fetchHealth();
      set({ health, error: null, loading: false });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : "unknown error", loading: false });
    }
  },
}));
