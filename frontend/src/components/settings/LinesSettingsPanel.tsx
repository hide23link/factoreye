/**
 * 設定 › ライン。登録した生産ラインの一覧（工程の並び）を出し、ラインの設定の窓を開く。
 *
 * 【誰が使うか】SettingsPage.tsx。引数（props）はない。
 */
import { useLineConfig } from "../../hooks/queries";
import { MAX_LINES, stationsOf } from "../../lib/line-definition";
import { useLineDialogStore } from "../../store/useLineDialogStore";
import { ErrorNotice } from "../ErrorNotice";

export function LinesSettingsPanel() {
  const { data: config, isError, refetch } = useLineConfig();
  const open = useLineDialogStore((s) => s.open);
  if (!config) {
    return isError ? <ErrorNotice message="ラインの定義を取得できませんでした。" onRetry={() => void refetch()} /> : <p className="text-sm text-gray-500">読み込み中...</p>;
  }
  const { lines } = config.definition;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-gray-900">ライン</h2>
        {lines.length > 0 && (
          <button type="button" disabled={lines.length >= MAX_LINES} onClick={() => open({ create: true })} className="min-h-10 rounded-md border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-40">
            ＋ ラインを追加
          </button>
        )}
      </div>
      <p className="text-sm text-gray-500">生産ラインを、工程（左から順）と号機（並列）、それぞれのセンサーで登録します。</p>
      {lines.length === 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-gray-300 p-4">
          <p className="text-sm text-gray-700">ラインがまだありません。</p>
          <button type="button" onClick={() => open({ create: true })} className="min-h-10 rounded-md bg-blue-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-700">
            ラインを作る
          </button>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {lines.map((line) => (
            <li key={line.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 p-3">
              <div className="min-w-0 flex-[1_1_12rem]">
                <p className="break-words font-semibold text-gray-900">{line.name}</p>
                <p className="break-words text-xs text-gray-500">
                  工程 {line.stages.length}・号機 {stationsOf(line).length}: {line.stages.map((stage) => stage.name).join(" → ")}
                </p>
              </div>
              <button type="button" onClick={() => open({ lineId: line.id })} aria-label={`${line.name}を編集`} className="min-h-10 rounded-md border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50">
                編集
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
