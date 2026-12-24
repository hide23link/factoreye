/**
 * 全体監視: 機器（機器の無いセンサーは 1 つずつ）を、危険・注意・受信なし・正常の順に並べる。押すと中のセンサーへ。
 * 状態の決め方は PC と同じ lib/overview.ts。下に配置図とアラームの記録への入口。
 *
 * 【誰が使うか】PhoneApp（下のメニューの「全体監視」）と PageView（場所の画面）。
 */
import { useAlarms, useLatestReadings, useSensors } from "../../hooks/queries";
import { useFloorPlanWidget } from "../../hooks/useFloorPlanWidget";
import { useNow } from "../../hooks/useNow";
import { buildStrips, countDevicesAndSensors, formatAge, formatSensorValue, type Strip, type StripState } from "../../lib/overview";
import { ErrorNotice } from "../ErrorNotice";
import { HealthBadge } from "../HealthBadge";
import { FloorPlanWidget } from "../widgets/FloorPlanWidget";
import { AlarmBanner } from "./AlarmBanner";
import { go } from "./nav";
import { SensorSub } from "./SensorSub";
import { Button, Head, Hint, Loading, Row, Say, Screen, Stack } from "./ui";
import { useActiveAlarmCounts } from "./useActiveAlarmCounts";
import { useSensorLives } from "./useSensorLives";

const BAYS: { state: StripState; title: string; color: string }[] = [
  { state: "critical", title: "■ 危険（すぐ見てください）", color: "text-red-600" },
  { state: "warning", title: "▲ 注意", color: "text-amber-600" },
  { state: "never", title: "受信なし（機器を確かめてください）", color: "text-gray-500" },
  { state: "normal", title: "● 正常", color: "text-green-600" },
];

function useStrips() {
  const sensors = useSensors();
  const latest = useLatestReadings();
  const active = useAlarms("active", 200);
  const acknowledged = useAlarms("acknowledged", 200);
  const now = useNow(10_000);
  const strips =
    sensors.data && latest.data ? buildStrips(sensors.data, latest.data.readings, [...(active.data?.alarms ?? []), ...(acknowledged.data?.alarms ?? [])], now) : undefined;
  const isError = (!sensors.data && sensors.isError) || (!latest.data && latest.isError);
  const retry = () => {
    void sensors.refetch();
    void latest.refetch();
  };
  return { strips, sensors: sensors.data, now, isError, retry };
}

/** 札の 1 行の下に出す、理由と値と最後の受信 */
function describeStrip(strip: Strip, now: number): string {
  // センサーが 1 つの札は、札の名前がセンサーの名前なので、値だけを出す
  const alone = strip.sensors.length === 1;
  const values = strip.sensors.slice(0, 4).map((item) => {
    const value = item.latest ? formatSensorValue(item.latest.value, item.sensor.unit) : `---${item.sensor.unit}`;
    return alone ? value : `${item.sensor.name} ${value}`;
  });
  const rest = strip.sensors.length - values.length;
  const age = strip.lastTime === null ? "" : `（${formatAge(now - strip.lastTime)}）`;
  const reason = alone ? strip.reason?.replace(`${strip.title} `, "") : strip.reason;
  return [reason, values.join(" / ") + (rest > 0 ? ` ほか ${rest}` : "") + age].filter(Boolean).join("・");
}

export function WatchPage() {
  const { strips, sensors, now, isError, retry } = useStrips();
  const { widget: floorPlan } = useFloorPlanWidget();
  const { critical, warning, loaded, isError: alarmError } = useActiveAlarmCounts();
  const sizes = countDevicesAndSensors(sensors ?? []);
  const header = (
    <>
      <h1 className="min-w-0 flex-1 text-base font-bold">全体監視</h1>
      <HealthBadge />
    </>
  );
  return (
    <Screen title="全体監視" header={header}>
      <AlarmBanner />
      {loaded && !alarmError && critical + warning === 0 && (
        <Say>{(strips ?? []).some((strip) => strip.state === "critical" || strip.state === "warning") ? "まだ確認していないアラームはありません。" : "出ているアラームはありません。"}</Say>
      )}
      {isError && <ErrorNotice message="機器の様子を取得できませんでした。" onRetry={retry} />}
      {!strips && !isError && <Loading />}
      {strips?.length === 0 && (
        <Stack>
          <Say>センサーがまだありません。「使い方」から、最初のセンサーを登録してください。</Say>
        </Stack>
      )}
      {strips && strips.length > 0 && (
        <Hint>
          機器・場所 {sizes.devices}{"\u3000"}センサー {sizes.sensors}
        </Hint>
      )}
      {BAYS.map((bay) => {
        const inBay = (strips ?? []).filter((strip) => strip.state === bay.state);
        if (inBay.length === 0) return null;
        return (
          <section key={bay.state} aria-label={bay.title}>
            <Head className={bay.color}>
              {bay.title}{"\u3000"}{inBay.length}
            </Head>
            <Stack>
              {inBay.map((strip) => (
                <Row key={strip.key} title={strip.title} sub={describeStrip(strip, now)} onClick={() => go({ name: "place", placeKey: strip.key })} />
              ))}
            </Stack>
          </section>
        );
      })}
      {floorPlan && (
        <section aria-label="工場の図">
          <Head>工場の図</Head>
          <div className="min-h-[320px] rounded-lg border border-gray-200 bg-white p-2">
            <FloorPlanWidget key={floorPlan.id} widget={floorPlan} />
          </div>
        </section>
      )}
      <Stack className="mt-3">
        <Button onClick={() => go({ name: "alarms" })}>アラームの記録を見る ›</Button>
      </Stack>
    </Screen>
  );
}

export function PlacePage({ placeKey }: { placeKey: string }) {
  const { strips } = useStrips();
  const { liveOf } = useSensorLives();
  const strip = strips?.find((one) => one.key === placeKey);
  if (!strip) return <Screen title="場所">{strips ? <Say>この場所はありません。</Say> : <Loading />}</Screen>;
  return (
    <Screen title={strip.title}>
      <Say>センサーを押すと、設定やグラフを開けます。</Say>
      <Stack>
        {strip.sensors.map(({ sensor }) => (
          <Row key={sensor.id} title={sensor.name} sub={<SensorSub sensor={sensor} live={liveOf(sensor)} />} onClick={() => go({ name: "sensor", id: sensor.id })} />
        ))}
      </Stack>
      <Stack>
        <Button onClick={() => go({ name: "alarms" })}>アラームを確認する</Button>
      </Stack>
    </Screen>
  );
}
