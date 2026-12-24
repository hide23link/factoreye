/**
 * 新しく届いたセンサー（通知カードが見つけたもの）を、下の棚の「新着」の札にも出すための置き場。
 * 棚が出ている間は、通知カードは出さない（同じ案内を 2 つ出さないため）。
 *
 * 【誰が使うか】NewSensorNotice（書く）と DashboardTray・DropSurface（読む）。
 */
import { create } from "zustand";

import type { Sensor } from "../types";

interface NewSensorState {
  sensors: Sensor[];
  /** 「見た」ことにする（置いた・あとで） */
  markSeen: (ids: string[]) => void;
  trayShown: boolean;
}

export const useNewSensorStore = create<NewSensorState>(() => ({ sensors: [], markSeen: () => undefined, trayShown: false }));
