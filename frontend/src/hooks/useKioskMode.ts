/**
 * 壁掛け（画面表示モード）の間の働き: ダッシュボードの自動切り替え、画面を消さない、全画面を抜けたらモードも終える。
 *
 * 【誰が使うか】DashboardView（パソコン）と phone/HomeScreen（スマホ）。
 * 【引数】dashboardId = 今表示中のダッシュボード。
 */
import { useEffect } from "react";

import { useKioskStore } from "../store/useKioskStore";
import { useUiStore } from "../store/useUiStore";
import { useDashboards } from "./queries";

/** 壁掛けに入る。全画面は操作の中でしか要求できず、対応していない端末（iPhone など）は全画面なしで表示だけ替える */
export function enterKiosk() {
  useUiStore.getState().setKiosk(true);
  void document.documentElement.requestFullscreen?.().catch(() => undefined);
}

export function useKioskMode(dashboardId: string) {
  const kiosk = useUiStore((s) => s.kiosk);
  const setKiosk = useUiStore((s) => s.setKiosk);
  const switchDashboard = useUiStore((s) => s.switchDashboard);
  const { cycleSeconds, cycleExcluded } = useKioskStore();
  const { data: allDashboards } = useDashboards();

  // 自動切替: 間隔ごとに、対象のダッシュボードを順に表示する（切り替えると画面が作り直されるので、表示のたびに数え直す）
  useEffect(() => {
    if (!kiosk || cycleSeconds === 0 || !allDashboards) return;
    const targets = allDashboards.filter((d) => d.id === dashboardId || !cycleExcluded.includes(d.id));
    if (targets.length < 2) return;
    const timer = setTimeout(() => {
      const at = targets.findIndex((d) => d.id === dashboardId);
      switchDashboard(targets[(at + 1) % targets.length].id);
    }, cycleSeconds * 1000);
    return () => clearTimeout(timer);
  }, [kiosk, cycleSeconds, cycleExcluded, allDashboards, dashboardId, switchDashboard]);

  // 画面表示モード: 全画面にして、画面が消えないようにする。全画面を Esc などで抜けたら、モードも終える
  useEffect(() => {
    if (!kiosk) return;
    let wakeLock: { release: () => Promise<void> } | null = null;
    const requestWakeLock = () => {
      // 対応していない端末（古いブラウザ）では何もしない。画面を隠したあと戻ったときは取り直す
      void (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<typeof wakeLock> } }).wakeLock
        ?.request("screen")
        .then((lock) => (wakeLock = lock))
        .catch(() => undefined);
    };
    requestWakeLock();
    const onVisible = () => document.visibilityState === "visible" && requestWakeLock();
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) setKiosk(false);
    };
    const onKeyDown = (e: KeyboardEvent) => e.key === "Escape" && setKiosk(false);
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("keydown", onKeyDown);
      void wakeLock?.release().catch(() => undefined);
      // 自動切替などで画面が作り直されただけ（モードは続く）なら、全画面は保つ
      if (!useUiStore.getState().kiosk && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [kiosk, setKiosk]);
}
