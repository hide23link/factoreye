/**
 * 「ラインの設定」の窓を開いているかどうか。部品（どのダッシュボードの画面でも）から開き、
 * 窓そのものは App.tsx の LineSettingsHost が 1 つだけ出す（部品の中に出すと、編集の移動やカードの選択と重なるため）。
 *
 * 【誰が使うか】components/line/ の部品、WidgetSettings、LineSettingsHost。
 */
import { create } from "zustand";

import type { Line } from "../types";

export interface LineDialogTarget {
  /** 開いたときに選んでおくライン */
  lineId?: string;
  /** ラインが 1 本もないときに、入力の初期値にするライン（今の「ラインモニター」の設定から作ったもの） */
  seed?: Line | null;
  /** 開いたらすぐ、新しいラインを 1 本足す */
  create?: boolean;
}

interface LineDialogState {
  target: LineDialogTarget | null;
  open: (target?: LineDialogTarget) => void;
  close: () => void;
}

export const useLineDialogStore = create<LineDialogState>((set) => ({
  target: null,
  open: (target = {}) => set({ target }),
  close: () => set({ target: null }),
}));
