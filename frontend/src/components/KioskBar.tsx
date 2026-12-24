/**
 * 壁掛け表示の下の棚。画面の下に重ねて出し、数秒操作がなければ自動で隠れる。
 * 表示期間・自動で切り替える間隔・切り替えに出す画面・前後の画面・「右へ引いて終える」。部品の並びと大きさは変えない。
 *
 * 【誰が使うか】DashboardView が、画面表示モード中に出す。
 * 【引数（props）】dashboardId = 今表示中のダッシュボード、onExit = モードを終える、onInteract = 操作があった合図（隠れるまでの時間を延ばす）。
 */
import { useDashboards } from "../hooks/queries";
import { useDashboardStep } from "../hooks/useDashboardStep";
import { maxRangeForBuild, PRESETS } from "../lib/timeRange";
import { KIOSK_CYCLES, useKioskStore } from "../store/useKioskStore";
import { useTimeRangeStore } from "../store/useTimeRangeStore";
import { ChoiceDial } from "./grab/Dial";
import { PullConfirm } from "./grab/PullConfirm";
import { Tray, TrayRow } from "./grab/Tray";

const PILL = "min-h-[2.625rem] shrink-0 whitespace-nowrap rounded-xl border px-3 text-sm font-semibold";
const PLAIN = `${PILL} border-gray-300 bg-white`;
const CYCLE_OPTIONS = KIOSK_CYCLES.map((c) => ({ value: c.value as number, label: c.label }));

export function KioskBar({ dashboardId, onExit, onInteract }: { dashboardId: string; onExit: () => void; onInteract: () => void }) {
  const { cycleSeconds, cycleExcluded, update } = useKioskStore();
  const range = useTimeRangeStore((s) => s.range);
  const setRange = useTimeRangeStore((s) => s.setRange);
  const move = useDashboardStep(dashboardId);
  const { data: dashboards } = useDashboards();
  const list = dashboards ?? [];
  const current = list.find((d) => d.id === dashboardId);

  const presets = PRESETS.filter((p) => p.durationMs <= maxRangeForBuild());
  const presetKey = (range.mode === "relative" && presets.find((p) => p.durationMs === range.durationMs)?.key) || "";
  const periodOptions = [
    ...presets.map((p) => ({ value: p.key, label: p.label })),
    ...(presetKey === "" ? [{ value: "", label: "固定" }] : []),
  ];
  const choosePeriod = (key: string) => {
    const preset = presets.find((p) => p.key === key);
    if (preset) setRange({ mode: "relative", durationMs: preset.durationMs });
  };
  const toggleTarget = (id: string) =>
    update({ cycleExcluded: cycleExcluded.includes(id) ? cycleExcluded.filter((x) => x !== id) : [...cycleExcluded, id] });

  return (
    <div
      role="toolbar"
      aria-label="画面表示の操作"
      // どの操作でも、隠れるまでの時間を延ばす
      onPointerDown={onInteract}
      onKeyDown={onInteract}
      className="fixed inset-x-0 bottom-0 z-50 shadow-lg"
    >
      <Tray label="壁掛けの棚">
        <TrayRow title="表示">
          {current && <span className="max-w-[40vw] shrink-0 truncate font-semibold">{current.name}</span>}
          <ChoiceDial label="期間" value={presetKey} options={periodOptions} onChange={choosePeriod} inStrip />
          {list.length > 1 && (
            <>
              <button type="button" aria-label="前のダッシュボード" onClick={() => move(-1)} className={PLAIN}>
                ‹ 前
              </button>
              <button type="button" aria-label="次のダッシュボード" onClick={() => move(1)} className={PLAIN}>
                次 ›
              </button>
              <ChoiceDial label="自動で切り替え" value={cycleSeconds as number} options={CYCLE_OPTIONS} onChange={(value) => update({ cycleSeconds: value })} inStrip />
            </>
          )}
        </TrayRow>
        {list.length > 1 && cycleSeconds > 0 && (
          <TrayRow title="出す画面">
            {list.map((d) => {
              const shown = !cycleExcluded.includes(d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  aria-pressed={shown}
                  onClick={() => toggleTarget(d.id)}
                  className={`${PILL} ${shown ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 bg-white text-gray-500"}`}
                >
                  {d.name}
                  <span className="ml-1 text-xs font-normal">{shown ? "出す" : "出さない"}</span>
                </button>
              );
            })}
          </TrayRow>
        )}
        <div className="px-3 py-1">
          <PullConfirm label="右へ引いて、壁掛けを終える" onConfirm={onExit} />
        </div>
      </Tray>
    </div>
  );
}
