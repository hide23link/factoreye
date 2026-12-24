/**
 * スマホ（幅 575px 以下）の画面の土台。下のメニュー（画面・全体監視・設定・使い方）と、その上に積む奥の画面を出す。
 * どのメニューを開いているかは、PC と同じ useUiStore の view。奥の画面は nav.ts。
 * データの取得と保存は、PC と同じ hooks・lib・api を使う。
 *
 * 【誰が使うか】App.tsx の AppShell。引数（props）はない。
 */
import { useEffect } from "react";

import { useCursorTimeStore } from "../../store/useCursorTimeStore";
import { useEditorStore } from "../../store/useEditorStore";
import { useLineDialogStore } from "../../store/useLineDialogStore";
import { initTimeRangeFromUrl } from "../../store/useTimeRangeStore";
import { useUiStore, type AppView } from "../../store/useUiStore";
import { EditorToast } from "../editor/EditorToast";
import { ImpersonationBanner } from "../ImpersonationBanner";
import { SetupWizard } from "../SetupWizard";
import { HomeScreen } from "./HomeScreen";
import { go, usePhoneHistory, usePhoneNav } from "./nav";
import { PageView } from "./PageView";
import { useAsk } from "./useAsk";
import { SettingsHome } from "./SettingsPages";
import { Screen } from "./ui";
import { WatchPage } from "./WatchPages";
import "./phone.css";

const TABS: { view: AppView; label: string; icon: string }[] = [
  { view: "main", label: "画面", icon: "▤" },
  { view: "overview", label: "全体監視", icon: "◉" },
  { view: "settings", label: "設定", icon: "⚙" },
  { view: "wizard", label: "使い方", icon: "？" },
];

/** 画面（ダッシュボード）が替わるたびに、期間を読み直し、「元に戻す」の履歴を捨てる */
function useBoardLifecycle() {
  const dashboardId = useUiStore((s) => s.selectedDashboardId);
  useEffect(() => {
    if (!dashboardId) return;
    // 「元に戻す」は前の画面の操作なので捨てる。知らせるだけの通知（「○○の画面です」）は残す
    const { toast } = useEditorStore.getState();
    useEditorStore.getState().reset();
    if (toast && !toast.action) useEditorStore.setState({ toast });
    useCursorTimeStore.getState().reset();
    initTimeRangeFromUrl(dashboardId);
  }, [dashboardId]);
}

/** 使い方: PC と同じセットアップガイド（センサーの登録 → 送る → 画面を作る） */
function GuidePage() {
  return (
    <Screen title="使い方（はじめの設定）">
      <div className="phone-form -mx-2.5">
        <SetupWizard />
      </div>
    </Screen>
  );
}

/** ラインの部品の ⚙ は、PC の窓の代わりに、スマホの「ラインの登録」を開く */
function useLineDialogAsPage() {
  const target = useLineDialogStore((s) => s.target);
  useEffect(() => {
    if (!target) return;
    useLineDialogStore.getState().close();
    go({ name: "lineEdit", ...target });
  }, [target]);
}

export function PhoneApp() {
  const view = useUiStore((s) => s.view);
  const kiosk = useUiStore((s) => s.kiosk) && view === "main";
  const stack = usePhoneNav((s) => s.stack);
  const page = stack.at(-1);
  usePhoneHistory();
  useBoardLifecycle();
  useLineDialogAsPage();
  // 共有の部品（確認の小窓・通知）の押す所を大きくする印（phone.css）
  useEffect(() => {
    document.body.classList.add("phone-ui");
    return () => document.body.classList.remove("phone-ui");
  }, []);

  return (
    <div className="min-h-screen bg-gray-50 text-sm text-gray-900">
      {!kiosk && <ImpersonationBanner />}
      {page ? <PageView key={`${stack.length}:${JSON.stringify(page)}`} page={page} /> : <RootView view={view} />}
      {!page && !kiosk && <BottomTabs view={view} />}
      <EditorToast />
    </div>
  );
}

function RootView({ view }: { view: AppView }) {
  if (view === "main") return <HomeScreen />;
  if (view === "overview") return <WatchPage />;
  if (view === "settings") return <SettingsHome />;
  return <GuidePage />;
}

function BottomTabs({ view }: { view: AppView }) {
  const { ask, dialog } = useAsk();
  // setView を使わない（PC 用の履歴を積まないため）
  const open = (next: AppView) => useUiStore.setState({ view: next, kiosk: false, linkNotFound: false });
  const press = (next: AppView) => {
    if (next === view || !usePhoneNav.getState().unsaved) return open(next);
    ask({ title: "変更を破棄しますか", message: "保存していない変更があります。", yes: "破棄する", run: () => open(next) });
  };
  return (
    <>
      {dialog}
      <nav aria-label="画面の切り替え" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-gray-200 bg-white pb-[env(safe-area-inset-bottom)]">
        {TABS.map((tab) => (
          <button
            key={tab.view}
            type="button"
            onClick={() => press(tab.view)}
            aria-current={view === tab.view ? "page" : undefined}
            className={`min-h-14 flex-1 py-1 text-xs [@media(max-height:575px)]:min-h-11 ${view === tab.view ? "font-bold text-blue-700" : "text-gray-500"}`}
          >
            {/* 横向き（背が低い画面）は、絵を省いて中身を広く見せる */}
            <span aria-hidden="true" className="block text-lg leading-tight [@media(max-height:575px)]:hidden">
              {tab.icon}
            </span>
            {tab.label}
          </button>
        ))}
      </nav>
    </>
  );
}
