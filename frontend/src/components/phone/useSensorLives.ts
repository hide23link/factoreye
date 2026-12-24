/**
 * センサーの一覧と、それぞれの受信の状態（今の値・最後の受信）。
 *
 * 【誰が使うか】スマホのセンサーを選ぶ・見る画面。
 */
import { useLatestReadings, useSensors } from "../../hooks/queries";
import { useNow } from "../../hooks/useNow";
import { sensorLive, type SensorLive } from "../../lib/sensor-list";
import type { Sensor } from "../../types";

export function useSensorLives() {
  const sensors = useSensors();
  const { data: latest } = useLatestReadings();
  const now = useNow(10_000);
  const bySensor = new Map((latest?.readings ?? []).map((reading) => [reading.sensorId, reading]));
  const liveOf = (sensor: Sensor): SensorLive => sensorLive(sensor, bySensor.get(sensor.id), now);
  return { sensors: sensors.data, isError: sensors.isError, refetch: sensors.refetch, liveOf };
}
