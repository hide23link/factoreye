/**
 * ダッシュボードに置かれた1つのウィジェットの枠。
 * 種類に応じた中身（WidgetBody）を選んで出す。
 *
 * グラフ系（センサーグラフ・複数センサー比較）には、見出し帯の ⚙ の中に出す操作（全画面・表・CSV・リンク。GraphActions）を渡し、
 * 全画面の表示と、グラフの下の表を持つ。
 * 下の棚の札を受け取る: センサー・ライン・付ける札・道具。
 * 直すモードでは、上の帯をつかんで移動、横に払う（または左右の矢印キー）と形が変わり、選ぶと下に「付いている札」が出る。
 * 直す前後で、枠の大きさ・中身の位置が変わらないようにする（帯や札は重ねて出す）。
 * 直すモードの間は、中身へのマウス操作（グラフのドラッグ選択など）を止める。
 *
 * 【誰が使うか】DashboardView.tsx と phone/WidgetTile.tsx が、ウィジェットの数だけ並べる。
 * 【引数（props）】widget = このウィジェット、dashboard = 属するダッシュボード（どちらも DashboardView が渡す）。
 * plainGraph = グラフの見出し帯に操作を出さない（スマホの画面 phone/WidgetTile.tsx）。
 */
import { useQueryClient } from "@tanstack/react-query";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

import { useWidgetActions } from "../hooks/useWidgetActions";
import { takeSnapshot, type WidgetSnapshot } from "../hooks/useWidgetSeries";
import { fetchSensors } from "../lib/api";
import { applyForm } from "../lib/apply-form";
import { useDropTarget } from "../lib/grab/use-drop-target";
import { useSwipe } from "../lib/grab/use-swipe";
import type { Payload } from "../lib/grab/targets";
import { useGrabStore } from "../lib/grab/store";
import { lazyNamed } from "../lib/lazyWithRetry";
import { isShiftHeld } from "../lib/shift-key";
import { TRAY_KIND, type ToolId } from "../lib/tray-payload";
import { graphSensorIds } from "../lib/graph-config";
import { isLinePart, widgetLabel } from "../lib/widget-catalog";
import { nextFormIndex, widgetForms } from "../lib/widget-forms";
import { acceptsSensor } from "../lib/widget-sensors";
import { widgetToggles } from "../lib/widget-toggles";
import { useEditorStore } from "../store/useEditorStore";
import { useUiStore } from "../store/useUiStore";
import type { DashboardDetail, Widget, WidgetConfig } from "../types";
import { CardChips } from "./CardChips";
import { ChunkErrorBoundary } from "./ChunkErrorBoundary";
import { CsvDownload } from "./CsvDownload";
import { WidgetFullscreen } from "./WidgetFullscreen";
import { WidgetFrameContext, type WidgetFrame } from "./widgets/WidgetFrameContext";
import { GraphActions } from "./GraphActions";
import { WidgetDataTable } from "./WidgetDataTable";
import { AlarmAlertWidget } from "./widgets/AlarmAlertWidget";
import { ProductionStatusWidget } from "./widgets/ProductionStatusWidget";

// グラフ系のウィジェット（recharts を使う）は、画面に出る時に読み込む
const SensorGraphWidget = lazyNamed(() => import("./widgets/SensorGraphWidget"), "SensorGraphWidget");
const MultiSensorComparisonWidget = lazyNamed(
  () => import("./widgets/MultiSensorComparisonWidget"),
  "MultiSensorComparisonWidget",
);
const StatValueWidget = lazyNamed(() => import("./widgets/StatValueWidget"), "StatValueWidget");
const GaugeWidget = lazyNamed(() => import("./widgets/GaugeWidget"), "GaugeWidget");
const ProductionPlanWidget = lazyNamed(() => import("./widgets/ProductionPlanWidget"), "ProductionPlanWidget");
const LineKpiWidget = lazyNamed(() => import("./line/LineKpiWidget"), "LineKpiWidget");
const LineFlowWidget = lazyNamed(() => import("./line/LineFlowWidget"), "LineFlowWidget");
const LineChartWidget = lazyNamed(() => import("./line/LineChartWidget"), "LineChartWidget");
const LineHistoryWidget = lazyNamed(() => import("./line/LineHistoryWidget"), "LineHistoryWidget");
const LineMeasureWidget = lazyNamed(() => import("./line/LineMeasureWidget"), "LineMeasureWidget");
const LineListWidget = lazyNamed(() => import("./line/LineListWidget"), "LineListWidget");
const LineMonitorWidget = lazyNamed(() => import("./widgets/LineMonitorWidget"), "LineMonitorWidget");
const LineMonitorDetailWidget = lazyNamed(() => import("./widgets/LineMonitorDetailWidget"), "LineMonitorDetailWidget");
const TargetStripWidget = lazyNamed(() => import("./widgets/TargetStripWidget"), "TargetStripWidget");
const FloorPlanWidget = lazyNamed(() => import("./widgets/FloorPlanWidget"), "FloorPlanWidget");
const DeviceTreeWidget = lazyNamed(() => import("./widgets/DeviceTreeWidget"), "DeviceTreeWidget");
const TapeGaugeWidget = lazyNamed(() => import("./widgets/TapeGaugeWidget"), "TapeGaugeWidget");
const StateTimelineWidget = lazyNamed(() => import("./widgets/StateTimelineWidget"), "StateTimelineWidget");

/** ウィジェットの種類（type）に応じて、中身の部品を切り替える。未知の種類は注意文を出す。 */
function WidgetBody({ widget }: { widget: Widget }) {
  switch (widget.type) {
    case "SensorGraph":
      return <SensorGraphWidget widget={widget} />;
    case "AlarmAlert":
      return <AlarmAlertWidget />;
    case "ProductionStatus":
      return <ProductionStatusWidget widget={widget} />;
    case "MultiSensorComparison":
      return <MultiSensorComparisonWidget widget={widget} />;
    case "StatValue":
      return <StatValueWidget widget={widget} />;
    case "Gauge":
      return <GaugeWidget widget={widget} />;
    case "ProductionPlan":
      return <ProductionPlanWidget widget={widget} />;
    case "LineKpi":
      return <LineKpiWidget widget={widget} />;
    case "LineFlow":
      return <LineFlowWidget widget={widget} />;
    case "LineChart":
      return <LineChartWidget widget={widget} />;
    case "LineHistory":
      return <LineHistoryWidget widget={widget} />;
    case "LineMeasure":
      return <LineMeasureWidget widget={widget} />;
    case "LineList":
      return <LineListWidget widget={widget} />;
    case "LineMonitorDetail":
      return <LineMonitorDetailWidget widget={widget} />;
    case "LineMonitor":
      return <LineMonitorWidget widget={widget} />;
    case "TargetStrip":
      return <TargetStripWidget widget={widget} />;
    case "StateTimeline":
      return <StateTimelineWidget widget={widget} />;
    case "TapeGauge":
      return <TapeGaugeWidget widget={widget} />;
    case "DeviceTree":
      return <DeviceTreeWidget />;
    case "FloorPlan":
      return <FloorPlanWidget widget={widget} />;
    default:
      return <p className="text-sm text-gray-500">未対応のウィジェットタイプ: {widget.type}</p>;
  }
}

/** グラフ系。見出し帯（グラフ名・◀ 期間 ▶ ⚙）を中身が自分で出し（枠はタイトルの行を出さない）、全画面・表・CSV・リンクを持つ */
const GRAPH_TYPES: ReadonlySet<string> = new Set(["SensorGraph", "MultiSensorComparison"]);

const GraphLinkDialog = lazyNamed(() => import("./link/GraphLinkDialog"), "GraphLinkDialog");

/** 部品に重ねて使える道具か。複製と片付けは直すモードだけ、表・CSV・リンクはグラフだけ */
function acceptsTool(tool: ToolId, editing: boolean, isGraph: boolean): boolean | string {
  if (tool === "fullscreen") return true;
  if (tool === "duplicate" || tool === "remove") return editing;
  if (tool === "table" || tool === "csv" || tool === "link") return isGraph || "この道具は、グラフに重ねます";
  return false;
}

/** この札を、部品が受け取れるか（false は受け取らず外側に任せる。文字列は置けない理由） */
function acceptsPayload(widget: Widget, payload: Payload, editing: boolean): boolean | string {
  if (payload.kind === TRAY_KIND.tool) return acceptsTool(payload.id as ToolId, editing, GRAPH_TYPES.has(widget.type));
  if (!editing) return false;
  if (payload.kind === TRAY_KIND.sensor || payload.kind === TRAY_KIND.news) return acceptsSensor(widget) || "この部品には、センサーを置けません";
  if (payload.kind === TRAY_KIND.line) return (isLinePart(widget.type) && widget.type !== "LineList") || "ラインの札は、ラインの部品に重ねます";
  if (payload.kind === TRAY_KIND.toggle) return widgetToggles(widget).some((t) => t.id === payload.id && !t.isOn) || "この部品には付けられません";
  return false;
}

/** 札を重ねている間に出す、何が起きるかの説明 */
function dropLabel(widget: Widget, payload: Payload): string {
  if (payload.kind === TRAY_KIND.tool || payload.kind === TRAY_KIND.toggle) return payload.label;
  if (payload.kind === TRAY_KIND.line) return "このラインにする";
  // Shift の案内は、キーボードのある端末だけ
  const swap = window.matchMedia?.("(pointer: coarse)").matches ? "" : "（Shift で入れ替え）";
  if (GRAPH_TYPES.has(widget.type)) return `このグラフに追加${swap}`;
  if (widget.type === "TargetStrip") return `このストリップに追加${swap}`;
  if (widget.type === "StateTimeline") return `この状態の帯に行を追加${swap}`;
  if (widget.type === "LineMonitor" || widget.type === "LineMonitorDetail") return `このラインモニターに追加${swap}`;
  return "このウィジェットに切り替え";
}

/** ウィジェットの枠（種類の中身。編集モードでは見出しと操作つき）。 */
export function WidgetCard({ widget, dashboard, plainGraph = false }: { widget: Widget; dashboard: DashboardDetail; plainGraph?: boolean }) {
  const editing = useEditorStore((s) => s.editing);
  const selected = useEditorStore((s) => s.selectedWidgetId === widget.id);
  const select = useEditorStore((s) => s.select);
  const actions = useWidgetActions(dashboard);
  const queryClient = useQueryClient();
  // 壁掛けの画面表示のあいだは、設定を変えられない（⚙ を出さない）
  const kiosk = useUiStore((s) => s.kiosk);
  const label = widgetLabel(widget.type);
  // 利用者が付けたタイトル（空なら出さない）。枠の上に 1 行で出し、中身はその下に収める
  const title = widget.config.title?.trim() ?? "";
  // 編集モードでタイトルを書き換えるときの入力中の文字（null は書き換えていないとき）
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const titleCancelled = useRef(false);
  // グラフ系は、タイトルを見出し帯に出す（タイトルの行は、それ以外の種類だけ）
  const isGraph = GRAPH_TYPES.has(widget.type);
  const showsTitleLine = title !== "" && !isGraph;

  // グラフの全画面と表（操作は ⚙ の中の GraphActions。ここでは、枠の形に関わる状態だけ持つ）
  const [tableSnapshot, setTableSnapshot] = useState<WidgetSnapshot | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  // 全画面を閉じたら ⚙ にフォーカスを戻す。閉じたあとグラフは作り直されるので、見出し帯が出たときに受け取る
  const settingsFocusPending = useRef(false);
  const closeFullscreen = useCallback(() => {
    settingsFocusPending.current = true;
    setFullscreen(false);
  }, []);
  const takeSettingsFocus = () => {
    const pending = settingsFocusPending.current;
    settingsFocusPending.current = false;
    return pending;
  };
  const toggleTable = () => setTableSnapshot((shown) => (shown ? null : takeSnapshot(widget)));
  // 表を開いているときも、タイトルの行と同じく、枠を縦に並べる（グラフの下に表を置く）
  const stacked = showsTitleLine || tableSnapshot !== null;
  const [savingCsv, setSavingCsv] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);

  const runTool = (tool: ToolId) => {
    if (tool === "duplicate") void actions.duplicate(widget);
    else if (tool === "remove") void actions.remove(widget);
    else if (tool === "fullscreen") setFullscreen(true);
    else if (tool === "table") toggleTable();
    else if (tool === "csv") setSavingCsv(true);
    else if (tool === "link") setLinkOpen(true);
  };
  // センサーの一覧は、置いたときに読む（置かれないカードに、一覧を取りに行かせない）
  const assignSensor = async (sensorId: string, mode: "add" | "replace") => {
    const sensors = await queryClient.ensureQueryData({ queryKey: ["sensors"], queryFn: fetchSensors });
    const sensor = sensors.find((s) => s.id === sensorId);
    if (sensor) await actions.assign(widget, sensor, mode);
  };
  const receive = (payload: Payload) => {
    if (payload.kind === TRAY_KIND.tool) return runTool(payload.id as ToolId);
    if (payload.kind === TRAY_KIND.toggle) {
      const toggle = widgetToggles(widget).find((t) => t.id === payload.id);
      if (toggle) void actions.patchConfig(widget, toggle.on);
    } else if (payload.kind === TRAY_KIND.line) void actions.patchConfig(widget, { lineId: payload.id });
    else {
      void assignSensor(payload.id, isShiftHeld() ? "replace" : "add");
    }
    select(widget.id);
  };
  const drop = useDropTarget({ accepts: (payload) => acceptsPayload(widget, payload, editing), onDrop: receive });
  const carried = useGrabStore((s) => s.drag?.payload);

  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!editing || !selected) return;
    // 格子が部品を置き終えてから送る
    const timer = setTimeout(() => cardRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }), 250);
    return () => clearTimeout(timer);
  }, [editing, selected]);

  const forms = editing ? widgetForms(widget) : null;
  const changeForm = (step: -1 | 1) => {
    if (forms) applyForm(actions, widget, forms.change(nextFormIndex(forms, step)));
  };
  const swipe = useSwipe({ onLeft: () => changeForm(1), onRight: () => changeForm(-1), disabled: !forms });
  const patchConfig = kiosk ? undefined : (change: Partial<WidgetConfig>) => actions.patchConfig(widget, change);
  const cardFrame: WidgetFrame = isGraph && plainGraph
    ? { plain: true }
    : isGraph
    ? {
        onPatchConfig: patchConfig,
        renderActions: (close) => (
          <GraphActions
            widget={widget}
            dashboard={dashboard}
            onClose={close}
            onFullscreen={() => setFullscreen(true)}
            table={{ shown: tableSnapshot !== null, toggle: toggleTable }}
          />
        ),
        takeSettingsFocus,
      }
    : isLinePart(widget.type)
      ? { onPatchConfig: patchConfig }
      : {};
  // 全画面の中の ⚙ には、「全画面で見る」「表」を出さない
  const fullscreenFrame: WidgetFrame = {
    onPatchConfig: patchConfig,
    renderActions: (close) => <GraphActions widget={widget} dashboard={dashboard} onClose={close} />,
  };

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- 編集中のカード選択。キーボードは下の onKeyDown（Enter/Space・左右の矢印）で対応済み
    <div
      ref={cardRef}
      data-widget-id={widget.id}
      data-grab-keep
      data-grab-own
      data-drop-id={drop.props["data-drop-id"]}
      role="group"
      aria-label={label}
      aria-current={editing && selected ? "true" : undefined}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 直すモードでは、カード全体を選べる（枠にフォーカスして Enter/Space）。外枠は group のまま、中のボタンを入れ子にしないため
      tabIndex={editing ? 0 : drop.props.tabIndex}
      onClick={editing ? () => select(widget.id) : undefined}
      // 帯は移動（格子）に使うので、払う操作は帯の外だけ
      onPointerDown={(e) => {
        // 形の切り替えは指とペンだけ（マウスの横ドラッグで、うっかり作り替えないように。マウスは下の棚の「形」の札）
        if (e.pointerType === "mouse") return;
        if (!(e.target as HTMLElement).closest(".widget-drag-handle, .react-resizable-handle")) swipe.onPointerDown(e);
      }}
      onKeyDown={(e) => {
        // 札を選んでいるときの Enter/Space は「ここに置く」
        drop.props.onKeyDown(e);
        if (e.defaultPrevented || !editing || e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          select(widget.id);
        } else swipe.onKeyDown(e);
      }}
      style={forms ? swipe.style : undefined}
      // 直すモードでも、枠の大きさ・余白・中身の位置は見るモードと同じ（枠線は色だけ変え、選択の強調は outline）
      className={`relative h-full scroll-mb-[calc(45dvh+4rem)] overflow-hidden rounded-lg border bg-white p-3 shadow-sm ${
        editing && selected ? "border-blue-600 outline outline-2 outline-blue-600" : "border-gray-200"
      } ${stacked ? "flex flex-col" : ""} ${drop.className}`}
    >
      {editing && (
        // つかんで移動する帯。中身の位置を変えないように、上の余白に重ねる
        <div
          role="img"
          aria-label="ドラッグして移動"
          title="帯をつかんで移動（下へ運ぶと片付け）"
          className="widget-drag-handle absolute inset-x-0 top-0 flex max-[575px]:hidden h-6 cursor-grab touch-none justify-center text-xs text-gray-400 active:cursor-grabbing"
        >
          ⋮⋮⋮
        </div>
      )}
      {titleDraft !== null ? (
        <input
          // eslint-disable-next-line jsx-a11y/no-autofocus -- 利用者が押して開いた入力欄なので、続けて入力できるようにフォーカスする
          autoFocus
          aria-label="タイトル"
          value={titleDraft}
          maxLength={40}
          placeholder="タイトルを入力"
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={() => {
            const next = titleCancelled.current ? title : (titleDraft ?? "").trim();
            titleCancelled.current = false;
            setTitleDraft(null);
            if (next !== title) void actions.patchConfig(widget, { title: next || undefined });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              titleCancelled.current = true;
              e.currentTarget.blur();
            }
          }}
          className={`widget-no-drag rounded border border-blue-400 bg-white px-1 text-sm font-semibold text-gray-800 ${
            isGraph ? "absolute left-4 top-5 z-10 max-w-[50%]" : title ? "mb-1 shrink-0" : "absolute left-1 top-1 z-10"
          }`}
        />
      ) : editing && (title || (isGraph && graphSensorIds(widget).length > 0)) ? (
        // 編集モードでは、タイトルの文字をクリックするだけで書き換えられる。
        // タイトルが無いときの入力の場所は、空いているグラフの見出しだけに出す（ほかは中の文字に重なるので、下の棚の「タイトル」で付ける）
        <button
          type="button"
          title="クリックしてタイトルを変える"
          onClick={(e) => {
            e.stopPropagation();
            setTitleDraft(title);
          }}
          className={`widget-no-drag relative z-10 block cursor-text truncate rounded px-1 text-left text-sm font-semibold text-gray-800 hover:bg-blue-50 ${
            isGraph ? "absolute left-4 top-5 z-10 max-w-[50%] bg-white/90" : title ? "mb-1 shrink-0" : "absolute left-1 top-1 z-10 max-w-[60%] bg-white/90"
          }`}
        >
          {title || <span className="font-normal text-gray-500">タイトルを入力</span>}
        </button>
      ) : (
        title &&
        !isGraph && (
          <p className="mb-1 shrink-0 truncate text-sm font-semibold text-gray-800" title={title}>
            {title}
          </p>
        )
      )}
      <div className={`${stacked ? "min-h-0 flex-1" : "h-full"} overflow-hidden ${editing ? "pointer-events-none" : ""} ${editing && selected ? "pb-16" : ""}`}>
        <ChunkErrorBoundary>
          <Suspense fallback={<p className="text-sm text-gray-500">読み込み中...</p>}>
            {/* 全画面のあいだは、カードの本体を描かない（同じ本体を 2 つ出すと、共有カーソルなどが書き合うため） */}
            {fullscreen ? (
              <p className="text-sm text-gray-500">全画面で表示中</p>
            ) : (
              <WidgetFrameContext.Provider value={cardFrame}>
                <WidgetBody widget={widget} />
              </WidgetFrameContext.Provider>
            )}
          </Suspense>
        </ChunkErrorBoundary>
      </div>
      {tableSnapshot && <WidgetDataTable widget={widget} snapshot={tableSnapshot} onClose={() => setTableSnapshot(null)} />}
      {fullscreen && (
        <WidgetFullscreen label={title || label} onClose={closeFullscreen}>
          <ChunkErrorBoundary>
            <Suspense fallback={<p className="text-sm text-gray-500">読み込み中...</p>}>
              <WidgetFrameContext.Provider value={isGraph ? fullscreenFrame : cardFrame}>
                <WidgetBody widget={widget} />
              </WidgetFrameContext.Provider>
            </Suspense>
          </ChunkErrorBoundary>
        </WidgetFullscreen>
      )}
      {savingCsv && (
        <CsvDownload
          widget={widget}
          onDone={(message) => {
            setSavingCsv(false);
            useEditorStore.getState().showToast(message);
          }}
        />
      )}
      {linkOpen && (
        <Suspense fallback={null}>
          <GraphLinkDialog dashboard={dashboard} initialGraphId={widget.id} onClose={() => setLinkOpen(false)} />
        </Suspense>
      )}
      {drop.state === "over" && carried && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-blue-50/85 p-2 text-center text-sm font-bold text-blue-600">
          {dropLabel(widget, carried)}
        </div>
      )}
      {editing && selected && <CardChips widget={widget} actions={actions} />}
      {editing && (
        // 直すモードの操作は、右上に重ねる（部品の寸法を変えない）
        // 指の端末ではボタンが大きく、狭い部品の中身を隠すので、選んだ部品だけに出す
        <div className={`absolute right-1 top-1 z-10 flex items-center gap-1.5 rounded-md border border-gray-200 bg-white/90 px-0.5 shadow-sm ${selected ? "" : "[@media(pointer:coarse)]:hidden"}`}>
          <button
            type="button"
            aria-label="ウィジェットを複製"
            title="複製"
            onClick={(e) => {
              e.stopPropagation();
              void actions.duplicate(widget);
            }}
            className="widget-no-drag h-7 w-7 rounded text-gray-500 hover:bg-gray-100 [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:w-10 hover:text-gray-900"
          >
            ⧉
          </button>
          <button
            type="button"
            aria-label="ウィジェットを削除"
            title="削除"
            onClick={(e) => {
              e.stopPropagation();
              void actions.remove(widget);
            }}
            className="widget-no-drag h-7 w-7 rounded text-gray-500 hover:bg-red-50 [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:w-10 hover:text-red-600"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
