/**
 * 設定画面で、今どの項目を開いているか。左のメニューと設定画面が、同じ値を使う。
 *
 * 【誰が使うか】components/SettingsMenu.tsx、SettingsPage.tsx、App.tsx。
 */
import { create } from "zustand";

import type { SettingsTab } from "../lib/settings-menu";
import { useUiStore } from "./useUiStore";

export const useSettingsTabStore = create<{ tab: SettingsTab }>(() => ({ tab: "sensors" }));

/** 設定画面の、その項目を開く */
export function openSettings(tab: SettingsTab = "sensors"): void {
  useSettingsTabStore.setState({ tab });
  useUiStore.getState().setView("settings");
}
