/**
 * 「見たいものを足す」の画面: 何を見たいか → センサーやラインを選ぶ → 見本を押すと、画面のいちばん下に置く。
 * 置いてある部品の「別のセンサー・別のライン・見せ方を変える」も、同じ画面を使う。
 *
 * 【誰が使うか】PageView。
 */
import { guessSensorKind } from "../../lib/sensor-kind";
import { groupByDevice } from "../../lib/sensor-list";
import { useEditorStore } from "../../store/useEditorStore";
import type { DashboardDetail, Sensor, Widget, WidgetType } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { back, go, home } from "./nav";
import type { Page } from "./pages";
import { SensorSub } from "./SensorSub";
import { Button, Head, Hint, Loading, Row, Say, Screen, Stack } from "./ui";
import { useBoard } from "./useBoard";
import { useSensorLives } from "./useSensorLives";
import { GROUP_TYPES, PHONE_KIND, newContent } from "./widget-kinds";
import { WidgetTile } from "./WidgetTile";

export function AddPage() {
  return (
    <Screen title="何を見たいですか？">
      <Stack>
        <Row icon="🌡" title="センサーの値" sub="温度・圧力・電圧などを見る" onClick={() => go({ name: "pickSensor", group: "value" })} />
        <Row icon="📦" title="作った数・動いているか" sub="生産数と目標のくらべ" onClick={() => go({ name: "pickSensor", group: "production" })} />
        <Row icon="⇉" title="ラインのようす" sub="工程の遅れや停止を見る" onClick={() => go({ name: "pickLine" })} />
        <Row icon="⚠" title="アラーム・配置図・機器" sub="工場全体にかかわるもの" onClick={() => go({ name: "samples", group: "other" })} />
      </Stack>
    </Screen>
  );
}

/** 変えたあとの通知（元に戻せる） */
function notify(message: string, undo: () => void) {
  useEditorStore.getState().showToast(message, { label: "元に戻す", run: undo });
}

export function PickSensorPage({ group, widgetId }: Extract<Page, { name: "pickSensor" }>) {
  const { sensors, isError, refetch, liveOf } = useSensorLives();
  const { dashboard, actions } = useBoard();
  const widget = dashboard?.widgets.find((w) => w.id === widgetId);
  const pick = async (sensor: Sensor) => {
    if (!widget) return go({ name: "samples", group: group ?? "value", sensorId: sensor.id });
    back();
    if (await actions.assign(widget, sensor, "replace")) notify(`${sensor.name} に替えました`, () => void actions.undo());
  };
  // 生産数・稼働を見るときは、それらしいセンサーを先に並べる
  const production = (group ?? (widget && GROUP_TYPES.production.includes(widget.type) ? "production" : "value")) === "production";
  const suited = production ? (sensors ?? []).filter((sensor) => guessSensorKind(sensor) !== "measure") : [];
  const others = (sensors ?? []).filter((sensor) => !suited.includes(sensor));
  const groups = [
    ...(suited.length > 0 ? [{ key: "suited", title: "生産数・稼働のセンサー", sensors: suited }] : []),
    ...groupByDevice(others).map((one) => (suited.length > 0 ? { ...one, title: `そのほか：${one.title}` } : one)),
  ];
  return (
    <Screen title="どのセンサーですか？">
      {!sensors && (isError ? <ErrorNotice message="センサーの一覧を取得できませんでした。" onRetry={() => void refetch()} /> : <Loading />)}
      {sensors?.length === 0 && (
        <Stack>
          <Say>センサーがまだありません。</Say>
          <Button tone="primary" onClick={() => go({ name: "newSensor" })}>
            ＋ センサーを追加
          </Button>
        </Stack>
      )}
      {groups.map((one) => (
        <section key={one.key} aria-label={one.title}>
          {(groups.length > 1 || one.key !== "none") && <Head>{one.title}</Head>}
          <Stack>
            {one.sensors.map((sensor) => {
              const live = liveOf(sensor);
              return <Row key={sensor.id} title={sensor.name} sub={<SensorSub sensor={sensor} live={live} />} onClick={() => void pick(sensor)} />;
            })}
          </Stack>
        </section>
      ))}
    </Screen>
  );
}

export function PickLinePage({ widgetId }: Extract<Page, { name: "pickLine" }>) {
  const { dashboard, actions, lines } = useBoard();
  const widget = dashboard?.widgets.find((w) => w.id === widgetId);
  const pick = async (lineId: string, name: string) => {
    if (!widget) return go({ name: "samples", group: "line", lineId });
    back();
    if (await actions.patchConfig(widget, { lineId, lineStationId: undefined, lineOverIds: undefined })) notify(`${name} に替えました`, () => void actions.undo());
  };
  return (
    <Screen title="どのラインですか？">
      {!lines && <Loading />}
      <Stack>
        {lines?.map((line) => <Row key={line.id} title={line.name} sub={line.stages.map((stage) => stage.name).join(" → ")} onClick={() => void pick(line.id, line.name)} />)}
        {lines?.length === 0 && (
          <>
            <Say>ラインがまだありません。</Say>
            <Button tone="primary" onClick={() => go({ name: "lineEdit", create: true })}>
              ＋ ラインを登録する
            </Button>
          </>
        )}
      </Stack>
    </Screen>
  );
}

/** 見本の部品（保存しない。中身は実際のデータで描く） */
function sampleWidget(type: WidgetType, dashboard: DashboardDetail, content: ReturnType<typeof newContent>): Widget {
  return { id: `sample-${type}`, dashboardId: dashboard.id, type, gridColumn: 1, gridRow: 1, gridWidth: 12, gridHeight: 6, createdAt: "", updatedAt: "", ...content };
}

export function SamplesPage({ group, sensorId, lineId, widgetId }: Extract<Page, { name: "samples" }>) {
  const { dashboard, actions, sensors, lines } = useBoard();
  const sensor = sensors?.find((s) => s.id === sensorId);
  const line = lines?.find((l) => l.id === lineId);
  const widget = dashboard?.widgets.find((w) => w.id === widgetId);
  const title = widgetId ? "どの見せ方にしますか？" : "どう見せますか？";
  if (!dashboard) {
    return (
      <Screen title={title}>
        <Say>先に画面（ダッシュボード）を作ってください。</Say>
      </Screen>
    );
  }
  const choose = async (type: WidgetType) => {
    home();
    if (widget) {
      // 今と同じ見せ方を選んだとき（作り直さない）・失敗したときは、知らせない
      if (await actions.changeKind(widget, type)) notify("見せ方を変えました", () => void actions.undo());
      return;
    }
    const made = await actions.create(type, newContent(type, sensor, line));
    if (made) notify(`「${dashboard.name}」に置きました`, () => void actions.undo());
  };
  return (
    <Screen title={title}>
      <Say>{widgetId ? "見本を押すと、この見せ方に変わります。" : "見本を押すと、画面の一番下に置きます。"}</Say>
      {GROUP_TYPES[group].map((type) => (
        <section key={type} className="mb-3">
          <h2 className="text-sm font-bold">{PHONE_KIND[type].label}</h2>
          <Hint>{PHONE_KIND[type].note}</Hint>
          <div className="grid grid-cols-1">
            <WidgetTile
              widget={widget ? { ...widget, id: `sample-${type}`, type } : sampleWidget(type, dashboard, newContent(type, sensor, line))}
              dashboard={dashboard}
              name={`${PHONE_KIND[type].label}の見本`}
              height={220}
              wide={false}
              onOpen={() => void choose(type)}
            />
          </div>
        </section>
      ))}
    </Screen>
  );
}
