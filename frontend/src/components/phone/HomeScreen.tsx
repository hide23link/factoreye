/**
 * スマホの「画面」（ダッシュボード）。上で画面を替え、部品を 2 列に並べる。部品を押すと、その部品の画面へ。
 * 並び順は、スマホで並べ替えた順。並べ替えていなければ、PC で置いた位置の読み順（上の段から、同じ段なら左から）。左右に払うと、隣の画面へ移る。
 * 壁掛けのときは、帯とメニューを隠し、下に「前・終える・次」を出す。
 *
 * 【誰が使うか】PhoneApp（下のメニューの「画面」）。
 */
import { useRef, type TouchEvent } from "react";

import { useDashboard, useDashboards, useLineConfig, useSensors } from "../../hooks/queries";
import { useDashboardStep } from "../../hooks/useDashboardStep";
import { useKioskMode } from "../../hooks/useKioskMode";
import { widgetsInPhoneOrder } from "../../lib/narrow-layout";
import { nowRange } from "../../lib/timeRange";
import { useEditorStore } from "../../store/useEditorStore";
import { useTimeRangeStore } from "../../store/useTimeRangeStore";
import { useUiStore } from "../../store/useUiStore";
import type { DashboardDetail } from "../../types";
import { DashboardHome, LinkNotFoundNotice } from "../DashboardHome";
import { ErrorNotice } from "../ErrorNotice";
import { HealthBadge } from "../HealthBadge";
import { NewSensorNotice } from "../NewSensorNotice";
import { AlarmBanner } from "./AlarmBanner";
import { go } from "./nav";
import { periodText } from "./period-text";
import { Button, Hint, Loading, Say, Screen } from "./ui";
import { WidgetTile } from "./WidgetTile";
import { widgetName } from "./widget-info";

const SWIPE_DISTANCE = 80;

export function HomeScreen() {
  const dashboardId = useUiStore((s) => s.selectedDashboardId);
  if (!dashboardId) {
    return (
      <Screen title="画面">
        <DashboardHome />
        <NewSensorNotice />
      </Screen>
    );
  }
  return <Board dashboardId={dashboardId} />;
}

function Board({ dashboardId }: { dashboardId: string }) {
  const { data: dashboard, isError, refetch } = useDashboard(dashboardId);
  const kiosk = useUiStore((s) => s.kiosk);
  const step = useDashboardStep(dashboardId);
  const { data: dashboards } = useDashboards();
  useKioskMode(dashboardId);
  const turn = (direction: 1 | -1) => {
    const list = dashboards ?? [];
    if (list.length < 2) return;
    step(direction);
    const at = list.findIndex((d) => d.id === dashboardId);
    if (!kiosk) useEditorStore.getState().showToast(`「${list[(at + direction + list.length) % list.length].name}」の画面です`);
  };
  const swipe = useTouchSwipe(turn);

  if (!dashboard) {
    return (
      <Screen title="画面">
        {isError ? (
          <ErrorNotice message="ダッシュボードを取得できませんでした。" onRetry={() => void refetch()}>
            <Button onClick={() => useUiStore.getState().selectDashboard(null)}>先頭の画面を開く</Button>
          </ErrorNotice>
        ) : (
          <Loading />
        )}
      </Screen>
    );
  }
  const header = (
    <>
      <button type="button" onClick={() => go({ name: "boards" })} className="min-h-[46px] min-w-0 flex-1 text-left text-base font-bold [overflow-wrap:anywhere]">
        <h1 className="inline">{dashboard.name}</h1>
        <span className="block text-xs font-normal text-gray-500">▾ 画面を替える</span>
      </button>
      <HealthBadge />
      <Button onClick={() => go({ name: "boardMenu" })}>画面の操作</Button>
    </>
  );
  return (
    // 部品のボタンの上からでも払えるように、指の操作を外枠で受ける
    <div {...swipe} style={{ touchAction: "pan-y" }} className="min-h-screen">
      {kiosk ? (
        <main className="p-2.5 pb-20">
          <h1 className="sr-only">{dashboard.name}</h1>
          <Tiles dashboard={dashboard} covered={false} />
        </main>
      ) : (
        <Screen title={dashboard.name} header={header} bottom={160}>
          <LinkNotFoundNotice />
          <NewSensorNotice />
          <AlarmBanner />
          <TimeButtons />
          {dashboard.widgets.length > 0 && <Hint>見たい四角を押すと、大きく見たり直したりできます</Hint>}
          <Tiles dashboard={dashboard} covered />
          {dashboard.widgets.length === 0 && <Say>この画面はまだ空です。下の「＋ 見たいものを足す」を押してください。</Say>}
        </Screen>
      )}
      {kiosk ? <WallBar name={dashboard.name} onTurn={turn} /> : <ActionBar />}
    </div>
  );
}

/** 指を左右に払ったら隣の画面へ。部品のボタンの上からでも払えるように、指の始まりと終わりだけを見る */
function useTouchSwipe(turn: (direction: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (event: TouchEvent) => {
      start.current = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
    },
    onTouchEnd: (event: TouchEvent) => {
      if (!start.current) return;
      const dx = event.changedTouches[0].clientX - start.current.x;
      const dy = event.changedTouches[0].clientY - start.current.y;
      start.current = null;
      if (Math.abs(dx) > SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 2) turn(dx < 0 ? 1 : -1);
    },
  };
}

function TimeButtons() {
  const range = useTimeRangeStore((s) => s.range);
  const setRange = useTimeRangeStore((s) => s.setRange);
  return (
    <div className="mb-2 flex flex-col gap-2">
      <Button onClick={() => go({ name: "time" })} className="w-full">
        <span aria-hidden="true">🕒 </span>
        {periodText(range)}
        {"\u3000"}▾ 期間を替える
      </Button>
      {range.mode !== "relative" && (
        <Button tone="primary" onClick={() => setRange(nowRange(range, Date.now()))} className="w-full">
          今の表示に戻る
        </Button>
      )}
    </div>
  );
}

function Tiles({ dashboard, covered }: { dashboard: DashboardDetail; covered: boolean }) {
  const { data: sensors } = useSensors();
  const { data: lines } = useLineConfig();
  // 足した・動かした直後の部品に印を付ける（部品の操作が selectedWidgetId に入れる）
  const newest = useEditorStore((s) => s.selectedWidgetId);
  return (
    <div className="grid grid-cols-2 gap-2">
      {widgetsInPhoneOrder(dashboard.widgets, dashboard.layoutConfig).map((widget) => (
        <WidgetTile
          key={widget.id}
          widget={widget}
          dashboard={dashboard}
          name={widgetName(widget, sensors, lines?.definition.lines)}
          highlight={widget.id === newest}
          onOpen={covered ? () => go({ name: "part", id: widget.id }) : undefined}
        />
      ))}
    </div>
  );
}

/** 下のメニューの上の 2 つのボタン。通知（元に戻す）は、この上に出る（data-tray-dock） */
function ActionBar() {
  return (
    <div data-tray-dock className="fixed inset-x-0 bottom-14 z-30 flex gap-2 border-t border-gray-200 bg-white px-2.5 py-2 [@media(max-height:575px)]:bottom-11 [@media(max-height:575px)]:py-1">
      <Button tone="primary" onClick={() => go({ name: "add" })} className="flex-[2]">
        ＋ 見たいものを足す
      </Button>
      <Button onClick={() => go({ name: "sort" })} className="flex-1">
        ⇅ 並び替え
      </Button>
    </div>
  );
}

function WallBar({ name, onTurn }: { name: string; onTurn: (direction: 1 | -1) => void }) {
  return (
    <div data-tray-dock role="toolbar" aria-label="壁掛けの操作" className="fixed inset-x-2.5 bottom-2.5 z-40 flex gap-2">
      <Button onClick={() => onTurn(-1)}>‹ 前</Button>
      <Button onClick={() => useUiStore.getState().setKiosk(false)} className="flex-1">
        壁掛けを終える（{name}）
      </Button>
      <Button onClick={() => onTurn(1)}>次 ›</Button>
    </div>
  );
}
