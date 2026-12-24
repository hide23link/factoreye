/**
 * センサーの札の中の「詳しい表示」。24 時間のグラフ、しきい値の帯、受信キー、つなぎ方、削除。
 *
 * 【誰が使うか】SensorCard。24 時間のグラフ（DetailChart）は、スマホのセンサーの画面も使う。
 * 【引数（props）】sensor = 選んだセンサー、ageMs = 最後の受信からの時間（未受信は null）、onDelete = 削除を頼む（確認は呼ぶ側）。
 */
import { useEffect, useState } from "react";

import { formatAge } from "../../lib/overview";
import { useCursorTimeStore } from "../../store/useCursorTimeStore";
import type { Sensor, Widget } from "../../types";
import { SensorGraphWidget } from "../widgets/SensorGraphWidget";
import { ConnectSnippets } from "./SensorConnectGuide";
import { ThresholdBar } from "./ThresholdBar";

/** 24 時間のグラフ。ダッシュボードと同じグラフの部品を、1 センサー・24 時間の設定で使う（枠が無いので ⚙ は出ない） */
export function DetailChart({ sensor }: { sensor: Sensor }) {
  const widget: Widget = {
    id: `detail-${sensor.id}`,
    dashboardId: "",
    sensorId: sensor.id,
    type: "SensorGraph",
    gridColumn: 1,
    gridRow: 1,
    gridWidth: 12,
    gridHeight: 8,
    // ダッシュボードの外なので、時間は同期しない（画面の URL や、ダッシュボードの期間を変えないように）
    config: { rangeHours: 24, thresholdMode: "line", legendPosition: "off", independentTime: true },
    createdAt: "",
    updatedAt: "",
  };
  // このグラフで動かしたカーソルは、全グラフ共有の時刻に入る。センサーを切り替えたとき・詳細を閉じたときに「今」へ戻す
  // （戻さないと、あとでダッシュボードを開いたとき、古い時刻でカーソルが固定されてしまう）
  useEffect(() => () => useCursorTimeStore.getState().reset(), [sensor.id]);
  return (
    <div className="h-64 rounded-sm border border-gray-200">
      <SensorGraphWidget key={sensor.id} widget={widget} />
    </div>
  );
}

/** クリップボードが使えない環境（http のページなど）では、コピーできなかったことを伝える（キーは画面に出ているので、選んでコピーできる） */
function IngestKey({ value }: { value: string }) {
  const [message, setMessage] = useState("📋 コピー");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("✔ コピーしました");
    } catch {
      setMessage("コピーできません。選んでコピーしてください");
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-xs text-gray-500">受信キー（Ingest Key）</span>
      <code className="min-w-0 break-all">{value}</code>
      <button type="button" onClick={() => void copy()} className="min-h-10 rounded border border-gray-300 px-2 text-xs">
        {message}
      </button>
    </div>
  );
}

export function SensorDetailPane({ sensor, ageMs, onDelete }: { sensor: Sensor; ageMs: number | null; onDelete: () => void }) {
  return (
    <section aria-label={`${sensor.name} の詳細`} className="flex min-w-0 flex-col gap-3 border-t border-gray-200 pt-2">
      <p className="text-xs text-gray-500">最後の受信: {ageMs === null ? "まだありません" : formatAge(ageMs)}</p>
      <DetailChart sensor={sensor} />
      <ThresholdBar sensor={sensor} />
      <IngestKey value={sensor.ingestKey} />
      <div>
        <h4 className="text-xs font-bold text-gray-500">つなぎ方</h4>
        <ConnectSnippets ingestKey={sensor.ingestKey} />
      </div>
      <button type="button" onClick={onDelete} className="min-h-10 self-end rounded border border-gray-300 px-3 text-sm text-red-600">
        このセンサーを削除
      </button>
    </section>
  );
}
