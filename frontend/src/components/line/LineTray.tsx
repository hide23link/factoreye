/**
 * 「ラインの設定」の窓の下の棚。増やすものの札と、号機に置くセンサーの札を並べる。
 *
 * 【誰が使うか】LineSettingsDialog.tsx。
 * 【引数（props）】sensors = センサー（読み込み中は undefined）。
 */
import { useState } from "react";

import { matchesQuery } from "../../lib/sensor-list";
import type { LineItem, Sensor } from "../../types";
import { Chip } from "../grab/Chip";
import { Tray, TrayRow } from "../grab/Tray";

const PARTS = [
  { kind: "new-line", label: "新しいライン" },
  { kind: "copy-line", label: "ラインを複製" },
  { kind: "new-stage", label: "新しい工程" },
  { kind: "new-station", label: "新しい号機" },
  { kind: "new-shift", label: "新しい直" },
  { kind: "new-break", label: "休憩" },
];

const ITEMS: { kind: LineItem["kind"]; label: string }[] = [
  { kind: "value", label: "測定値（温度・圧力など）" },
  { kind: "run", label: "運転信号（動いている＝1）" },
  { kind: "alarm", label: "異常コード（正常＝0）" },
];

export function LineTray({ sensors }: { sensors: Sensor[] | undefined }) {
  const [query, setQuery] = useState("");
  return (
    <Tray label="ラインの棚">
      <TrayRow title="追加">
        {PARTS.map((part) => (
          <Chip key={part.kind} payload={{ kind: part.kind, id: "tray", label: part.label }} />
        ))}
        <Chip payload={{ kind: "flag", id: "tray", label: "⚑ 出口の札" }} />
      </TrayRow>
      <TrayRow title="項目">
        {ITEMS.map((item) => (
          <Chip key={item.kind} payload={{ kind: "new-item", id: item.kind, label: item.label }} />
        ))}
      </TrayRow>
      <TrayRow title="センサー">
        <input type="search" aria-label="棚のセンサーをさがす" placeholder="さがす" value={query} onChange={(e) => setQuery(e.target.value)} className="min-h-10 w-28 shrink-0 rounded-lg border border-gray-300 bg-white px-2 text-sm" />
        {sensors === undefined && <span className="text-xs text-gray-500">読み込み中...</span>}
        {sensors?.filter((sensor) => matchesQuery(sensor, query)).map((sensor) => <Chip key={sensor.id} payload={{ kind: "sensor", id: sensor.id, label: sensor.name }} sub={sensor.unit} />)}
      </TrayRow>
    </Tray>
  );
}
