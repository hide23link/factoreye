/**
 * センサーの行の下に出す「今の値と状態」（状態は色つき）。
 *
 * 【誰が使うか】センサーを選ぶ画面と、センサーの一覧。
 */
import type { SensorLive } from "../../lib/sensor-list";
import type { Sensor } from "../../types";
import { statusOf, valueText } from "./sensor-status";

export function SensorSub({ sensor, live }: { sensor: Sensor; live: SensorLive }) {
  const status = statusOf(sensor, live);
  return (
    <>
      今 {valueText(sensor, live)}
      {"\u3000"}
      <b className={status.color}>{status.label}</b>
    </>
  );
}
