/**
 * センサーの管理パネル（設定 › センサー）。上に検索と絞り込み、機器ごとにまとめたセンサーの札（SensorCard）、下に棚（SensorTray）。
 * しきい値・名前・単位・有効/無効は、札とつまみで直す（直した分をその場で保存する）。
 *
 * 「＋センサーを追加」か、棚の「新しい○○」の札を置くと、新規登録の入力が開く（センサーが 0 件のときは最初から開く）。
 * 登録に成功すると「つなぎ方」の案内（SensorConnectGuide）を出す。
 * 機器が多いときは、最初の 3 機器だけ開き、「ほかの N 機器を開く」で残りを出す（検索・絞り込み中と、選んだセンサーの機器は常に出す）。
 * 札は一度に 50 件まで（「もっと見る」で 50 件ずつ）。
 *
 * 【誰が使うか】SettingsPage.tsx が、選んだタブのときだけ出す。引数（props）はない。
 */
import { useState } from "react";

import { useLatestReadings, useSensors } from "../../hooks/queries";
import { useNow } from "../../hooks/useNow";
import { useDropTarget } from "../../lib/grab/use-drop-target";
import { SENSOR_KIND_LABEL, guessSensorKind, type SensorKind } from "../../lib/sensor-kind";
import { filterCounts, groupByDevice, matchesFilter, matchesQuery, sensorLive, type ListFilter, type SensorGroup, type SensorLive } from "../../lib/sensor-list";
import { useUiStore } from "../../store/useUiStore";
import type { Sensor } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { SlideSwitch } from "../grab/SlideSwitch";
import { SensorAddForm } from "./SensorAddForm";
import { SensorCard } from "./SensorCard";
import { SensorConnectGuide } from "./SensorConnectGuide";
import { SensorTray } from "./SensorTray";

// 棚の「新しい○○」の札を置いたときの、単位の初期値
const START_UNIT: Record<string, string> = { measure: "°C", count: "個", state: "0/1" };

// 絞り込み（条件は lib/sensor-list.ts の matchesFilter）
const FILTERS: ReadonlyArray<{ value: ListFilter; label: string }> = [
  { value: "all", label: "すべて" },
  { value: "receiving", label: "受信中" },
  { value: "stopped", label: "止まっている" },
  { value: "outside", label: "しきい値の外" },
];

const KINDS: ReadonlyArray<{ value: SensorKind | "all"; label: string }> = [
  { value: "all", label: "全種類" },
  ...(Object.entries(SENSOR_KIND_LABEL) as [SensorKind, string][]).map(([value, label]) => ({ value, label })),
];

// 最初に開く機器の数（これより多いときは「ほかの N 機器を開く」）
const OPEN_DEVICE_COUNT = 3;
// 一度に出す札の数の上限。札ごとに 1 時間分のデータを取るので、取得の数を抑える
const CARD_LIMIT = 50;

/** 上から limit 件までにする（空になった機器は除く） */
function takeSensors(groups: SensorGroup[], limit: number): SensorGroup[] {
  let remaining = limit;
  return groups
    .map((group) => {
      const sensors = group.sensors.slice(0, Math.max(0, remaining));
      remaining -= sensors.length;
      return { ...group, sensors };
    })
    .filter((group) => group.sensors.length > 0);
}

const countSensors = (groups: SensorGroup[]) => groups.reduce((sum, group) => sum + group.sensors.length, 0);

/** 検索・語・状態・種類の絞り込みと、その値 */
function useSensorFilter() {
  const [query, setQuery] = useState("");
  const [word, setWord] = useState<string | null>(null);
  const [filter, setFilter] = useState<ListFilter>("all");
  const [kind, setKind] = useState<SensorKind | "all">("all");
  const search = [query, word ?? ""].join(" ");
  const matches = (sensor: Sensor, live: SensorLive | undefined) =>
    matchesQuery(sensor, search) && (kind === "all" || guessSensorKind(sensor) === kind) && (live ? matchesFilter(filter, sensor, live) : true);
  const narrowing = search.trim() !== "" || filter !== "all" || kind !== "all";
  return { query, setQuery, word, setWord, filter, setFilter, kind, setKind, search, matches, narrowing };
}

export function SensorSettingsPanel() {
  const { data: sensors, isLoading, isError, refetch } = useSensors();
  // 札の受信の状態（今の値・最後の受信）に使う、全センサーの最新の測定値（1 回の取得）
  const { data: latestData } = useLatestReadings();
  const now = useNow(10_000);
  const setView = useUiStore((s) => s.setView);
  const { query, setQuery, word, setWord, filter, setFilter, kind, setKind, search, matches, narrowing } = useSensorFilter();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAllDevices, setShowAllDevices] = useState(false);
  const [cardLimit, setCardLimit] = useState(CARD_LIMIT);
  // 追加の入力: null は閉じている。unit は単位の初期値
  const [adding, setAdding] = useState<{ unit: string } | null>(null);
  // 登録した直後のセンサー（つなぎ方の案内を出す）
  const [justCreated, setJustCreated] = useState<Sensor | null>(null);
  const drop = useDropTarget({
    accepts: (payload) => payload.kind === "new-sensor",
    onDrop: (payload) => setAdding({ unit: START_UNIT[payload.id] }),
  });

  const latestBySensor = new Map((latestData?.readings ?? []).map((reading) => [reading.sensorId, reading]));
  const lives = new Map((sensors ?? []).map((sensor) => [sensor.id, sensorLive(sensor, latestBySensor.get(sensor.id), now)]));
  const counts = filterCounts(sensors ?? [], lives, search);
  const groups = groupByDevice((sensors ?? []).filter((sensor) => matches(sensor, lives.get(sensor.id))));
  // 機器に属するセンサーがあるときだけ、機器ごとの見出しを出す（機器の無い SaaS 版などでは出さない）
  const showGroups = (sensors ?? []).some((sensor) => sensor.deviceId);
  // 最初の 3 機器だけ開く。検索・絞り込み中と、選んだセンサーの機器は、閉じない
  const shownGroups =
    showAllDevices || narrowing || !showGroups
      ? groups
      : groups.filter((group, index) => index < OPEN_DEVICE_COUNT || group.sensors.some((sensor) => sensor.id === selectedId));
  const hiddenDevices = groups.length - shownGroups.length;
  const limitedGroups = takeSensors(shownGroups, cardLimit);
  const hiddenCards = countSensors(shownGroups) - countSensors(limitedGroups);
  // センサーが 1 つも無いときは、最初から開く
  const addOpen = adding !== null || sensors?.length === 0;
  /** 絞り込みを変えたら、出す数を戻す */
  const changing =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      set(value);
      setCardLimit(CARD_LIMIT);
    };
  // 削除したセンサーの「つなぎ方」の案内は、閉じる（削除済みのセンサーを待ち続けないように）
  const forget = (id: string) => {
    setJustCreated((current) => (current?.id === id ? null : current));
    setSelectedId((current) => (current === id ? null : current));
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-2 text-lg font-bold text-gray-900">センサー</h2>
        <input
          type="search"
          aria-label="センサーを絞り込む"
          placeholder="名前・キー・機器で絞り込む"
          value={query}
          onChange={(event) => changing(setQuery)(event.target.value)}
          className="min-h-10 min-w-40 max-w-72 flex-1 rounded border border-gray-300 bg-white px-2 text-sm text-gray-900"
        />
        <span className="flex-1" />
        <button type="button" onClick={() => setView("wizard")} title="セットアップガイドで、センサーの登録からデータ送信までを順に進める" className="min-h-10 rounded border border-gray-300 bg-white px-3 text-xs text-gray-700 hover:bg-gray-100">
          つなぎ方
        </button>
        <button type="button" aria-expanded={addOpen} onClick={() => setAdding((current) => (current ? null : { unit: "°C" }))} className="min-h-10 rounded bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-700">
          ＋センサーを追加
        </button>
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="max-w-full overflow-x-auto">
          <SlideSwitch label="受信の状態" value={filter} options={FILTERS.map((item) => ({ value: item.value, label: `${item.label} ${counts[item.value]}` }))} onChange={changing(setFilter)} />
        </div>
        <div className="max-w-full overflow-x-auto">
          <SlideSwitch label="種類" value={kind} options={KINDS} onChange={changing(setKind)} />
        </div>
      </div>

      {/* 登録したあとに名前や受信キーを直したら、案内も今の値にする（古いキーを機器に書かせない） */}
      {justCreated && <SensorConnectGuide key={justCreated.id} sensor={sensors?.find((sensor) => sensor.id === justCreated.id) ?? justCreated} onClose={() => setJustCreated(null)} />}

      <div {...drop.props} role="group" aria-label="センサーの一覧" className={`rounded-xl ${drop.className}`}>
        {addOpen && (
          <SensorAddForm
            key={adding?.unit}
            startUnit={adding?.unit ?? "°C"}
            onCreated={(created) => {
              setJustCreated(created);
              setAdding(null);
            }}
          />
        )}
        {isLoading && <p className="text-sm text-gray-500">読み込み中...</p>}
        {!isLoading && !sensors && isError && <ErrorNotice message="センサーの一覧を取得できませんでした。" onRetry={() => void refetch()} />}
        {limitedGroups.map((group) => (
          <section key={group.key} aria-label={showGroups ? group.title : "センサー"} className="mb-3">
            {showGroups && (
              <h3 className="mb-1 text-xs font-bold text-gray-600">
                {group.title}
                {group.line ? ` · ${group.line}` : ""}
                <span className="ml-2 font-num font-normal">{group.sensors.length} センサー</span>
              </h3>
            )}
            <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[repeat(auto-fill,minmax(19rem,1fr))]">
              {group.sensors.map((sensor) => {
                const live = lives.get(sensor.id);
                if (!live) return null;
                return (
                  <SensorCard key={sensor.id} sensor={sensor} live={live} now={now} selected={sensor.id === selectedId} onToggle={(id) => setSelectedId((current) => (current === id ? null : id))} onDeleted={forget} />
                );
              })}
            </div>
          </section>
        ))}
        {sensors && sensors.length > 0 && groups.length === 0 && <p className="py-3 text-sm text-gray-500">該当するセンサーはありません。</p>}
        {sensors?.length === 0 && <p className="text-sm text-gray-500">まだセンサーが登録されていません。</p>}
        <div className="mb-2 flex flex-wrap justify-end gap-3 text-sm">
          {hiddenCards > 0 && (
            <button type="button" onClick={() => setCardLimit((limit) => limit + CARD_LIMIT)} className="min-h-10 text-blue-600 hover:underline">
              もっと見る（残り {hiddenCards} 件）
            </button>
          )}
          {hiddenDevices > 0 && (
            <button type="button" onClick={() => setShowAllDevices(true)} className="min-h-10 text-blue-600 hover:underline">
              ほかの {hiddenDevices} 機器を開く
            </button>
          )}
        </div>
      </div>
      <SensorTray word={word} onWord={changing(setWord)} />
    </div>
  );
}
