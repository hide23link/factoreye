/**
 * 機器の追加の欄と、作った直後のキーを 1 回だけ見せる小窓。
 *
 * 【誰が使うか】DevicesSettingsPanel.tsx と DeviceBox.tsx（KeyHint）。
 */
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { createDevice } from "../../../lib/api";
import { describeDeviceError } from "../../../lib/errors";
import type { DeviceCreated } from "../../../types";

/** キーの目印の表示。先頭 6 文字だけを見せ、残りは伏せる。目印のない（古い）機器は「なし」。 */
export function KeyHint({ hint }: { hint: string | null }) {
  if (hint === null) return <span className="text-gray-500">目印なし</span>;
  return (
    <span data-testid="key-hint" className="font-mono">
      {hint}••••••••
    </span>
  );
}

/** 作成直後のキーを 1 回だけ見せる小窓。「控えました」にチェックするまで閉じられない。 */
export function KeyDialog({ created, onClose }: { created: DeviceCreated; onClose: () => void }) {
  const [acknowledged, setAcknowledged] = useState(false);
  const [copyNote, setCopyNote] = useState("");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(created.key);
      setCopyNote("コピーしました");
    } catch {
      setCopyNote("コピーできませんでした。キーを選択して控えてください");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-label="キーを控えてください" className="w-full max-w-md space-y-3 rounded-lg bg-white p-4 shadow-lg">
        <h3 className="text-base font-bold text-gray-900">キーを控えてください</h3>
        <p className="text-sm text-gray-700">
          機器 <b>{created.name}</b> を作りました。このキーは<b>この 1 回だけ</b>表示します。閉じると、もう見られません
          （あとからは、先頭の <KeyHint hint={created.keyHint} /> だけが目印として表示されます）。
        </p>
        <div data-testid="device-key" className="select-all break-all rounded border border-gray-200 bg-gray-50 p-2 font-mono text-sm">
          {created.key}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void copy()} className="rounded border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50">
            コピー
          </button>
          <span className="text-xs text-gray-500">{copyNote}</span>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-800">
          <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
          控えました
        </label>
        <div className="flex justify-end">
          <button
            type="button"
            disabled={!acknowledged}
            onClick={onClose}
            className="rounded bg-blue-600 px-3 py-1 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-40"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}

/** 機器を追加するフォーム（機器名と、任意の系統）。 */
export function AddDeviceForm({ onCreated, onCancel }: { onCreated: (created: DeviceCreated) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [line, setLine] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => createDevice({ name: name.trim(), ...(line.trim() ? { line: line.trim() } : {}) }),
    onSuccess: onCreated,
    onError: (err) => setError(describeDeviceError(err, "機器の追加")),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        mutation.mutate();
      }}
      className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3"
    >
      <label className="flex flex-col gap-1 text-sm text-gray-600">
        機器名
        <input
          value={name}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- 利用者が札を置いて開いた欄なので、続けて入力できるようにする
          autoFocus
          onChange={(e) => setName(e.target.value)}
          maxLength={100}
          placeholder="例: atom07"
          className="rounded border border-gray-300 px-2 py-1 text-gray-900"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm text-gray-600">
        系統（任意）
        <input
          value={line}
          onChange={(e) => setLine(e.target.value)}
          maxLength={40}
          placeholder="例: 第1ライン"
          className="rounded border border-gray-300 px-2 py-1 text-gray-900"
        />
      </label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded border border-gray-300 px-3 py-1 text-sm hover:bg-white">
          キャンセル
        </button>
        <button
          type="submit"
          disabled={!name.trim() || mutation.isPending}
          className="rounded bg-blue-600 px-3 py-1 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-40"
        >
          追加してキーを発行
        </button>
      </div>
    </form>
  );
}
