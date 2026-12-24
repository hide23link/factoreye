/**
 * 「ラインの設定」の窓の中の「速さ」。基準の間隔と停止とみなす秒数は、1 本の帯の上の 2 つのつまみ。
 * 許容幅・通信なし・1直の目標は数字の札。
 *
 * 【誰が使うか】LineSettingsDialog.tsx。
 * 【引数（props）】line = 下書きのライン、onChange = 直したラインを返す先。
 */
import { formatDuration, placeName, stopLimit } from "../../lib/line-definition";
import type { Line } from "../../types";
import { Dial } from "../grab/Dial";
import { Rail } from "../grab/Rail";

/** 実際に停止とみなす時間。号機ごとの基準で違うものは、号機の名前を付けて出す */
function stopText(line: Line): string {
  const own = Math.max(line.stopSeconds, line.baseSeconds * 2.5);
  const others = line.stages.flatMap((stage) => stage.stations.filter((s) => stopLimit(line, s) !== own).map((s) => `${placeName(stage, s)}は ${formatDuration(stopLimit(line, s))}`));
  return `実際の停止の判定: ${formatDuration(own)}${others.length > 0 ? `（${others.join("、")}）` : ""}。基準の間隔の 2.5 倍より短くしません。`;
}

export function SpeedPanel({ line, onChange }: { line: Line; onChange: (line: Line) => void }) {
  const set = (change: Partial<Line>) => onChange({ ...line, ...change });
  // つまみが端に張り付かないように、大きい方の値より少し広い目盛りにする
  const max = Math.max(60, Math.ceil((Math.max(line.baseSeconds, line.stopSeconds) * 1.25) / 10) * 10);
  return (
    <section aria-label="速さ" className="mt-3 rounded-xl border border-gray-200 p-2">
      <h3 className="text-sm font-bold text-gray-900">{line.name || "（名前なし）"} の速さ</h3>
      <Rail
        label="基準の間隔と停止とみなす秒数"
        min={0}
        max={max}
        step={0.5}
        segments={[
          { from: 0, to: line.baseSeconds, tone: "ok" },
          { from: line.baseSeconds, to: line.stopSeconds, tone: "warn" },
          { from: line.stopSeconds, to: max, tone: "bad" },
        ]}
        knobs={[
          { id: "base", label: "基準の間隔（秒/回）", caption: `基準 ${line.baseSeconds}秒`, align: "left", tone: "ok", value: line.baseSeconds, min: 0.1, max: 86400, onChange: (baseSeconds) => set({ baseSeconds }) },
          { id: "stop", label: "停止とみなす秒数", caption: `停止 ${line.stopSeconds}秒`, align: "right", tone: "bad", value: line.stopSeconds, min: 5, max: 86400, onChange: (v) => set({ stopSeconds: Math.round(v) }) },
        ]}
        marks={[0, 1, 2, 3, 4].map((n) => ({ value: (max / 4) * n }))}
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <Dial label="許容幅" unit="%" value={line.tolerancePercent} min={1} max={50} onChange={(v) => v !== null && set({ tolerancePercent: Math.round(v) })} />
        {/* 0 は「判定しない」。それ以外は 15 秒より短くしない */}
        <Dial label="通信なしとみなす秒数" unit="秒" value={line.offlineSeconds || null} min={0} max={3600} allowEmpty emptyText="判定しない" onChange={(v) => set({ offlineSeconds: v !== null && v > 0 ? Math.max(15, Math.round(v)) : 0 })} />
        <Dial label="1直の目標" unit="個" value={line.shiftTarget} min={1} max={10_000_000} step={10} allowEmpty emptyText="なし" onChange={(v) => set({ shiftTarget: v === null ? null : Math.round(v) })} />
      </div>
      <p className="mt-1 text-xs text-gray-500">{stopText(line)}</p>
    </section>
  );
}
