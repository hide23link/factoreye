/**
 * ラインモニターのライン全体図。左の機械（上流の地点）→コンベア→右の機械（下流の地点）を描き、
 * 上流を通った分の部品をコンベアに流す。部品の位置は見た目の目安で、実測ではない。
 *
 * 【誰が使うか】LineMonitorWidget.tsx。
 */
import { shortName, type LineState, type Point } from "../../lib/line-monitor";

/** 部品がコンベアを渡りきるまでの時間（見た目の目安） */
const TRAVEL_MS = 40_000;

interface Props {
  state: LineState;
  /** 上流の地点の名前（地点が 1 つなら null） */
  upstream: string | null;
  downstream: string;
  /** 上流の地点が通信なしか */
  upstreamLost: boolean;
  /** 上流の地点の通過が止まっているか */
  upstreamStopped: boolean;
  /** コンベアに流す部品の元（上流の通過の受信） */
  passes: Point[];
  now: number;
}

const OFFLINE = ["通信なし", "#64748b"];

export function LineDiagram({ state, upstream, upstreamLost, upstreamStopped, downstream, passes, now }: Props) {
  const halted = state === "stop" || state === "none" || state === "offline";
  const late = state === "slow" || state === "verySlow";
  const [word, fill] = state === "offline" ? OFFLINE : state === "none" ? ["受信なし", "#64748b"] : halted ? ["停止", "#c01d3b"] : late ? ["遅れ", "#b45309"] : ["運転中", "#0c7a39"];
  // 通信なしは、どの灯も点けない
  const lamp = state === "offline" ? -1 : halted ? 0 : late ? 1 : 2;
  // 上流は別に決める（下流だけが止まった・通信なしのときに、上流まで同じ表示にしない）
  const [upstreamWord, upstreamFill, upstreamLamp] = upstreamLost
    ? [...OFFLINE, -1]
    : upstreamStopped
      ? ["停止", "#c01d3b", 0]
      : halted
        ? ["運転中", "#0c7a39", 2]
        : [word, fill, lamp];
  return (
    <svg viewBox="0 0 1400 215" className="block w-full" role="img" aria-label={`ライン全体図（${word}）`}>
      <Machine x={70} width={280} lamp={upstream === null ? lamp : (upstreamLamp as number)} />
      <Machine x={1010} width={240} lamp={lamp} />
      {[14, 952].map((x) => (
        <path key={x} d={`M${x} 120h28v-11l20 19-20 19v-11h-28z`} fill="#1668d6" />
      ))}
      {[390, 492, 594, 696, 798, 900].map((x) => (
        <path key={x} d={`M${x} 160v42m-9 0h18`} stroke="#6b84a8" strokeWidth={6} />
      ))}
      <rect x={350} y={142} width={590} height={22} rx={11} fill="#c9d8ec" stroke="#6b84a8" strokeWidth={2} />
      <line x1={362} x2={928} y1={153} y2={153} stroke="#6b84a8" strokeWidth={8} strokeDasharray="3 17" strokeDashoffset={halted ? 0 : -Math.floor(now / 500) * 10} style={{ transition: "stroke-dashoffset 0.5s linear" }} />
      {!halted &&
        passes
          .filter((p) => now - p.time >= 0 && now - p.time < TRAVEL_MS)
          .map((p, index) => (
            <g key={`${p.time}-${index}`} style={{ transform: `translateX(${364 + ((now - p.time) / TRAVEL_MS) * 510}px)`, transition: "transform 0.5s linear" }}>
              <path d="M0 142v-14h9v-14h34v14h9v14z" fill="#8fa3bf" stroke="#475a78" strokeWidth={2} />
              <ellipse cx={26} cy={114} rx={17} ry={4} fill="#c3d0e2" stroke="#475a78" />
            </g>
          ))}
      {upstream !== null && <Tag x={362} y={62} name={upstream} word={upstreamWord as string} fill={upstreamFill as string} />}
      <Tag x={580} y={34} name="搬送コンベア" word={word} fill={fill} />
      <Tag x={1262} y={92} name={downstream} word={word} fill={fill} />
    </svg>
  );
}

/** 機械の箱と、上の 3 色灯（lamp = 点ける灯。0 赤、1 黄、2 緑、-1 なし） */
function Machine({ x, width, lamp }: { x: number; width: number; lamp: number }) {
  return (
    <g>
      <rect x={x} y={42} width={width} height={150} rx={8} fill="#f8fbff" stroke="#7f9bc0" strokeWidth={2} />
      <rect x={x + width * 0.14} y={66} width={width * 0.34} height={64} rx={4} fill="#5d82b4" stroke="#35588a" strokeWidth={3} />
      <rect x={x + width * 0.64} y={56} width={width * 0.28} height={126} rx={3} fill="#dbe8f8" stroke="#9db4d4" />
      <rect x={x} y={192} width={width} height={10} fill="#6b84a8" />
      <rect x={x + width - 34} y={30} width={6} height={12} fill="#6b84a8" />
      {["#dc2645", "#f59e0b", "#11a34a"].map((color, i) => (
        <rect key={color} x={x + width - 38} y={2 + i * 9.5} width={14} height={9} rx={2} fill={color} opacity={i === lamp ? 1 : 0.2} />
      ))}
    </g>
  );
}

/** 名前と状態の札。長い名前は、札の幅に収まるように省く */
function Tag({ x, y, name, word, fill }: { x: number; y: number; name: string; word: string; fill: string }) {
  return (
    <g fill="#fff" fontSize={15} fontWeight={700} textAnchor="middle">
      <rect x={x} y={y} width={132} height={46} rx={6} fill={fill} />
      <text x={x + 66} y={y + 19}>
        {shortName(name, 8)}
      </text>
      <text x={x + 66} y={y + 38}>
        {word}
      </text>
    </g>
  );
}
