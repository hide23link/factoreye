/**
 * 下の棚のセンサーの行: 「さがす」・要注意だけ・名前の語・一覧、と、当てはまるセンサーの札。
 * センサーが多いときは、先頭の SHOWN_LIMIT 個まで出す（残りは、さがすか一覧の窓で）。
 *
 * 【誰が使うか】DashboardTray。
 * 【引数（props）】suited=先頭に並べるセンサーの種類（選んだ部品に向くもの。無ければ null）、children=行の後ろに足す札（ライン）。
 */
import { useMemo, useState, type ReactNode } from "react";

import { useSensors } from "../../../hooks/queries";
import { useAlertLevels } from "../../../hooks/useAlertLevels";
import { useInView } from "../../../hooks/useInView";
import { useSensorSnapshot } from "../../../hooks/useSensorSnapshot";
import { useWordFilter } from "../../../hooks/useWordFilter";
import { guessSensorKind, type SensorKind } from "../../../lib/sensor-kind";
import { matchesQuery, matchesWord } from "../../../lib/sensor-groups";
import { addWord, defaultWordFilter, removeWord } from "../../../lib/sensor-words";
import { TRAY_KIND } from "../../../lib/tray-payload";
import { useEditorStore } from "../../../store/useEditorStore";
import type { Sensor } from "../../../types";
import { Chip } from "../../grab/Chip";
import { useTextPopup } from "../../grab/TextPopup";
import { TrayRow } from "../../grab/Tray";

export const SHOWN_LIMIT = 40;

const PILL = "min-h-[2.625rem] shrink-0 whitespace-nowrap rounded-xl border px-3 text-sm font-semibold";
const pill = (on: boolean) => `${PILL} ${on ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 bg-white"}`;

/** 札の補足に、今の値を出す。値の取得は、画面に見えている札だけ */
function SensorChip({ sensor }: { sensor: Sensor }) {
  const { ref, inView } = useInView<HTMLSpanElement>();
  const { kind, shown, dotClass } = useSensorSnapshot(sensor, inView);
  return (
    <span ref={ref} className="inline-flex shrink-0">
      <Chip
        payload={{ kind: TRAY_KIND.sensor, id: sensor.id, label: sensor.name }}
        icon={<i aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClass}`} />}
        sub={`${shown}${kind !== "state" ? sensor.unit : ""}`}
      />
    </span>
  );
}

export function SensorChips({ suited, children }: { suited: SensorKind | null; children?: ReactNode }) {
  const { data: sensors } = useSensors();
  const alertLevels = useAlertLevels();
  const [wordFilter, changeWordFilter] = useWordFilter();
  const [query, setQuery] = useState("");
  const [alertOnly, setAlertOnly] = useState(false);
  const { ask, popup } = useTextPopup();
  const shelfOpen = useEditorStore((s) => s.shelfOpen);

  const matched = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const found = (sensors ?? []).filter(
      (s) => (!alertOnly || alertLevels.has(s.id)) && matchesWord(s, wordFilter.selected) && matchesQuery(s, needle),
    );
    // 向いている種類を先に（並びはそれ以外そのまま）
    return suited ? [...found].sort((a, b) => Number(guessSensorKind(b) === suited) - Number(guessSensorKind(a) === suited)) : found;
  }, [sensors, alertOnly, alertLevels, wordFilter.selected, query, suited]);

  const askAt = (element: Element, label: string, value: string, onDone: (text: string) => void) => {
    const box = element.getBoundingClientRect();
    ask({ label, value, point: { x: box.left + box.width / 2, y: box.top }, onDone });
  };
  const addTypedWord = (text: string) => {
    const result = addWord(wordFilter.words, text);
    if (result.ok) changeWordFilter({ ...wordFilter, words: result.words });
    else useEditorStore.getState().showToast(result.message);
  };

  return (
    <TrayRow title="センサー">
      <button type="button" aria-pressed={shelfOpen} onClick={() => useEditorStore.getState().setShelfOpen(!shelfOpen)} className={pill(shelfOpen)}>
        ☰ 一覧
      </button>
      {query ? (
        <button type="button" onClick={() => setQuery("")} className={pill(true)}>
          🔍 {query}（押すと解除）
        </button>
      ) : (
        <button type="button" onClick={(event) => askAt(event.currentTarget, "さがす（名前・機器・キー）", "", setQuery)} className={pill(false)}>
          🔍 さがす
        </button>
      )}
      <button type="button" aria-pressed={alertOnly} onClick={() => setAlertOnly(!alertOnly)} className={pill(alertOnly)}>
        要注意だけ
      </button>
      {wordFilter.words.map((word) => (
        <Chip
          key={word}
          payload={{ kind: TRAY_KIND.word, id: word, label: word }}
          sub={wordFilter.selected === word ? "絞り込み中" : "語"}
          onTap={() => changeWordFilter({ ...wordFilter, selected: wordFilter.selected === word ? null : word })}
          onRemove={() => changeWordFilter(removeWord(wordFilter, word))}
        />
      ))}
      <button type="button" onClick={(event) => askAt(event.currentTarget, "よく使う語", "", addTypedWord)} className={pill(false)}>
        ＋語
      </button>
      {wordFilter.words.length === 0 && (
        <button type="button" onClick={() => changeWordFilter(defaultWordFilter())} className={pill(false)}>
          語を初期に戻す
        </button>
      )}
      {matched.slice(0, SHOWN_LIMIT).map((sensor) => (
        <SensorChip key={sensor.id} sensor={sensor} />
      ))}
      {matched.length > SHOWN_LIMIT && <span className="shrink-0 text-xs text-gray-500">ほか {matched.length - SHOWN_LIMIT} 個（さがすか一覧で）</span>}
      {sensors && matched.length === 0 && (
        <span className="shrink-0 text-sm text-gray-500">{sensors.length === 0 ? "センサーがまだありません" : "該当するセンサーがありません"}</span>
      )}
      {children}
      {popup}
    </TrayRow>
  );
}
