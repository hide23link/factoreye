/**
 * ラインの設定の窓。上にラインの札、その下に工程と号機、速さ、勤務時間。増やすものは下の棚の札を引き上げて置き、
 * 下へ運ぶと片付ける。入力は下書きで、「右へ引いて保存する」まで画面の部品には反映しない（ほかの画面が先に保存していたら、保存できない）。
 *
 * 【誰が使うか】LineSettingsHost。【引数（props）】target = 開いたときに選ぶラインなど（store/useLineDialogStore.ts）。
 * 【流れ】定義を読む → 下書き（Editor）を作る → 札・つまみで直す → 保存（saveLineConfig）。
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useLineConfig, useSensors } from "../../hooks/queries";
import { useOldMonitorLines } from "../../hooks/useOldMonitorLines";
import { saveLineConfig } from "../../lib/api";
import { describeActionError, errorStatus } from "../../lib/errors";
import { MAX_LINES, lineProblem, newLine } from "../../lib/line-definition";
import { effectiveShifts, shiftProblem } from "../../lib/shifts";
import { useLineDialogStore, type LineDialogTarget } from "../../store/useLineDialogStore";
import type { Line, LineConfig, Sensor } from "../../types";
import { ConfirmDialog } from "../ConfirmDialog";
import { PullConfirm } from "../grab/PullConfirm";
import { LineStrip } from "./LineStrip";
import { LineTray } from "./LineTray";
import { ShiftFields } from "./ShiftFields";
import { SpeedPanel } from "./SpeedPanel";
import { StageLane } from "./StageLane";

const BUTTON = "min-h-10 rounded-md border border-gray-300 px-2.5 py-1 text-sm hover:bg-gray-50 disabled:opacity-40 sm:min-h-8";

export function LineSettingsDialog({ target }: { target: LineDialogTarget }) {
  const { data: config, isError, refetch } = useLineConfig();
  const close = useLineDialogStore((s) => s.close);
  // ラインがまだ無いときは、今の「ラインモニター」の設定を読み替えて、初めの入力にする
  const seeds = useOldMonitorLines(Boolean(target.create && config && config.definition.lines.length === 0));
  if (!config || !seeds) {
    return (
      <Frame onClose={close}>
        <div className="p-4 text-sm">
          {isError ? (
            <button type="button" className={BUTTON} onClick={() => void refetch()}>
              定義を取得できませんでした。もう一度読み込む
            </button>
          ) : (
            "読み込み中..."
          )}
        </div>
      </Frame>
    );
  }
  return <Editor config={config} target={target} seeds={seeds} />;
}

function Frame({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  // 開いたら窓にフォーカスを移す（Esc が効き、Tab が後ろの画面ではなく窓の中から始まる）
  useEffect(() => dialogRef.current?.focus(), []);
  return (
    // data-grab-floor: 窓の後ろの画面には、札を置かない
    <div data-grab-floor className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 sm:p-4">
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- ダイアログの Esc は、中の入力欄から伝わるキー入力をここで受ける */}
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="ラインの設定" onKeyDown={(e) => e.key === "Escape" && onClose()} className="flex h-full w-full max-w-5xl flex-col overflow-hidden bg-white shadow-xl sm:h-[min(860px,94vh)] sm:rounded-lg">
        {children}
      </div>
    </div>
  );
}

/** 開いたときの下書き。「作る」で開いたときは、読み替えたライン（あれば）か、空の 1 本を足して選ぶ */
function startDraft(config: LineConfig, target: LineDialogTarget, seeds: Line[]): { lines: Line[]; selected: string | undefined } {
  const lines = config.definition.lines;
  // 指定のラインが削除されていたら、先頭を選ぶ（一覧の選択は、削除しても残る）
  const wanted = lines.find((l) => l.id === target.lineId) ?? lines[0];
  if (!target.create || lines.length >= MAX_LINES) return { lines, selected: wanted?.id };
  const added = seeds.length > 0 ? seeds : [newLine(`ライン${lines.length + 1}`)];
  return { lines: [...lines, ...added], selected: added[0].id };
}

function Editor({ config, target, seeds }: { config: LineConfig; target: LineDialogTarget; seeds: Line[] }) {
  // 開いた時点の内容と番号を持ち続ける（途中の取り直しで、下書きを失わないように）
  const [base, setBase] = useState(config);
  const [initial] = useState(() => startDraft(config, target, seeds));
  const [lines, setLines] = useState(initial.lines);
  const [shifts, setShifts] = useState(() => effectiveShifts(config.definition.shifts));
  const [selectedId, setSelected] = useState(initial.selected);
  const [message, setMessage] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const close = useLineDialogStore((s) => s.close);
  const queryClient = useQueryClient();
  const line = lines.find((l) => l.id === selectedId);
  const changed = lines !== base.definition.lines || shifts !== effectiveShifts(base.definition.shifts);
  const leave = () => (changed ? setDiscarding(true) : close());
  const { data: sensors } = useSensors();

  const save = async () => {
    const problem = lineProblem(lines) ?? shiftProblem(shifts);
    if (problem) return setMessage(problem);
    setSaving(true);
    setMessage(null);
    try {
      const saved = await saveLineConfig({ definition: { lines, shifts }, revision: base.revision });
      queryClient.setQueryData(["line-config"], saved);
      close();
    } catch (error) {
      setSaving(false);
      setConflict(errorStatus(error) === 409);
      setMessage(errorStatus(error) === 409 ? "ほかの画面で先に保存されたため、保存できませんでした。" : describeActionError(error, "ラインの保存"));
    }
  };

  /** 下書きを捨てて、保存してある内容に戻す */
  const showSaved = (saved: LineConfig) => {
    setLines(saved.definition.lines);
    setShifts(effectiveShifts(saved.definition.shifts));
    setSelected((current) => (saved.definition.lines.some((l) => l.id === current) ? current : saved.definition.lines[0]?.id));
    setConflict(false);
    setMessage(null);
  };

  const reload = async () => {
    await queryClient.invalidateQueries({ queryKey: ["line-config"] });
    const latest = queryClient.getQueryData<LineConfig>(["line-config"]);
    if (!latest) return;
    setBase(latest);
    showSaved(latest);
  };

  return (
    <Frame onClose={leave}>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-gray-200 px-3 py-2">
        <h2 className="min-w-0 flex-1 text-base font-bold">ラインの設定</h2>
        <button type="button" className={BUTTON} onClick={leave}>
          閉じる
        </button>
        {changed ? (
          <div className="flex w-full flex-wrap gap-2">
            <div className="min-w-0 flex-[1_1_15rem]">
              <PullConfirm label="右へ引いて保存する" disabled={saving} onConfirm={() => void save()} />
            </div>
            <div className="min-w-0 flex-[1_1_15rem]">
              <PullConfirm label="右へ引いて変更を捨てる" disabled={saving} onConfirm={() => showSaved(base)} />
            </div>
          </div>
        ) : (
          <p className="w-full text-xs text-gray-500">保存済み。画面の部品に反映されています。</p>
        )}
      </div>
      {message && (
        <p role="alert" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {message}
          {conflict && (
            <button type="button" className={BUTTON} onClick={() => void reload()}>
              入力を捨てて読み直す
            </button>
          )}
        </p>
      )}
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-3">
        <LineStrip lines={lines} selectedId={selectedId} onSelect={setSelected} onChange={setLines} />
        {line && <LineBody key={line.id} line={line} sensors={sensors} onChange={(next) => setLines(lines.map((l) => (l.id === next.id ? next : l)))} />}
        <ShiftFields shifts={shifts} onChange={setShifts} />
      </div>
      <LineTray sensors={sensors} />
      {discarding && <ConfirmDialog title="変更を破棄しますか" message="保存していない変更があります。" confirmLabel="破棄する" onConfirm={close} onCancel={() => setDiscarding(false)} />}
    </Frame>
  );
}

function LineBody({ line, sensors, onChange }: { line: Line; sensors: Sensor[] | undefined; onChange: (line: Line) => void }) {
  return (
    <>
      <StageLane line={line} sensors={sensors} onChange={onChange} />
      <SpeedPanel line={line} onChange={onChange} />
    </>
  );
}
