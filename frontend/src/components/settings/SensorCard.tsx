/**
 * センサー 1 件の札。今の値、直近 1 時間、しきい値の帯（丸いつまみで直す）、付いている札（しきい値・不感帯・休み中）。
 *
 * 操作: 名前の帯を押すと名前を直し、下へ運ぶと削除（確認あり）。棚の「上限」「下限」「不感帯」「休ませる」「単位」の札を置くと付く。
 * 付いている札は、押すと数字を入力、外へ出すと外れる。「詳しく」で 24 時間の推移と受信キーを開く。
 * 直した項目は、その場で保存する（useSensorEdit）。
 *
 * 【誰が使うか】SensorSettingsPanel。
 * 【引数（props）】sensor・live = 受信の状態・now = 今の時刻、selected = 詳しい表示を開いている、onToggle = 開け閉め、onDeleted = 削除した後片付け。
 */
import { useState } from "react";

import { useDownsampledReadings } from "../../hooks/queries";
import { betweenNeighbors, parseNumber } from "../../lib/grab/numbers";
import type { Payload } from "../../lib/grab/targets";
import { useDropTarget } from "../../lib/grab/use-drop-target";
import { formatAge } from "../../lib/overview";
import { SENSOR_KIND_LABEL, guessSensorKind } from "../../lib/sensor-kind";
import { formatLiveValue, hourRange, sensorStatus, sparkSegments, type SensorLive, type SensorStatus } from "../../lib/sensor-list";
import { thresholdZones } from "../../lib/threshold-zones";
import type { Sensor } from "../../types";
import { ConfirmDialog } from "../ConfirmDialog";
import { Chip } from "../grab/Chip";
import { Rail, type RailKnob, type RailTone } from "../grab/Rail";
import { useTextPopup } from "../grab/TextPopup";
import { pointOf } from "../line/tap-point";
import { LIMIT_KEYS, LIMIT_LABEL, addLimits, sensorScale, type LimitKey, type Scale } from "./sensor-scale";
import { SensorDetailPane } from "./SensorDetailPane";
import { useSensorEdit, type SensorChange } from "./useSensorEdit";

// 状態の文字と色（操作室の計器と同じ色づかい）
const STATUS_VIEW: Record<SensorStatus, { text: string; mark: string; color: string }> = {
  normal: { text: "正常", mark: "■", color: "var(--fe-ok)" },
  outside: { text: "しきい値の外", mark: "▲", color: "var(--fe-red)" },
  stopped: { text: "受信なし", mark: "●", color: "var(--fe-amb)" },
  never: { text: "未受信", mark: "○", color: "var(--fe-mut)" },
  disabled: { text: "無効", mark: "—", color: "var(--fe-mut)" },
};

const ZONE_TONE: Record<string, RailTone> = { normal: "ok", warning: "warn", critical: "bad" };
// 近いつまみの数字が重ならないように、寄せる向きを分ける
const CAPTION_ALIGN: Record<LimitKey, "left" | "right"> = {
  thresholdMinCritical: "left",
  thresholdMinWarning: "right",
  thresholdMaxWarning: "left",
  thresholdMaxCritical: "right",
};

/** 直近 1 時間の小さな折れ線（飾り。数字は隣に出ている）。受信が途切れた所は線を切って空ける */
function Sparkline({ segments, color }: { segments: ReadonlyArray<string>; color: string }) {
  return (
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" className="h-6 w-24" aria-hidden="true">
      {segments.map((points) => (
        <polyline key={points} points={points} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

/**
 * 直近 1 時間の折れ線と最低〜最高。札ごとに 1 時間分の区間データを取る（1 分ごと。表示している札だけ）。
 * 無効のセンサーと、まだ受信が無いセンサーは取らない。
 */
function LastHour({ sensor, live, now }: { sensor: Sensor; live: SensorLive; now: number }) {
  // 取得の範囲は分の区切りにそろえる（10 秒ごとに時刻が動いても、取り直すのは 1 分に 1 回）
  const minute = Math.floor(now / 60_000) * 60_000;
  const from = minute - 3_600_000;
  const fetchId = sensor.enabled && live.state !== "never" ? sensor.id : null;
  const { data } = useDownsampledReadings(fetchId, { from, to: minute }, 30, false);
  const buckets = data?.buckets ?? [];
  const range = hourRange(buckets);
  const status = sensorStatus(sensor, live);
  const color = status === "normal" ? "var(--fe-ink)" : STATUS_VIEW[status].color;
  return (
    <div className="flex items-center gap-2">
      <Sparkline segments={data ? sparkSegments(buckets, data.bucketSeconds, from, minute, 100, 24) : []} color={color} />
      <span className="text-xs text-gray-500">
        1時間の最低 — 最高 <span className="font-num text-gray-700">{range ? `${formatLiveValue(range.min)} — ${formatLiveValue(range.max)}` : "—"}</span>
      </span>
    </div>
  );
}

function CurrentValue({ sensor, live }: { sensor: Sensor; live: SensorLive }) {
  const stopped = live.state !== "receiving";
  // 今の値の色: 無効は灰、受信が止まっていれば橙、しきい値の外は赤・橙
  const color = !sensor.enabled ? "var(--fe-mut)" : stopped ? "var(--fe-amb)" : live.level === "critical" ? "var(--fe-red)" : live.level === "warning" ? "var(--fe-amb)" : undefined;
  return (
    <p>
      <span className="font-num text-2xl font-bold" style={{ color }}>
        {live.latest && !stopped ? formatLiveValue(live.latest.value) : "---"}
      </span>{" "}
      <span className="text-sm text-gray-500">{sensor.unit}</span>
      <span className="ml-2 text-xs text-gray-500">
        {SENSOR_KIND_LABEL[guessSensorKind(sensor)]} ・ 最後の受信 {live.ageMs === null ? "—" : formatAge(live.ageMs)}
      </span>
    </p>
  );
}

interface LimitsProps {
  sensor: Sensor;
  scale: Scale;
  needle: number | null;
  save: (change: SensorChange) => void;
}

function LimitRail({ sensor, scale, needle, save }: LimitsProps) {
  const values = LIMIT_KEYS.map((key) => sensor[key]);
  const knobs = LIMIT_KEYS.flatMap((key, i): RailKnob[] => {
    const value = sensor[key];
    if (value === null) return [];
    const tone = key.endsWith("Critical") ? "bad" : "warn";
    return [{ id: key, label: LIMIT_LABEL[key], caption: String(value), align: CAPTION_ALIGN[key], tone, value, ...betweenNeighbors(values, i), onChange: (next) => save({ [key]: next }) }];
  });
  const segments = thresholdZones(sensor)?.map((zone) => ({ from: zone.from ?? scale.min, to: zone.to ?? scale.max, tone: ZONE_TONE[zone.severity] }));
  return <Rail label="しきい値の帯" {...scale} knobs={knobs} segments={segments} needle={needle} marks={[{ value: scale.min }, { value: scale.max }]} />;
}

/** 外したままか（付け直されていれば、古い値に戻す操作は出さない） */
const isUnset = (sensor: Sensor, key: keyof SensorChange) =>
  key === "enabled" ? sensor.enabled : key === "thresholdDeadBand" ? sensor.thresholdDeadBand === 0 : sensor[key as LimitKey] === null;

/** 付いている札。押すと数字を直し、外へ出す（Delete キー）と外れる */
function Tags({ sensor, save }: LimitsProps) {
  const { ask, popup } = useTextPopup();
  // 直前に外した札。指が少しはみ出して外れたときに、その場で戻せるようにする
  const [removed, setRemoved] = useState<{ label: string; undo: SensorChange } | null>(null);
  // 数字として読めなかった入力
  const [badInput, setBadInput] = useState<string | null>(null);
  const forgetRemoved = (key: keyof SensorChange) => setRemoved((last) => (last && key in last.undo ? null : last));
  const edit = (label: string, value: number, key: LimitKey | "thresholdDeadBand") => ({
    onTap: (event: Parameters<typeof pointOf>[0]) =>
      ask({
        label,
        value: String(value),
        point: pointOf(event),
        inputMode: "decimal",
        onDone: (text) => {
          const typed = parseNumber(text);
          setBadInput(typeof typed === "number" ? null : text);
          if (typeof typed !== "number") return;
          forgetRemoved(key);
          save({ [key]: typed });
        },
      }),
  });
  const tag = (id: string, label: string, change: SensorChange, undo: SensorChange, rest: object = {}) => {
    const remove = () => {
      setRemoved({ label, undo });
      save(change);
    };
    return <Chip key={id} attached payload={{ kind: "sensor-limit", id: `${sensor.id}|${id}`, label }} onDragOut={remove} onRemove={remove} {...rest} />;
  };
  const limits = LIMIT_KEYS.flatMap((key) => {
    const value = sensor[key];
    return value === null ? [] : [tag(key, `${LIMIT_LABEL[key]} ${value}`, { [key]: null }, { [key]: value }, edit(LIMIT_LABEL[key], value, key))];
  });
  const dead = sensor.thresholdDeadBand;
  const empty = limits.length === 0 && dead === 0 && sensor.enabled;
  return (
    <div className="flex min-h-12 flex-wrap items-center gap-2 border-t border-dashed border-gray-300 pt-2">
      {limits}
      {dead > 0 && tag("dead", `不感帯 ${dead}`, { thresholdDeadBand: 0 }, { thresholdDeadBand: dead }, edit("不感帯", dead, "thresholdDeadBand"))}
      {!sensor.enabled && tag("rest", "休み中（無効）", { enabled: true }, { enabled: false })}
      {!sensor.enabled && (
        <button type="button" onClick={() => save({ enabled: true })} className="min-h-10 rounded border border-gray-300 px-3 text-sm">
          受信を再開
        </button>
      )}
      {badInput !== null && (
        <p role="alert" className="text-xs text-red-600">
          「{badInput}」は数字として読めません。前の値のままです。
        </p>
      )}
      {empty && <span className="text-xs text-gray-500">しきい値なし。棚の札をここへ</span>}
      {removed && Object.keys(removed.undo).every((key) => isUnset(sensor, key as keyof SensorChange)) && (
        <p role="status" className="flex items-center gap-2 text-xs text-gray-500">
          「{removed.label}」を外しました
          <button
            type="button"
            onClick={() => {
              save(removed.undo);
              setRemoved(null);
            }}
            className="min-h-10 rounded border border-gray-300 px-3 text-sm"
          >
            元に戻す
          </button>
        </p>
      )}
      {popup}
    </div>
  );
}

/** 棚の札を受け取る。置けないときは理由を返す */
function useTagDrop(sensor: Sensor, scale: Scale, value: number | null, save: (change: SensorChange) => void, askUnit: () => void) {
  const changeFor = (payload: Payload): SensorChange | string => {
    if (payload.kind === "unit") return { unit: payload.id };
    if (payload.id === "rest") return sensor.enabled ? { enabled: false } : "もう休んでいます";
    if (payload.id === "dead") return sensor.thresholdDeadBand > 0 ? "不感帯はもう付いています" : { thresholdDeadBand: Number(((scale.max - scale.min) * 0.02).toPrecision(2)) };
    const side = payload.id === "upper" ? "upper" : "lower";
    return addLimits(sensor, side, scale, value) ?? `${side === "upper" ? "上限" : "下限"}はもう付いています`;
  };
  return useDropTarget({
    accepts: (payload) => {
      if (payload.kind !== "sensor-tag" && payload.kind !== "unit") return false;
      const change = changeFor(payload);
      return typeof change === "string" ? change : true;
    },
    onDrop: (payload) => {
      // 単位の「その他」は、置いた先で文字を入力する
      if (payload.kind === "unit" && payload.id === "") return askUnit();
      const change = changeFor(payload);
      if (typeof change !== "string") save(change);
    },
  });
}

interface CardProps {
  sensor: Sensor;
  live: SensorLive;
  now: number;
  selected: boolean;
  onToggle: (sensorId: string) => void;
  onDeleted: (sensorId: string) => void;
}

export function SensorCard({ sensor, live, now, selected, onToggle, onDeleted }: CardProps) {
  const { save, remove, removing, error } = useSensorEdit(sensor, onDeleted);
  const [confirming, setConfirming] = useState(false);
  const { ask, popup } = useTextPopup();
  const value = live.state === "receiving" && live.latest ? live.latest.value : null;
  const scale = sensorScale(sensor, value);
  const status = STATUS_VIEW[sensorStatus(sensor, live)];
  const card = () => ({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
  const askUnit = () => ask({ label: "単位", value: sensor.unit, point: card(), onDone: (unit) => save({ unit: unit.slice(0, 20) }) });
  // 棚の札で単位を替えたとき、その場で戻せるように前の単位を覚える
  const [unitBefore, setUnitBefore] = useState<{ from: string; to: string } | null>(null);
  const saveTag = (change: SensorChange) => {
    if (change.unit !== undefined && change.unit !== sensor.unit) setUnitBefore({ from: sensor.unit, to: change.unit });
    save(change);
  };
  const drop = useTagDrop(sensor, scale, value, saveTag, askUnit);
  const props = { sensor, scale, needle: value, save };
  return (
    <article data-grab-own aria-label={sensor.name} {...drop.props} className={`flex min-w-0 flex-col gap-2 rounded-xl border bg-white p-3 ${selected ? "col-span-full border-blue-600" : "border-gray-200"} ${drop.className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Chip
          attached
          payload={{ kind: "my-sensor", id: sensor.id, label: sensor.name }}
          onTap={(event) => ask({ label: "センサーの名前", value: sensor.name, point: pointOf(event), onDone: (name) => save({ name }) })}
          onRemove={() => setConfirming(true)}
        />
        <span className="text-xs font-bold" style={{ color: status.color }}>
          {status.mark} {status.text}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CurrentValue sensor={sensor} live={live} />
        <button type="button" aria-expanded={selected} aria-label={`${sensor.name} を詳しく見る`} onClick={() => onToggle(sensor.id)} className="min-h-10 rounded border border-gray-300 px-3 text-sm">
          {selected ? "閉じる" : "詳しく"}
        </button>
      </div>
      {unitBefore && sensor.unit === unitBefore.to && (
        <p role="status" className="flex items-center gap-2 text-xs text-gray-500">
          単位を「{unitBefore.from}」から「{unitBefore.to}」に替えました
          <button
            type="button"
            onClick={() => {
              save({ unit: unitBefore.from });
              setUnitBefore(null);
            }}
            className="min-h-10 rounded border border-gray-300 px-3 text-sm"
          >
            元に戻す
          </button>
        </p>
      )}
      <LastHour sensor={sensor} live={live} now={now} />
      <LimitRail {...props} />
      <Tags {...props} />
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {selected && <SensorDetailPane sensor={sensor} ageMs={live.ageMs} onDelete={() => setConfirming(true)} />}
      {popup}
      {confirming && (
        <ConfirmDialog
          title="センサーを削除"
          message={`センサー「${sensor.name}」を削除しますか？測定値・アラーム履歴も完全に削除されます。元に戻せません。`}
          pending={removing}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            remove();
          }}
        />
      )}
    </article>
  );
}
