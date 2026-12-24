/**
 * ふつうのグラフ・複数のグラフの見出し帯（モック: Artifact「グラフ表示の新しい案」、2026-12-22 承認）。
 * 左にグラフ名、右に「◀ ［期間のプルダウン］ ▶ ⚙」。
 *
 * - 時間の同期: 既定は他のグラフと同期する（◀ ▶・期間の選択は全体の期間を変え、選択欄は今の期間の長さ）。
 *   同期しないグラフだけ、下の操作がそのグラフだけに効き、選択肢に「全体に合わせる」が出る
 * - 期間のプルダウン: 全体に合わせる（同期しないグラフだけ）・10分・1時間・3時間・6時間・12時間・24時間・2日・7日。ドラッグで指定した期間は「指定（2時間25分）」と出る
 * - ◀ ▶: 表示している期間の長さだけ過去・未来へ送る。いちばん新しい所では ▶ は押せない（そこは今に追従）
 * - ⚙: 設定のダイアログを開く（onOpenSettings があるときだけ出す。全画面・表・CSV・リンクも、この中）
 * 編集モード（locked）では、帯の場所だけ残して中身を隠す（枠の大きさ・中身の位置を、閲覧と編集で変えないため。タイトルの書き換えは枠が上に重ねる）。
 *
 * 【誰が使うか】SensorGraphWidget・MultiSensorComparisonWidget（リンクの画面には出さない）。
 * 【引数】title = グラフ名、control = useGraphPeriod の戻り値、rangeFrom / rangeTo = いま表示している範囲（ミリ秒）。
 */
import { useEffect, useRef } from "react";

import { PERIOD_OPTIONS, describeDuration } from "../../lib/graph-period";
import type { GraphPeriodControl } from "../../hooks/useGraphPeriod";
import { formatRangeJst } from "../../lib/time";
import { useWidgetFrame } from "./WidgetFrameContext";

const BUTTON =
  "inline-flex h-8 min-w-9 items-center justify-center rounded-md border px-2 leading-none hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-35";

export function GraphBand({
  title,
  control,
  rangeFrom,
  rangeTo,
  onOpenSettings,
  locked = false,
}: {
  title: string;
  control: GraphPeriodControl;
  rangeFrom: number;
  rangeTo: number;
  onOpenSettings?: () => void;
  locked?: boolean;
}) {
  const { takeSettingsFocus, plain } = useWidgetFrame();
  const settingsButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (takeSettingsFocus?.()) settingsButton.current?.focus();
    // 帯が出たときに 1 回だけ確かめる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const style = { borderColor: "var(--fe-line)", background: "var(--fe-panel)", color: "var(--fe-ink)" };
  const custom = control.choice === "custom";
  return (
    <div className={locked ? "invisible" : undefined} aria-hidden={locked || undefined}>
      <div
        className="mb-1 flex flex-nowrap items-center gap-2 rounded-t-md border-b px-2.5 py-0.5"
        style={{ borderColor: "var(--fe-line)", background: "var(--fe-band)", color: "var(--fe-ink)" }}
      >
        <span className="min-w-0 flex-1 truncate text-[15px] font-bold" title={title}>
          {title}
        </span>
        <span className={plain ? "hidden" : "inline-flex shrink-0 items-center gap-1"}>
          <button type="button" className={`${BUTTON} text-xl`} style={style} aria-label="前の期間へ送る"
            title={control.atEarliest ? "これより前のデータはありません" : "いまの期間の長さだけ、過去へ送る"}
            disabled={control.atEarliest}
            onClick={() => control.shift(-1)}>
            ◀
          </button>
          <select
            aria-label="表示する期間"
            value={control.choice}
            onChange={(event) => control.choose(event.target.value)}
            className="h-8 rounded-md border px-2 text-sm"
            style={style}
          >
            {!control.synced && <option value="global">全体に合わせる</option>}
            {PERIOD_OPTIONS.map((option) => (
              <option key={option.durationMs} value={String(option.durationMs)}>
                {option.label}
              </option>
            ))}
            {custom && <option value="custom">指定（{describeDuration(control.period?.durationMs ?? 0)}）</option>}
          </select>
          <button
            type="button"
            className={`${BUTTON} text-xl`}
            style={style}
            aria-label="次の期間へ送る"
            title={control.atLatest ? "いちばん新しい期間です" : "いまの期間の長さだけ、未来へ送る"}
            disabled={control.atLatest}
            onClick={() => control.shift(1)}
          >
            ▶
          </button>
          {onOpenSettings && (
            <button ref={settingsButton} type="button" className={`${BUTTON} text-2xl`} style={style} aria-label="設定" title="このグラフの設定" onClick={onOpenSettings}>
              ⚙︎
            </button>
          )}
        </span>
      </div>
      {/* 「全体に合わせる」のときも出す（いま何時から何時を見ているか分かるように） */}
      <p className="mb-1 px-3 text-xs" style={{ color: "var(--fe-mut)" }} aria-live="polite">
        {formatRangeJst(rangeFrom, rangeTo)}
        {control.atLatest ? "　いちばん新しい期間（今に追従）" : ""}
      </p>
    </div>
  );
}
