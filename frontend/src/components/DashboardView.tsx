/**
 * ダッシュボードの表示画面。
 * ウィジェットを 12 列の格子（react-grid-layout）に置く。
 *
 * 見出しのつまみで「見る・直す・壁掛け」を切り替える。格子は見ると直すで同じ幅・同じ列数にし、位置と大きさが変わらないようにする。
 * 操作は下の棚（DashboardTray）から: 部品・センサーの札を引き上げて置く、部品を選ぶと付ける札と数字の札が出る。
 * 部品は上の帯で移動（下の「片付け」へ運ぶと削除）、右下の角・左右と下の端で大きさを変える。
 * センサーが多いときは、棚の「一覧」で動かせる窓（EditorShelf）を開く。
 * 変更はすぐ保存する。Ctrl/⌘+Z で元に戻す。Delete で選択中の部品を削除（Backspace は誤操作しやすいので使わない）。
 *
 * 【誰が使うか】App.tsx が、ダッシュボードを選んだときに出す。
 * 【引数（props）】dashboardId = 表示するダッシュボードの ID（App.tsx が渡す）。
 */
import { Suspense, useEffect, useRef, useState } from "react";
import { Responsive, WidthProvider } from "react-grid-layout/legacy";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";

import { useDashboard, useDashboards } from "../hooks/queries";
import { useDashboardStep } from "../hooks/useDashboardStep";
import { useDashboardTools } from "../hooks/useDashboardTools";
import { useSwipe } from "../lib/grab/use-swipe";
import { useWidgetActions } from "../hooks/useWidgetActions";
import { hideBin, isOverBin, showBin, useGrabStore } from "../lib/grab/store";
import type { Point } from "../lib/grab/pointer";
import { GRID_MARGIN, GRID_ROW_HEIGHT } from "../lib/grid-placement";
import { NARROW_VIEWPORT } from "../hooks/useMovableWindow";
import { clampWindowSize, isWindowPositionInside, MIN_WINDOW_HEIGHT, WINDOW_WIDTH } from "../lib/window-position";
import { lazyNamed } from "../lib/lazyWithRetry";
import { widgetKind } from "../lib/widget-catalog";
import { useCursorTimeStore } from "../store/useCursorTimeStore";
import { useEditorStore } from "../store/useEditorStore";
import { useKioskStore } from "../store/useKioskStore";
import { initTimeRangeFromUrl, resetTimeRange } from "../store/useTimeRangeStore";
import { useUiStore } from "../store/useUiStore";
import type { DashboardDetail, Widget } from "../types";
import { groupNarrowWidgets, narrowStyleHeight, widgetsInReadingOrder } from "../lib/narrow-layout";
import { ConfirmDialog } from "./ConfirmDialog";
import { DashboardNameInput, DashboardRow } from "./editor/DashboardNameFields";
import { DropSurface } from "./editor/DropSurface";
import { EditorShelf } from "./editor/EditorShelf";
import { EditorToast } from "./editor/EditorToast";
import { DashboardTray } from "./editor/tray/DashboardTray";
import { ErrorNotice } from "./ErrorNotice";
import { SlideSwitch } from "./grab/SlideSwitch";
import { KioskBar } from "./KioskBar";
import { TimeRangeControls } from "./TimeRangeControls";
import { WidgetCard } from "./WidgetCard";

// 「リンクを作る」の窓は、開いたときに読み込む（見本のグラフに recharts を使うため）
const GraphLinkDialog = lazyNamed(() => import("./link/GraphLinkDialog"), "GraphLinkDialog");

// 幅に応じて列数を変える（画面が狭いほど列が少なくなる）。lg は 12 列
const ResponsiveGridLayout = WidthProvider(Responsive);

// react-grid-layout は0始まりのx/y、backendは1始まりのgridColumn/gridRow
const GRID_COLS = { lg: 12, md: 12, sm: 6, xs: 4, xxs: 2 };
const VIEW_BREAKPOINTS = { lg: 1024, md: 768, sm: 576, xs: 400, xxs: 0 };
// 編集中は、棚と設定パネルで格子が狭くなる。列数が変わると置いた位置が崩れるため、常に 12 列で編集する
const EDIT_COLS = { lg: 12 };
const EDIT_BREAKPOINTS = { lg: 0 };
// 操作バーが自動で隠れるまでの時間（ミリ秒）
const BAR_HIDE_MS = 6000;
// 部品をこの距離（px）以上動かして下の「片付け」で離したら削除する（押しただけでは消さない）
const BIN_MIN_TRAVEL = 8;

type ScreenMode = "view" | "edit" | "kiosk";
const MODE_OPTIONS: { value: ScreenMode; label: string }[] = [
  { value: "view", label: "見る" },
  { value: "edit", label: "直す" },
  { value: "kiosk", label: "壁掛け" },
];

function changeMode(mode: ScreenMode) {
  const editor = useEditorStore.getState();
  if (mode === "edit") return editor.startEditing();
  editor.stopEditing();
  if (mode !== "kiosk") return;
  // 全画面は、操作の中でしか要求できない。対応していない端末（iPhone など）は、全画面なしで表示だけ切り替える
  useUiStore.getState().setKiosk(true);
  void document.documentElement.requestFullscreen?.().catch(() => undefined);
}

/** react-grid-layout の操作のイベント（マウス・指）から、画面上の位置を読む */
function eventPoint(event: Event): Point {
  const source = "changedTouches" in event ? (event as TouchEvent).changedTouches[0] : (event as MouseEvent);
  return { x: source.clientX, y: source.clientY };
}

/**
 * ウィジェットを、格子のレイアウト項目に変換する（列・行は 0 始まりに直す）。最小サイズは種類ごと（無指定は 1 列・2 行）。
 */
function toLayoutItem(widget: Widget) {
  return {
    i: widget.id,
    x: widget.gridColumn - 1,
    y: widget.gridRow - 1,
    w: widget.gridWidth,
    h: widget.gridHeight,
    minW: widgetKind(widget.type)?.minWidth ?? 1,
    minH: widgetKind(widget.type)?.minHeight ?? 2,
  };
}

/** 入力欄の中では、Delete や Ctrl+Z をウィジェットの操作にしない */
function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.matches("input, textarea, select") || target.isContentEditable);
}

/** ダッシュボードの表示本体。dashboardId のダッシュボードを、取得して描く。 */
export function DashboardView({ dashboardId }: { dashboardId: string }) {
  const { data: dashboard, isLoading, isError, refetch } = useDashboard(dashboardId);
  const selectDashboard = useUiStore((s) => s.selectDashboard);
  const editing = useEditorStore((s) => s.editing);

  // 表示時間範囲: 開いたとき URL（あれば）、無ければ最後に見ていた範囲（localStorage）から読み、
  // 閉じたら画面の状態は既定に戻して URL からも消す（localStorage は残す）
  // 開発時（StrictMode）は、この効果が「開く→閉じる→開く」と 2 回動く。そのため開発時だけ、「戻る」でここへ帰ったときの範囲が
  // 最後に見ていた直近の範囲になる（1 回目の後始末で URL を消すため）。本番では 1 回だけ動き、帰った先の範囲になる
  useEffect(() => {
    initTimeRangeFromUrl(dashboardId);
    // 開くときも、グラフのカーソルを「今」から始める（ほかの画面で動かした時刻が、共有の時刻に残っていても引き継がない）
    useCursorTimeStore.getState().reset();
    return () => {
      resetTimeRange(dashboardId);
      // グラフのカーソルも「今」に戻す（次に開いたときは、現在位置から）
      useCursorTimeStore.getState().reset();
    };
  }, [dashboardId]);

  // 別のダッシュボードへ移るとき・閉じるときは、編集の状態（履歴・選択）を捨てる。
  // 新しく作った直後は、そのまま編集モードで開く（開発時の StrictMode は、開く→捨てる→開く の順に動くため、
  // 「編集で開く」の指定はここで消さず、開くたびに読む）
  useEffect(() => {
    if (useUiStore.getState().openInEditMode) useEditorStore.getState().startEditing({ focusName: true });
    return () => useEditorStore.getState().reset();
  }, [dashboardId]);

  // 狭い画面（スマホ）では、ウィジェットの並べ替えとサイズ変更を止める（画面のスクロールと干渉するため）
  const [isNarrow, setNarrow] = useState(
    () => typeof window !== "undefined" && window.matchMedia?.("(max-width: 575px)").matches === true,
  );
  useEffect(() => {
    const query = window.matchMedia?.("(max-width: 575px)");
    if (!query) return;
    const onChange = () => setNarrow(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  if (!dashboard && isError) {
    return (
      <div className="p-4">
        <ErrorNotice message="ダッシュボードを取得できませんでした。" onRetry={() => void refetch()}>
          {/* 消された・別のワークスペースのものなどで開けないとき、抜ける道（最後に見たものを忘れて、先頭を開く） */}
          <button type="button" onClick={() => selectDashboard(null)} className="text-xs text-gray-500 hover:text-gray-700">
            先頭のダッシュボードを開く
          </button>
        </ErrorNotice>
      </div>
    );
  }
  if (isLoading || !dashboard) {
    return <p className="p-4 text-sm text-gray-500">読み込み中...</p>;
  }

  return <LoadedDashboard dashboard={dashboard} isNarrow={isNarrow} editing={editing} />;
}

function LoadedDashboard({
  dashboard,
  isNarrow,
  editing,
}: {
  dashboard: DashboardDetail;
  isNarrow: boolean;
  editing: boolean;
}) {
  const historySize = useEditorStore((s) => s.history.length);
  const actions = useWidgetActions(dashboard);
  const kiosk = useUiStore((s) => s.kiosk);
  const setKiosk = useUiStore((s) => s.setKiosk);
  const switchDashboard = useUiStore((s) => s.switchDashboard);
  const { cycleSeconds, cycleExcluded } = useKioskStore();
  const { data: allDashboards } = useDashboards();
  // 「リンクを作る」の窓を開いているか
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);

  // 操作バー: 上の端のタップで出し、数秒操作がなければ隠す
  const [barShown, setBarShown] = useState(false);
  const [barTick, setBarTick] = useState(0);
  useEffect(() => {
    if (!kiosk || !barShown) return;
    const timer = setTimeout(() => setBarShown(false), BAR_HIDE_MS);
    return () => clearTimeout(timer);
  }, [kiosk, barShown, barTick]);
  const showBar = () => {
    setBarShown(true);
    setBarTick((n) => n + 1);
  };

  // 自動切替: 間隔ごとに、対象のダッシュボードを順に表示する（切り替えると画面が作り直されるので、表示のたびに数え直す）
  useEffect(() => {
    if (!kiosk || cycleSeconds === 0 || !allDashboards) return;
    const targets = allDashboards.filter((d) => d.id === dashboard.id || !cycleExcluded.includes(d.id));
    if (targets.length < 2) return;
    const timer = setTimeout(() => {
      const at = targets.findIndex((d) => d.id === dashboard.id);
      switchDashboard(targets[(at + 1) % targets.length].id);
    }, cycleSeconds * 1000);
    return () => clearTimeout(timer);
  }, [kiosk, cycleSeconds, cycleExcluded, allDashboards, dashboard.id, switchDashboard]);

  // 壁掛け表示は、横に払うと前後の画面へ移る
  const step = useDashboardStep(dashboard.id);
  const swipe = useSwipe({ onLeft: () => step(1), onRight: () => step(-1), disabled: !kiosk });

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
  // 編集に入ったら、画面表示モードは終える
  useEffect(() => {
    if (editing) setKiosk(false);
  }, [editing, setKiosk]);

  // キーボード: Ctrl/⌘+Z で元に戻す、Delete で選択中を削除、Esc で選択を外す
  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // 札・つまみが使ったキー（Delete で札を外す、など）は、部品の操作にしない
      if (e.defaultPrevented || isTyping(e.target)) return;
      // 確認ダイアログの表示中は、キー操作を画面の裏のウィジェットに効かせない（Delete・Ctrl+Z）
      if (document.querySelector('[role="dialog"]')) return;
      const store = useEditorStore.getState();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        void actions.undo();
      } else if (e.key === "Delete" && store.selectedWidgetId) {
        // 棚・札・つまみの上の Delete は、部品の削除にしない（押しっぱなしの 2 回目以降も）
        const own = "[data-grab-tray], [data-grab-source], [data-card-chips], [role=spinbutton], [role=slider]";
        if (e.repeat || (e.target instanceof Element && e.target.closest(own))) return;
        const widget = dashboard.widgets.find((w) => w.id === store.selectedWidgetId);
        if (widget) {
          e.preventDefault();
          void actions.remove(widget);
        }
      } else if (e.key === "Escape") {
        store.select(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  const dragOrigin = useRef<Point | null>(null);
  const layout = dashboard.widgets.map(toLayoutItem);
  // 閲覧と編集で、同じ幅・同じ列数にする（幅 768px 以上は 12 列で同じ）。
  // 768px 未満では、閲覧は列を減らして詰め直すが、編集は位置が崩れないよう常に 12 列で扱う（保存する位置は 12 列の値のため）
  const gridProps = editing
    ? { layouts: { lg: layout }, breakpoints: EDIT_BREAKPOINTS, cols: EDIT_COLS }
    : {
        layouts: { lg: layout, md: layout, sm: layout, xs: layout, xxs: layout },
        breakpoints: VIEW_BREAKPOINTS,
        cols: GRID_COLS,
      };

  const grid = isNarrow ? (
    // スマホ: 格子をやめて、ウィジェットを縦 1 列に並べる（各ウィジェットに十分な高さを与える）
    <div className="flex flex-col gap-3">
      {groupNarrowWidgets(widgetsInReadingOrder(dashboard.widgets)).map((group) =>
        group.pair ? (
          // 計器が続くときは、2 列に並べる（スマホの縦の長さを抑える）
          <div key={group.widgets[0].id} className="grid grid-cols-2 gap-3">
            {group.widgets.map((widget) => (
              <div key={widget.id} style={{ height: narrowStyleHeight(widget) }}>
                <WidgetCard widget={widget} dashboard={dashboard} />
              </div>
            ))}
          </div>
        ) : (
          <div key={group.widgets[0].id} style={{ height: narrowStyleHeight(group.widgets[0]) }}>
            <WidgetCard widget={group.widgets[0]} dashboard={dashboard} />
          </div>
        ),
      )}
    </div>
  ) : (
    <ResponsiveGridLayout
      className="layout"
      {...gridProps}
      rowHeight={GRID_ROW_HEIGHT}
      margin={[GRID_MARGIN, GRID_MARGIN]}
      isDraggable={editing}
      isResizable={editing}
      draggableHandle=".widget-drag-handle"
      draggableCancel=".widget-no-drag"
      // 右下の角に加え、左右の端・下の端・左下の角でも大きさを変えられる
      resizeHandles={["se", "sw", "e", "w", "s"]}
      onDragStart={(_layout, _old, _item, _placeholder, event) => {
        dragOrigin.current = eventPoint(event);
        showBin();
      }}
      onDragStop={(layout, _old, item, _placeholder, event) => {
        const from = dragOrigin.current;
        const to = eventPoint(event);
        const moved = !!from && Math.hypot(to.x - from.x, to.y - from.y) >= BIN_MIN_TRAVEL;
        const widget = dashboard.widgets.find((w) => w.id === item?.i);
        if (moved && widget && isOverBin(to)) void actions.remove(widget);
        else void actions.saveLayout(layout);
        hideBin();
      }}
      onResizeStop={(l) => void actions.saveLayout(l)}
    >
      {dashboard.widgets.map((widget) => (
        <div key={widget.id}>
          <WidgetCard widget={widget} dashboard={dashboard} />
        </div>
      ))}
    </ResponsiveGridLayout>
  );

  const tools = useDashboardTools(() => setLinkDialogOpen(true));
  const shelfOpen = useEditorStore((s) => s.shelfOpen);
  const shelfPos = useEditorStore((s) => s.shelfPos);
  const shelfSize = useEditorStore((s) => s.shelfSize);
  // 札を運んでいる間は一覧の窓を隠して、置き先を見せる
  const carrying = useGrabStore((s) => s.drag !== null);
  // 画面が小さくなって、動かした一覧が画面の外になったら、既定の場所に戻す
  const [, setViewportTick] = useState(0);
  useEffect(() => {
    const onResize = () => {
      setViewportTick((n) => n + 1);
      const store = useEditorStore.getState();
      // 表示だけ既定の場所に戻し、保存した位置は残す（ズーム・タブレットの回転・仮想キーボードで、保存が消えないように）
      if (store.shelfPos && !isWindowPositionInside("shelf", store.shelfPos, window.innerWidth, window.innerHeight)) {
        store.setShelfPos(null, { persist: false });
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  // 動かした窓の位置と大きさ（狭い画面は、下寄せの固定）
  const movedShelf = shelfPos && window.innerWidth >= NARROW_VIEWPORT ? shelfPos : null;
  const shelfBox = movedShelf
    ? clampWindowSize(
        "shelf",
        shelfSize ?? {
          width: WINDOW_WIDTH.shelf,
          height: Math.max(MIN_WINDOW_HEIGHT, Math.min(window.innerHeight - 164, window.innerHeight - movedShelf.y - 8)),
        },
        movedShelf,
        window.innerWidth,
        window.innerHeight,
      )
    : null;

  return (
    <div
      // 画面送りは指の横払いだけ（マウスの横ドラッグは、グラフの期間選択などに使う）。
      // アラームの行やグラフの中など、自分で横の操作を使う所は、指でも画面送りにしない
      onPointerDown={(event) => {
        if (event.pointerType === "mouse") return;
        if (!(event.target as Element).closest("[data-swipe-own], .recharts-wrapper")) swipe.onPointerDown(event);
      }}
      style={swipe.style}
      className={`flex min-h-[calc(100dvh-7rem)] flex-col px-2 pt-4 sm:px-4 ${kiosk ? "min-h-screen bg-gray-50" : ""}`}
    >
      {kiosk && !barShown && (
        // 操作バーを出す入口。上の端の細い帯と、右上の小さな薄いボタン（どちらもタップで操作バーが出る）
        <>
          <button type="button" aria-label="操作バーを出す" onClick={showBar} className="fixed inset-x-0 top-0 z-40 h-5 cursor-default" />
          <button
            type="button"
            onClick={showBar}
            className="fixed right-2 top-2 z-40 rounded-full bg-gray-900/40 px-3 py-1.5 text-xs text-white opacity-40 hover:opacity-100 active:opacity-100"
          >
            ⚙ 操作
          </button>
        </>
      )}
      {kiosk && barShown && <KioskBar dashboardId={dashboard.id} onExit={() => setKiosk(false)} onInteract={() => setBarTick((n) => n + 1)} />}
      {/* 上の帯: 名前・見る/直す/壁掛け・期間の操作（狭いときは折り返す） */}
      {!kiosk && (
        <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-2">
          {editing ? (
            <DashboardNameInput key={dashboard.id} dashboard={dashboard} />
          ) : (
            // 名前は、残った幅に収めて省略する。説明は title で読む（帯を 2 行分の高さにしない）
            <div className="min-w-0 max-w-max flex-[1_1_3rem]">
              <h1
                className="truncate text-xl font-bold text-gray-900"
                title={dashboard.description ? `${dashboard.name}\n${dashboard.description}` : dashboard.name}
              >
                {dashboard.name}
              </h1>
              {dashboard.description && <p className="sr-only">{dashboard.description}</p>}
            </div>
          )}
          <SlideSwitch label="画面の使い方" options={MODE_OPTIONS} value={editing ? "edit" : "view"} onChange={changeMode} />
          {editing && (
            <button
              type="button"
              disabled={historySize === 0}
              onClick={() => void actions.undo()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-gray-300 px-3 text-sm font-semibold hover:bg-gray-50 disabled:opacity-40"
            >
              <span aria-hidden="true">↶</span>元に戻す
            </button>
          )}
          <TimeRangeControls className="" />
        </div>
      )}

      {!editing && dashboard.widgets.length === 0 && (
        <p className="text-sm text-gray-500">まだウィジェットがありません。上のつまみを「直す」にして、下の棚から置いてみましょう。</p>
      )}
      <DropSurface dashboard={dashboard} editing={editing} narrow={isNarrow} onTool={tools.run}>
        {grid}
      </DropSurface>

      {!kiosk && (
        <div data-tray-dock className="sticky bottom-14 z-30 -mx-2 mt-auto max-h-[45dvh] overflow-y-auto sm:bottom-0 sm:-mx-4">
          <DashboardTray dashboard={dashboard} editing={editing} onTool={tools.run} footer={<DashboardRow key={dashboard.id} dashboard={dashboard} />} />
        </div>
      )}

      {editing && shelfOpen && (
        <aside
          aria-label="センサー棚"
          data-grab-keep
          style={
            movedShelf && shelfBox
              ? { top: movedShelf.y, left: movedShelf.x, width: shelfBox.width, height: shelfBox.height }
              : { top: 120, bottom: window.innerWidth < NARROW_VIEWPORT ? 64 : 8, left: 8 }
          }
          className={`fixed z-40 flex w-[272px] max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-lg transition-opacity ${
            carrying ? "pointer-events-none opacity-0" : ""
          }`}
          data-preview-bound
        >
          <EditorShelf dashboard={dashboard} />
        </aside>
      )}

      <EditorToast />
      {tools.pending && (
        <ConfirmDialog
          title="すべて確認"
          message={`発生中のアラーム ${tools.pending.length} 件を、全部「確認済み」にします。`}
          confirmLabel={`${tools.pending.length} 件を確認する`}
          confirmTone="primary"
          onConfirm={() => void tools.confirm()}
          onCancel={tools.cancel}
        />
      )}
      {linkDialogOpen && (
        <Suspense fallback={null}>
          <GraphLinkDialog dashboard={dashboard} onClose={() => setLinkDialogOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
