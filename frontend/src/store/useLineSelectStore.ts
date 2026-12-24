/**
 * ライン一覧で選んだライン（ダッシュボードごと。保存せず、画面を開き直すと先頭のラインに戻る）。
 * lists は、今出ている一覧の数。一覧があるダッシュボードだけ、部品の選択欄に「選択中」を出す。
 *
 * 【誰が使うか】components/line/ の LineListWidget（選ぶ）と LinePart（従う）。
 */
import { create } from "zustand";

interface LineSelectState {
  picked: Record<string, string>;
  lists: Record<string, number>;
  pick: (dashboardId: string, lineId: string) => void;
  /** 一覧が出たことを数える。返り値を呼ぶと、戻す */
  addList: (dashboardId: string) => () => void;
}

export const useLineSelectStore = create<LineSelectState>((set) => {
  const count = (dashboardId: string, delta: number) => set((s) => ({ lists: { ...s.lists, [dashboardId]: (s.lists[dashboardId] ?? 0) + delta } }));
  return {
    picked: {},
    lists: {},
    pick: (dashboardId, lineId) => set((s) => ({ picked: { ...s.picked, [dashboardId]: lineId } })),
    addList: (dashboardId) => {
      count(dashboardId, 1);
      return () => count(dashboardId, -1);
    },
  };
});
