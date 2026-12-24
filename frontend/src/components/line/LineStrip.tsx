/**
 * 「ラインの設定」の窓の上に並ぶ、ラインの札。押すと選び、選んだ札をもう一度押すと名前を直せる。
 * 運ぶと並べ替え、下へ運ぶと削除。「新しいライン」「ラインを複製」の札を置くと増える。
 *
 * 【誰が使うか】LineSettingsDialog.tsx。
 * 【引数（props）】lines = 下書きのライン、selectedId = 選んでいるライン、onSelect = 選ぶ、onChange = 並びを返す先。
 */
import { useRef, type KeyboardEvent, type MouseEvent } from "react";

import { insertIndexAt, type Payload } from "../../lib/grab/targets";
import { useDropTarget } from "../../lib/grab/use-drop-target";
import { MAX_LINES, copyLine, moved, newLine } from "../../lib/line-definition";
import type { Line } from "../../types";
import { Chip } from "../grab/Chip";
import { useTextPopup } from "../grab/TextPopup";
import { movedTo } from "./line-edit";
import { pointOf } from "./tap-point";

interface StripProps {
  lines: Line[];
  selectedId: string | undefined;
  onSelect: (id: string | undefined) => void;
  onChange: (lines: Line[]) => void;
}

const FULL = `ラインは ${MAX_LINES} 本までです`;

export function LineStrip(props: StripProps) {
  const { lines, selectedId, onSelect, onChange } = props;
  const listRef = useRef<HTMLDivElement>(null);
  const full = lines.length >= MAX_LINES;
  const insert = (next: Line, at: number) => {
    onChange([...lines.slice(0, at), next, ...lines.slice(at)]);
    onSelect(next.id);
  };
  const drop = useDropTarget({
    accepts: (payload) => {
      if (payload.kind === "new-line") return full ? FULL : true;
      if (payload.kind === "copy-line") return full ? FULL : lines.some((l) => l.id === selectedId);
      return payload.kind === "line";
    },
    onDrop: (payload, { point }) => {
      const at = listRef.current ? insertIndexAt(listRef.current, point, payload.id) : lines.length;
      if (payload.kind === "line") return onChange(movedTo(lines, payload.id, at));
      if (payload.kind === "new-line") return insert(newLine(`ライン${lines.length + 1}`), lines.length);
      const index = lines.findIndex((l) => l.id === selectedId);
      insert(copyLine(lines[index]), index + 1);
    },
  });
  return (
    <div {...drop.props} role="group" aria-label="ライン" className={`rounded-xl p-1 ${drop.className}`}>
      <div ref={listRef} className="flex min-h-12 flex-wrap items-center gap-2">
        {lines.map((line) => (
          <LineChip key={line.id} line={line} full={full} onCopy={(payload) => payload.kind === "copy-line" && insert(copyLine(line), lines.indexOf(line) + 1)} {...props} />
        ))}
        {lines.length === 0 && <p className="text-sm text-gray-500">ラインがありません。下の「新しいライン」の札を、ここへ置いてください。</p>}
      </div>
    </div>
  );
}

/** 選んでいるラインが、一覧の隠れた所にあれば見える所まで送る（スマホは一覧が低い） */
const showSelected = (element: HTMLDivElement | null) => element?.scrollIntoView?.({ block: "nearest" });

function LineChip({ line, full, lines, selectedId, onSelect, onChange, onCopy }: StripProps & { line: Line; full: boolean; onCopy: (payload: Payload) => void }) {
  const selected = line.id === selectedId;
  const index = lines.indexOf(line);
  const { ask, popup } = useTextPopup();
  const tap = (event: MouseEvent | KeyboardEvent) => {
    if (!selected) return onSelect(line.id);
    ask({ label: "ラインの名前", value: line.name, point: pointOf(event), onDone: (name) => onChange(lines.map((l) => (l.id === line.id ? { ...l, name: name.slice(0, 40) } : l))) });
  };
  const remove = () => {
    const rest = lines.filter((l) => l.id !== line.id);
    onChange(rest);
    if (selected) onSelect(rest[Math.max(0, index - 1)]?.id);
  };
  // この札に「複製」を重ねたら、このラインを複製する
  const drop = useDropTarget({ accepts: (payload) => payload.kind === "copy-line" && (full ? FULL : true), onDrop: onCopy });
  return (
    <div data-grab-item={line.id} {...drop.props} ref={selected ? showSelected : undefined} className={`max-w-full rounded-xl ${drop.className}`}>
      <div aria-current={selected || undefined} className={selected ? "rounded-xl ring-4 ring-blue-600/40" : ""}>
        <Chip attached payload={{ kind: "line", id: line.id, label: line.name || "（名前なし）" }} sub={selected ? "選択中・押すと名前" : undefined} onTap={tap} onMove={(step) => onChange(moved(lines, index, step))} onRemove={remove} />
      </div>
      {popup}
    </div>
  );
}
