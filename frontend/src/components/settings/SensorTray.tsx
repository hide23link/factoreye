/**
 * 設定 › センサーの下の棚。新しいセンサー、付ける札、単位、名前の語（絞り込み）を並べる。
 * 語の一覧は、ダッシュボードの部品の棚と同じものを使う（lib/sensor-words.ts）。
 *
 * 【誰が使うか】SensorSettingsPanel。【引数（props）】word = 絞り込みに使っている語、onWord = 変えたとき。
 */
import { useState } from "react";

import { addWord, loadWordFilter, removeWord, saveWordFilter, type WordFilterState } from "../../lib/sensor-words";
import { UNIT_PRESETS } from "../../lib/units";
import { Chip } from "../grab/Chip";
import { useTextPopup } from "../grab/TextPopup";
import { Tray, TrayRow } from "../grab/Tray";

const NEW_SENSORS = [
  { id: "measure", label: "新しい計測値", hint: "温度・圧力・振動など" },
  { id: "count", label: "新しい生産数", hint: "できた個数を数える" },
  { id: "state", label: "新しい稼働", hint: "動いている=1、止まっている=0" },
];

const TAGS = [
  { id: "upper", label: "上限" },
  { id: "lower", label: "下限" },
  { id: "dead", label: "不感帯" },
  { id: "rest", label: "休ませる" },
];

function WordRow({ word, onWord }: { word: string | null; onWord: (word: string | null) => void }) {
  const [state, setState] = useState<WordFilterState>(loadWordFilter);
  const [message, setMessage] = useState("");
  const { ask, popup } = useTextPopup();
  const keep = (next: WordFilterState) => {
    setState(next);
    saveWordFilter(next);
  };
  const remove = (target: string) => {
    keep(removeWord(state, target));
    if (word === target) onWord(null);
  };
  const add = (text: string) => {
    const result = addWord(state.words, text);
    setMessage(result.ok ? "" : result.message);
    if (result.ok) keep({ ...state, words: result.words });
  };
  return (
    <TrayRow title="語">
      {state.words.map((item) => (
        <Chip key={item} payload={{ kind: "word", id: item, label: item }} sub={word === item ? "✓ 絞り込み中" : undefined} onTap={() => onWord(word === item ? null : item)} onRemove={() => remove(item)} />
      ))}
      <button type="button" onClick={(e) => ask({ label: "よく使う語", value: "", point: { x: e.clientX, y: e.clientY }, onDone: add })} className="min-h-10 shrink-0 rounded-xl border border-dashed border-gray-400 px-3 text-sm">
        ＋ 語を足す
      </button>
      {message && <span role="alert" className="shrink-0 text-xs text-red-600">{message}</span>}
      {popup}
    </TrayRow>
  );
}

export function SensorTray({ word, onWord }: { word: string | null; onWord: (word: string | null) => void }) {
  return (
    <Tray label="センサーの棚">
      <TrayRow title="追加">
        {NEW_SENSORS.map((item) => (
          <Chip key={item.id} payload={{ kind: "new-sensor", id: item.id, label: item.label }} sub={item.hint} />
        ))}
      </TrayRow>
      <TrayRow title="札">
        {TAGS.map((item) => (
          <Chip key={item.id} payload={{ kind: "sensor-tag", id: item.id, label: item.label }} />
        ))}
      </TrayRow>
      <TrayRow title="単位">
        {UNIT_PRESETS.map((preset) => (
          <Chip key={preset.value} payload={{ kind: "unit", id: preset.value, label: preset.value }} sub={preset.hint} />
        ))}
        <Chip payload={{ kind: "unit", id: "", label: "その他の単位" }} />
      </TrayRow>
      <WordRow word={word} onWord={onWord} />
    </Tray>
  );
}
