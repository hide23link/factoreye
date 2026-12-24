/**
 * 部品 1 つの画面（見る・直す）と、「大きく見る」「数字の表」。
 *
 * 【誰が使うか】PageView。画面の「画面」で部品を押すと開く。
 */
import { Suspense, useState } from "react";

import { takeSnapshot, useWidgetSeries } from "../../hooks/useWidgetSeries";
import { isGraphWidget } from "../../lib/graph-link";
import { lazyNamed } from "../../lib/lazyWithRetry";
import { describeDuration } from "../../lib/graph-period";
import { maxRangeForBuild, nowRange } from "../../lib/timeRange";
import { isLinePart } from "../../lib/widget-catalog";
import { columnTitle, formatTableTime, formatTableValue } from "../../lib/widget-table";
import { displayUnit } from "../../lib/units";
import { useEditorStore } from "../../store/useEditorStore";
import { useTimeRangeStore } from "../../store/useTimeRangeStore";
import type { DashboardDetail, Widget } from "../../types";
import { CsvDownload } from "../CsvDownload";
import { go, home } from "./nav";
import { Button, Head, Hint, Loading, Row, Say, Screen, Stack } from "./ui";
import { useBoard } from "./useBoard";
import { PHONE_KIND, swappableGroup } from "./widget-kinds";
import { WidgetTile } from "./WidgetTile";
import { isHalfWidth, sensorIdsOfWidget, tileHeight, widgetName } from "./widget-info";

const GraphLinkDialog = lazyNamed(() => import("../link/GraphLinkDialog"), "GraphLinkDialog");

/** 今の画面の部品を出す。消えていれば、その旨 */
function usePart(id: string) {
  const board = useBoard();
  const widget = board.dashboard?.widgets.find((w) => w.id === id);
  const name = widget ? widgetName(widget, board.sensors, board.lines) : "表示";
  return { ...board, widget, name };
}

function Missing({ loading }: { loading: boolean }) {
  return <Screen title="表示">{loading ? <Loading /> : <Say>この表示は消したか、別の表示に変わりました。「戻る」を押してください。</Say>}</Screen>;
}

export function PartPage({ id }: { id: string }) {
  const { dashboard, widget, name } = usePart(id);
  if (!dashboard || !widget) return <Missing loading={!dashboard} />;
  return (
    <Screen title={name}>
      <div className="grid grid-cols-2">
        <WidgetTile widget={widget} dashboard={dashboard} name={name} wide onOpen={() => go({ name: "big", id })} />
      </div>
      <LookRows widget={widget} dashboard={dashboard} />
      <EditRows widget={widget} />
    </Screen>
  );
}

function LookRows({ widget, dashboard }: { widget: Widget; dashboard: DashboardDetail }) {
  const [saving, setSaving] = useState(false);
  const [linking, setLinking] = useState(false);
  const graph = isGraphWidget(widget);
  return (
    <>
      <Head>見る</Head>
      <Stack>
        <Row icon="⛶" title="大きく見る" sub={graph ? "グラフを指で押すと値が出ます" : "画面いっぱいに"} onClick={() => go({ name: "big", id: widget.id })} />
        {graph && <Row icon="▦" title="数字の表で見る" sub="新しい順" onClick={() => go({ name: "table", id: widget.id })} />}
        {graph && <Row icon="⤓" title="CSV ファイルに保存" sub="表計算ソフト用" disabled={saving} onClick={() => setSaving(true)} />}
        {graph && <Row icon="🔗" title="このグラフのリンクを作る" onClick={() => setLinking(true)} />}
        {widget.type === "AlarmAlert" && <Row icon="✓" title="アラームを確認する" onClick={() => go({ name: "alarms" })} />}
      </Stack>
      {saving && (
        <CsvDownload
          widget={widget}
          onDone={(message) => {
            setSaving(false);
            useEditorStore.getState().showToast(message);
          }}
        />
      )}
      {linking && (
        <Suspense fallback={null}>
          <GraphLinkDialog dashboard={dashboard} initialGraphId={widget.id} onClose={() => setLinking(false)} />
        </Suspense>
      )}
    </>
  );
}

function EditRows({ widget }: { widget: Widget }) {
  const { actions, sensors, lines } = useBoard();
  const group = swappableGroup(widget.type);
  const sensorIds = sensorIdsOfWidget(widget);
  const sensorName = sensors?.find((s) => s.id === sensorIds[0])?.name;
  const line = lines?.find((l) => l.id === widget.config.lineId);
  // ラインモニターはセンサーが複数なので、細かい設定で足し引きする
  const oneSensor = group !== null && widget.type !== "LineMonitor";
  const duplicate = async () => {
    home();
    if (!(await actions.duplicate(widget))) return;
    useEditorStore.getState().showToast("もう 1 つ増やしました", { label: "元に戻す", run: () => void actions.undo() });
  };
  const remove = () => {
    home();
    // 通知（削除しました・元に戻す）は、actions.remove が出す
    void actions.remove(widget);
  };
  return (
    <>
      <Head>直す</Head>
      <Stack>
        {group && <Row icon="◐" title="見せ方を変える" sub={`今：${PHONE_KIND[widget.type].label}`} onClick={() => go({ name: "samples", group, sensorId: sensorIds[0], widgetId: widget.id })} />}
        {oneSensor && <Row icon="⇄" title="別のセンサーにする" sub={sensorName ? `今：${sensorName}` : "まだ選んでいません"} onClick={() => go({ name: "pickSensor", widgetId: widget.id })} />}
        {isLinePart(widget.type) && widget.type !== "LineList" && (
          <Row icon="⇄" title="別のラインにする" sub={line ? `今：${line.name}` : "今：選んだライン"} onClick={() => go({ name: "pickLine", widgetId: widget.id })} />
        )}
        <Row icon="⚙" title="名前や細かい設定" sub="目標・目盛り・線の形など" onClick={() => go({ name: "partSettings", id: widget.id })} />
        <Row icon="⇅" title="置く順番を変える" sub="上下に並び替え" onClick={() => go({ name: "sort" })} />
        <Row icon="⧉" title="同じものをもう 1 つ" sub="増やします" onClick={() => void duplicate()} />
        <Row icon="✕" title="この画面から消す" sub="あとで元に戻せます" onClick={remove} />
      </Stack>
    </>
  );
}

const BIG_PERIODS = [3_600_000, 24 * 3_600_000, 7 * 24 * 3_600_000];

export function BigPage({ id }: { id: string }) {
  const { dashboard, widget, name } = usePart(id);
  const range = useTimeRangeStore((s) => s.range);
  const setRange = useTimeRangeStore((s) => s.setRange);
  if (!dashboard || !widget) return <Missing loading={!dashboard} />;
  const graph = isGraphWidget(widget);
  const timed = graph || widget.type === "TargetStrip" || widget.type === "StateTimeline";
  // 配置図は、編集中に「まだ置いていない機器」が下に並ぶので、中身に合わせて伸ばす
  const height = graph ? "60vh" : widget.type === "FloorPlan" ? "auto" : isHalfWidth(widget.type) ? 320 : tileHeight(widget);
  return (
    <Screen title={name}>
      <div className="grid grid-cols-2">
        <WidgetTile widget={widget} dashboard={dashboard} name={name} wide height={height} />
      </div>
      {graph && <Say>グラフを指で押すと、その時の値が出ます</Say>}
      <div className={`mt-2 grid grid-cols-3 gap-2 ${timed ? "" : "hidden"}`}>
        {timed && BIG_PERIODS.filter((durationMs) => durationMs <= maxRangeForBuild()).map((durationMs) => {
          const on = range.mode === "relative" && range.durationMs === durationMs;
          return (
            <Button key={durationMs} tone={on ? "on" : "plain"} pressed={on} onClick={() => setRange(nowRange({ mode: "relative", durationMs }, Date.now()))}>
              {describeDuration(durationMs)}
            </Button>
          );
        })}
      </div>
    </Screen>
  );
}

const TABLE_PAGE = 20;

export function TablePage({ id }: { id: string }) {
  const { dashboard, widget, name } = usePart(id);
  if (!dashboard || !widget) return <Missing loading={!dashboard} />;
  return (
    <Screen title={`${name} の表`}>
      <Table widget={widget} />
    </Screen>
  );
}

function Table({ widget }: { widget: Widget }) {
  const [snapshot] = useState(() => takeSnapshot(widget));
  const { series, rows, isLoading, isError, refetch } = useWidgetSeries(widget, snapshot);
  const [shown, setShown] = useState(TABLE_PAGE);
  if (isError) {
    return (
      <Stack>
        <Say>取得に失敗しました。</Say>
        <Button onClick={refetch}>再取得</Button>
      </Stack>
    );
  }
  if (isLoading) return <Loading />;
  if (rows.length === 0) return <Say>この期間のデータはありません</Say>;
  const titles = series.map((one) => columnTitle({ ...one, unit: displayUnit(one.unit) }));
  return (
    <>
      <Hint>
        時刻は日本時間。新しい順に {rows.length} 行。列：{titles.join("、")}
      </Hint>
      <ul>
        {[...rows]
          .reverse()
          .slice(0, shown)
          .map((row) => (
            <li key={row.timeMs} className="mb-2 flex gap-2 rounded-[10px] border border-gray-300 bg-white p-2.5">
              <span className="flex-1 font-num">{formatTableTime(row.timeMs)}</span>
              <span className="text-right font-num font-bold">
                {row.values.map((value, i) => (
                  <span key={i} className="block">
                    {series.length > 1 && <small className="mr-2 font-normal text-gray-500">{series[i].name}</small>}
                    {formatTableValue(value)} {displayUnit(series[i].unit)}
                  </span>
                ))}
              </span>
            </li>
          ))}
      </ul>
      {rows.length > shown && (
        <Button onClick={() => setShown((n) => n + TABLE_PAGE)} className="w-full">
          もっと見る（残り {rows.length - shown} 行）
        </Button>
      )}
    </>
  );
}
