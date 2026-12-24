/**
 * 一本の帯に、丸いつまみ（しきい値・始業と終業）と、動かせる帯（勤務時間・休憩・グラフの期間）を載せる。
 *
 * 操作: つまみを横に動かす／押すと数字入力／矢印キー。帯は、横に動かすと幅を保って移り、
 * onRemove があれば上下へ大きく引くか Delete で外れる。値は、離したときに onChange で渡す。
 *
 * 【誰が使うか】しきい値（センサー）、基準と停止の秒数、直の時間（ライン）、期間（ダッシュボード）。
 * 【引数（props）】label=帯の名前、min・max・step=目盛り、knobs=つまみ、bars=動かせる帯、
 * segments=色の帯、marks=下の目盛りの文字、needle=今の値、format=値の表示。
 * つまみの min・max は、隣のつまみを越えないための限り（lib/grab/numbers の betweenNeighbors）。
 */
import { useRef, useState, type KeyboardEvent, type RefObject } from "react";

import { useElementSize } from "../../hooks/useElementSize";
import { clamp, parseNumber, snap } from "../../lib/grab/numbers";
import type { Point } from "../../lib/grab/pointer";
import { useKnobDrag } from "../../lib/grab/use-knob-drag";
import { useTextPopup, type TextQuestion } from "./TextPopup";

export type RailTone = "normal" | "ok" | "warn" | "bad" | "off";

export interface RailKnob {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  tone?: RailTone;
  /** つまみの上の文字（省くと「名前 値」。null は出さない） */
  caption?: string | null;
  /** 上の文字を寄せる向き（近いつまみの文字が重ならないように。inside は帯の端にはみ出さない側） */
  align?: "left" | "right" | "inside";
  /** 数字の入力欄の読み方（時刻など）。省くと数字 */
  parse?: (text: string) => number | null | undefined;
  /** 数字の入力欄に、初めに入れる文字 */
  toInput?: (value: number) => string;
}

export interface RailBar {
  id: string;
  label: string;
  from: number;
  to: number;
  onChange: (from: number, to: number) => void;
  onRemove?: () => void;
  tone?: RailTone;
  /** 文字を左に寄せる（上に別の帯が重なるとき） */
  labelStart?: boolean;
}

export interface RailProps {
  label: string;
  min: number;
  max: number;
  step: number;
  knobs?: RailKnob[];
  bars?: RailBar[];
  segments?: { from: number; to: number; tone: RailTone }[];
  marks?: { value: number; text?: string }[];
  needle?: number | null;
  format?: (value: number) => string;
}

const FILL: Record<RailTone, string> = { normal: "bg-blue-600", ok: "bg-green-600", warn: "bg-amber-500", bad: "bg-red-600", off: "bg-gray-400" };
const BORDER: Record<RailTone, string> = { normal: "border-blue-600", ok: "border-green-600", warn: "border-amber-500", bad: "border-red-600", off: "border-gray-400" };
const REMOVE_DISTANCE = 60;
/** つまみの直径（px） */
const KNOB_SIZE = 42;
/** この幅（帯に対する %）より近いつまみは、指でつかめないので下の段に置く */
const NEAR_PERCENT = 14;

/** 下の段に置くつまみ。左から見て、上の段の直前のつまみに近いもの */
function loweredKnobs(rail: RailProps): Set<string> {
  const lowered = new Set<string>();
  // 動かせる帯の両端のつまみ（期間・勤務時間）は、いつも同じ段に置く
  if (rail.bars?.length) return lowered;
  let upper = -Infinity;
  for (const knob of [...(rail.knobs ?? [])].sort((a, b) => a.value - b.value)) {
    const at = percent(knob.value, rail.min, rail.max);
    if (at - upper < NEAR_PERCENT) lowered.add(knob.id);
    else upper = at;
  }
  return lowered;
}

/**
 * 動かせる帯の両端のつまみが重なるときに、左右へずらす量（px）。帯が短いと「始まり」が「終わり」の下に隠れて、つかめないため。
 */
function knobShifts(rail: RailProps, trackWidth: number): Map<string, number> {
  const [first, last] = [...(rail.knobs ?? [])].sort((a, b) => a.value - b.value);
  if (!rail.bars?.length || rail.knobs?.length !== 2 || trackWidth === 0) return new Map();
  const distance = ((percent(last.value, rail.min, rail.max) - percent(first.value, rail.min, rail.max)) / 100) * trackWidth;
  const missing = Math.max(0, KNOB_SIZE - distance);
  return new Map([[first.id, -missing / 2], [last.id, missing / 2]]);
}

/** 帯の上の位置（左端からの %） */
function percent(value: number, min: number, max: number): number {
  return clamp(((value - min) / (max - min)) * 100, 0, 100);
}

/** 指の位置の値 */
function valueAt(point: Point, track: HTMLDivElement, min: number, max: number): number {
  const box = track.getBoundingClientRect();
  return min + ((point.x - box.left) / (box.width || 1)) * (max - min);
}

const KEY_STEPS: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 };

interface PartProps {
  rail: RailProps;
  track: RefObject<HTMLDivElement>;
  format: (value: number) => string;
}

function Knob({ knob, rail, track, format, ask, lowered, shift }: PartProps & { knob: RailKnob; ask: (question: TextQuestion) => void; lowered: boolean; shift: number }) {
  const [draft, setDraft] = useState<number | null>(null);
  const low = Math.max(rail.min, knob.min ?? -Infinity);
  const high = Math.min(rail.max, knob.max ?? Infinity);
  const shown = draft ?? knob.value;
  const fit = (value: number) => clamp(snap(value, rail.step), low, high);
  const commit = (value: number) => {
    if (value !== knob.value) knob.onChange(value);
  };
  const type = (point: Point) =>
    ask({
      label: knob.label,
      value: knob.toInput ? knob.toInput(knob.value) : String(knob.value),
      point,
      inputMode: knob.parse ? "text" : "decimal",
      // 手で打った値は、帯の目盛りの外でもよい（隣のつまみは越えない）
      onDone: (text) => {
        const typed = (knob.parse ?? parseNumber)(text);
        if (typeof typed === "number") commit(clamp(typed, knob.min, knob.max));
      },
    });
  const at = (point: Point) => (track.current ? fit(valueAt({ x: point.x - shift, y: point.y }, track.current, rail.min, rail.max)) : knob.value);
  const drag = useKnobDrag({
    onMove: (point) => setDraft(at(point)),
    onEnd: (point) => {
      setDraft(null);
      commit(at(point));
    },
    onTap: type,
    onCancel: () => setDraft(null),
  });
  const onKeyDown = (event: KeyboardEvent) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (event.key in KEY_STEPS) commit(fit(knob.value + KEY_STEPS[event.key] * rail.step));
    else if (event.key === "Enter" || event.key === " ") type({ x: box.left, y: box.top });
    else return;
    event.preventDefault();
  };
  const left = `${percent(shown, rail.min, rail.max)}%`;
  const inward = percent(shown, rail.min, rail.max) > 50 ? "-translate-x-full" : "";
  const captionShift = { left: "-translate-x-[82%]", right: "-translate-x-[18%]", inside: inward, center: "-translate-x-1/2" }[knob.align ?? "center"];
  return (
    <>
      {knob.caption !== null && (
        <span aria-hidden="true" className={`absolute whitespace-nowrap text-sm font-bold ${lowered ? "top-[5.75rem]" : "-top-1"} ${captionShift}`} style={{ left }}>
          {knob.caption ?? `${knob.label} ${format(shown)}`}
        </span>
      )}
      <div
        {...drag}
        role="slider"
        tabIndex={0}
        aria-label={knob.label}
        aria-valuemin={low}
        aria-valuemax={high}
        aria-valuenow={shown}
        aria-valuetext={format(shown)}
        onKeyDown={onKeyDown}
        className={`absolute ${lowered ? "top-[3.25rem]" : "top-4"} -ml-[21px] h-[42px] w-[42px] cursor-grab touch-none select-none rounded-full border-4 bg-white shadow ${BORDER[knob.tone ?? "normal"]}`}
        style={{ left: shift === 0 ? left : `calc(${left} + ${shift}px)`, WebkitTouchCallout: "none" }}
      />
    </>
  );
}

function Bar({ bar, rail, track, format }: PartProps & { bar: RailBar }) {
  const [draft, setDraft] = useState<number | null>(null);
  const startRef = useRef(0);
  const width = bar.to - bar.from;
  const from = draft ?? bar.from;
  const fit = (value: number) => clamp(snap(value, rail.step), rail.min, rail.max - width);
  const commit = (next: number) => {
    if (next !== bar.from) bar.onChange(next, snap(next + width, rail.step));
  };
  const moved = (point: Point) => (track.current ? fit(valueAt(point, track.current, rail.min, rail.max) - startRef.current) : bar.from);
  const farFromRail = (point: Point) => {
    const box = track.current?.getBoundingClientRect();
    return !!box && (point.y < box.top - REMOVE_DISTANCE || point.y > box.bottom + REMOVE_DISTANCE);
  };
  const drag = useKnobDrag({
    onMove: (point) => setDraft(moved(point)),
    onEnd: (point) => {
      setDraft(null);
      if (bar.onRemove && farFromRail(point)) bar.onRemove();
      else commit(moved(point));
    },
    onCancel: () => setDraft(null),
  });
  return (
    <div
      ref={drag.ref}
      onPointerDown={(event) => {
        // つかんだ所と帯の左端の差を覚えて、帯が指に飛びつかないようにする
        if (track.current) startRef.current = valueAt({ x: event.clientX, y: event.clientY }, track.current, rail.min, rail.max) - bar.from;
        drag.onPointerDown(event);
      }}
      role="slider"
      tabIndex={0}
      aria-label={bar.label}
      aria-valuemin={rail.min}
      aria-valuemax={rail.max - width}
      aria-valuenow={from}
      aria-valuetext={`${format(from)}〜${format(from + width)}`}
      onKeyDown={(event) => {
        if (event.key in KEY_STEPS) commit(fit(bar.from + KEY_STEPS[event.key] * rail.step));
        else if (event.key === "Delete" && bar.onRemove) bar.onRemove();
        else return;
        event.preventDefault();
      }}
      className={`absolute top-5 flex h-9 cursor-grab touch-none select-none items-center ${bar.labelStart ? "justify-start pl-2" : "justify-center"} overflow-hidden whitespace-nowrap rounded-lg text-xs font-bold text-white ${FILL[bar.tone ?? "normal"]}`}
      style={{ left: `${percent(from, rail.min, rail.max)}%`, width: `${percent(from + width, rail.min, rail.max) - percent(from, rail.min, rail.max)}%` }}
    >
      {bar.label}
    </div>
  );
}

export function Rail(rail: RailProps) {
  const track = useRef<HTMLDivElement>(null);
  const format = rail.format ?? String;
  const { ask, popup } = useTextPopup();
  const lowered = loweredKnobs(rail);
  const { width } = useElementSize(track);
  const shifts = knobShifts(rail, width);
  const span = (from: number, to: number) => ({
    left: `${percent(from, rail.min, rail.max)}%`,
    width: `${Math.max(0, percent(to, rail.min, rail.max) - percent(from, rail.min, rail.max))}%`,
  });
  return (
    <div role="group" aria-label={rail.label} className="px-6">
      <div ref={track} className={`relative ${lowered.size > 0 ? "h-[8.25rem]" : "h-[4.625rem]"}`}>
        <div className="absolute inset-x-0 top-8 h-3 rounded-full bg-gray-200" />
        {rail.segments?.map((segment, index) => (
          <div key={index} className={`absolute top-8 h-3 rounded-full ${FILL[segment.tone]}`} style={span(segment.from, segment.to)} />
        ))}
        {rail.needle != null && <div className="absolute top-[26px] h-6 w-[3px] -translate-x-1/2 bg-gray-900" style={{ left: `${percent(rail.needle, rail.min, rail.max)}%` }} />}
        {rail.bars?.map((bar) => <Bar key={bar.id} bar={bar} rail={rail} track={track} format={format} />)}
        {rail.knobs?.map((knob) => <Knob key={knob.id} knob={knob} rail={rail} track={track} format={format} ask={ask} lowered={lowered.has(knob.id)} shift={shifts.get(knob.id) ?? 0} />)}
        {rail.marks?.map((mark) => (
          <span key={mark.value} className="absolute -bottom-1 -translate-x-1/2 whitespace-nowrap text-xs text-gray-500" style={{ left: `${percent(mark.value, rail.min, rail.max)}%` }}>
            {mark.text ?? mark.value}
          </span>
        ))}
      </div>
      {popup}
    </div>
  );
}
