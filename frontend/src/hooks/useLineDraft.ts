/**
 * ラインの定義の下書きと保存。ほかの画面が先に保存していたら保存できない（revision で見分ける）。
 *
 * 【誰が使うか】PC の「ラインの設定」の窓（LineSettingsDialog）と、スマホのラインの登録（phone/LinePages）。
 * 【引数】config = サーバーの定義、target = 開くライン（create なら足す）、seeds = 古い「ラインモニター」から作った初めの入力、
 *   onSaved = 保存できたあと。
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { saveLineConfig } from "../lib/api";
import { describeActionError, errorStatus } from "../lib/errors";
import { MAX_LINES, lineProblem, newLine } from "../lib/line-definition";
import { effectiveShifts, shiftProblem } from "../lib/shifts";
import type { LineDialogTarget } from "../store/useLineDialogStore";
import type { Line, LineConfig } from "../types";

/** 開いたときの下書き。「作る」で開いたときは、読み替えたライン（あれば）か、空の 1 本を足して選ぶ */
function startDraft(config: LineConfig, target: LineDialogTarget, seeds: Line[]): { lines: Line[]; selected: string | undefined } {
  const lines = config.definition.lines;
  // 指定のラインが削除されていたら、先頭を選ぶ（一覧の選択は、削除しても残る）
  const wanted = lines.find((l) => l.id === target.lineId) ?? lines[0];
  if (!target.create || lines.length >= MAX_LINES) return { lines, selected: wanted?.id };
  const added = seeds.length > 0 ? seeds : [newLine(`ライン${lines.length + 1}`)];
  return { lines: [...lines, ...added], selected: added[0].id };
}

export function useLineDraft(config: LineConfig, target: LineDialogTarget, seeds: Line[], onSaved: () => void) {
  // 開いた時点の内容と番号を持ち続ける（途中の取り直しで、下書きを失わないように）
  const [base, setBase] = useState(config);
  const [initial] = useState(() => startDraft(config, target, seeds));
  const [lines, setLines] = useState(initial.lines);
  const [shifts, setShifts] = useState(() => effectiveShifts(config.definition.shifts));
  const [selectedId, setSelected] = useState(initial.selected);
  const [message, setMessage] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();
  const changed = lines !== base.definition.lines || shifts !== effectiveShifts(base.definition.shifts);

  /** draftLines = 保存するラインの並び（削除をすぐ保存するときに、下書きと違う並びを渡す） */
  const save = async (draftLines: Line[] = lines) => {
    const problem = lineProblem(draftLines) ?? shiftProblem(shifts);
    if (problem) return setMessage(problem);
    setSaving(true);
    setMessage(null);
    try {
      const saved = await saveLineConfig({ definition: { lines: draftLines, shifts }, revision: base.revision });
      queryClient.setQueryData(["line-config"], saved);
      onSaved();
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

  return { base, lines, setLines, shifts, setShifts, selectedId, setSelected, message, conflict, saving, changed, save, showSaved, reload };
}
