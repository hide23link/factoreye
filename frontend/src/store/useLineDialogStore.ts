/**
 * 「ラインの設定」の窓を開いているかどうか。窓そのものは App.tsx の LineSettingsHost が 1 つだけ出すので、
 * どの画面からでも開ける。
 *
 * 【誰が使うか】LinesSettingsPanel（開く）、LineSettingsHost、LineSettingsDialog。
 */
import { create } from "zustand";

export interface LineDialogTarget {
  /** 開いたときに選んでおくライン */
  lineId?: string;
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
