/**
 * 「API・取り込み」設定パネル（設定画面）。配布版（OSS / self-hosted）だけで出す。
 *
 * サーバーの設定ファイル（config/.env）の、取り込みに関する項目を見て、変える。
 * - 見るだけなら、パスワードは要らない（ロック中）。
 * - 「右へ引いて錠を開ける」→ 管理パスワードで解錠（30 分有効）→ 切り替え・つまみ・札で直す →「右へ引いて保存し、再起動する」。
 *   保存すると、サーバーが .env を書き換えて自分を再起動する。画面は、戻るのを待ってから表示を取り直す。
 * - .env を直接編集したときは、「ファイルの内容を反映」（パスワード不要）で、再起動して取り込む。
 *
 * 【誰が使うか】SettingsPage.tsx が、OSS 版のときだけ、選んだタブで出す。引数（props）はない。
 * 知らせ・パスワードの小窓は、スマホの「受信の設定」（phone/ConnectSettingsPages）も使う。
 * 【API】lib/api.ts の Runtime Settings（backend/app/api/runtime_settings.py）。
 */
import { useState } from "react";

import { useRuntimeSettings } from "../../hooks/queries";
import { isUnlockValid, useRuntimeEditor, type Notice } from "../../hooks/useRuntimeEditor";
import { unlockRuntimeSettings } from "../../lib/api";
import { describeActionError, errorStatus } from "../../lib/errors";
import { generateIngestKey } from "../../lib/runtime-settings";
import { ErrorNotice } from "../ErrorNotice";
import { PullConfirm } from "../grab/PullConfirm";
import { SettingsForm } from "./runtime/SettingsForm";

const inputClass = "mt-1 block w-full rounded border border-gray-300 px-2 py-1.5 text-sm";

/** 設定パネル。 */
export function RuntimeSettingsPanel() {
  const { data, isLoading, isError, refetch } = useRuntimeSettings();
  const {
    unlock, setUnlocked, form, setForm, newKey, setNewKey, restarting, notice, stopEditing, startEditing, save, reflect, changePassword,
  } = useRuntimeEditor(data);
  const [askPassword, setAskPassword] = useState(false);

  if (isLoading) return <p className="text-sm text-gray-500">読み込み中...</p>;
  if (isError || !data) {
    return <ErrorNotice message="設定を取得できませんでした。" onRetry={() => void refetch()} />;
  }
  const editing = form !== null;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-bold text-gray-900">受信の設定</h2>
        <span className="text-xs text-gray-500">{editing ? "🔓 変更できます" : "🔒 閲覧のみ"}</span>
      </div>
      <p className="mb-4 text-sm text-gray-500">
        機器からの取り込みに関する設定です。サーバーの設定ファイル（<code className="rounded bg-gray-100 px-1">/opt/factoreye/config/.env</code>）の内容で、
        ここで保存するとそのファイルが書き換わり、バックエンドが数秒で再起動します（その間、取り込みは一瞬止まります）。
        ファイルを直接編集してもかまいません。
      </p>

      {restarting && (
        <div role="status" className="mb-4 rounded border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800">
          ⏳ バックエンドを再起動しています…（数秒）。戻ったら自動で表示を更新します。
        </div>
      )}
      {notice && <NoticeBox notice={notice} />}
      {data.fileChanged && !restarting && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          <span>⚠️ 設定ファイル（.env）が、起動したときの内容から書き換えられています。下の表示は<b>まだ反映前</b>の値です。</span>
          <button type="button" onClick={() => void reflect()} className="rounded bg-amber-600 px-3 py-1 text-xs font-bold text-white">
            今すぐ反映
          </button>
        </div>
      )}
      {!data.passwordConfigured && (
        <div className="mb-4 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          管理パスワードが未設定のため、画面からは変更できません。サーバーで <code>./factoreye.sh set-password</code> を実行するか、
          <code>.env</code> を直接編集してください。
        </div>
      )}

      <ReflectBox disabled={restarting || editing || !data.passwordConfigured} onReflect={() => void reflect()} />

      <SettingsForm
        current={data}
        form={form}
        newKey={newKey}
        onChange={setForm}
        onNewKey={() => setNewKey(generateIngestKey())}
        onDropNewKey={() => setNewKey(null)}
      />

      <div className="mt-4 flex max-w-xl flex-col items-start gap-2">
        {editing ? (
          <>
            <div className="w-full">
              <PullConfirm label="右へ引いて保存し、再起動する" onConfirm={() => void save()} />
            </div>
            <button type="button" onClick={stopEditing} className="min-h-10 rounded border border-gray-300 bg-white px-4 text-sm">
              キャンセル
            </button>
          </>
        ) : (
          <div className="w-full">
            <PullConfirm
              label="右へ引いて錠を開ける"
              disabled={!data.passwordConfigured || restarting}
              onConfirm={() => (isUnlockValid(unlock) ? startEditing() : setAskPassword(true))}
            />
          </div>
        )}
      </div>

      {editing && <PasswordChange onChange={(password) => void changePassword(password)} />}

      {askPassword && (
        <UnlockDialog
          onCancel={() => setAskPassword(false)}
          onUnlocked={(result) => {
            setUnlocked(result);
            setAskPassword(false);
            startEditing();
          }}
        />
      )}
    </div>
  );
}

export function NoticeBox({ notice }: { notice: Notice }) {
  const color = notice.kind === "ok" ? "border-green-200 bg-green-50 text-green-800" : "border-red-200 bg-red-50 text-red-800";
  return (
    <div role={notice.kind === "ok" ? "status" : "alert"} className={`mb-4 rounded border px-3 py-2 text-sm ${color}`}>
      {notice.kind === "ok" ? "✅ " : "❌ "}
      {notice.text}
      {notice.lines && notice.lines.length > 0 && (
        <ul className="ml-5 mt-1 list-disc">
          {notice.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 「.env を直接編集したとき」の説明と、反映ボタン。 */
function ReflectBox({ disabled, onReflect }: { disabled: boolean; onReflect: () => void }) {
  return (
    <div className="mb-4 rounded border border-gray-200 bg-white p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <b>📄 設定ファイル（.env）を直接編集したとき</b>
          <p className="text-xs text-gray-500">
            ファイルを保存したあと、このボタンで反映します（パスワード不要。バックエンドが再起動します）。その前に内容を検査し、誤りがあれば再起動しません。
          </p>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={onReflect}
          className="rounded border border-blue-600 bg-white px-3 py-1.5 text-sm font-bold text-blue-700 disabled:opacity-40"
        >
          ファイルの内容を反映
        </button>
      </div>
    </div>
  );
}

/** 管理パスワードの変更（編集中だけ出す）。 */
export function PasswordChange({ onChange }: { onChange: (password: string) => void }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-4 text-xs text-blue-700 underline">
        管理パスワードを変える
      </button>
    );
  }
  const valid = password.length >= 6 && password === confirm;
  return (
    <div className="mt-4 max-w-sm rounded border border-gray-200 bg-white p-3 text-sm">
      <b>管理パスワードを変える</b>
      <label className="mt-2 block">
        新しいパスワード（6 文字以上）
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
      </label>
      <label className="mt-2 block">
        もう一度
        <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} />
      </label>
      <button
        type="button"
        disabled={!valid}
        onClick={() => onChange(password)}
        className="mt-3 rounded bg-blue-600 px-3 py-1 text-sm font-bold text-white disabled:opacity-40"
      >
        パスワードを変更して再起動
      </button>
    </div>
  );
}

/** 管理パスワードの入力ダイアログ。成功したら許可証を渡す。 */
export function UnlockDialog({
  onCancel,
  onUnlocked,
}: {
  onCancel: () => void;
  onUnlocked: (result: { token: string; expiresInSeconds: number }) => void;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    try {
      onUnlocked(await unlockRuntimeSettings(password));
    } catch (e) {
      const status = errorStatus(e);
      if (status === 401) setError("パスワードが違います。");
      else if (status === 429) setError("失敗が続いたため、しばらく待ってからやり直してください。");
      else setError(describeActionError(e, "パスワードの確認"));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <form
        role="dialog"
        aria-label="管理パスワード"
        className="w-80 rounded-lg bg-white p-4 shadow-xl"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h3 className="mb-2 font-bold">管理パスワード</h3>
        <p className="mb-2 text-xs text-gray-500">設定を変えるには、管理パスワードが必要です（30 分間は入力不要）。</p>
        <input
          type="password"
          // eslint-disable-next-line jsx-a11y/no-autofocus -- 利用者が押して開いた入力欄なので、続けて入力できるようにフォーカスする
          autoFocus
          aria-label="管理パスワード"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mb-1 block w-full rounded border border-gray-300 px-2 py-1.5 text-sm"
        />
        {error && (
          <p role="alert" className="mb-1 text-xs text-red-600">
            {error}
          </p>
        )}
        <p className="mb-3 text-xs text-gray-500">
          忘れたとき: サーバーで <code>./factoreye.sh set-password</code>
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded border px-3 py-1 text-sm">
            キャンセル
          </button>
          <button type="submit" disabled={password === ""} className="rounded bg-blue-600 px-3 py-1 text-sm text-white disabled:opacity-40">
            開く
          </button>
        </div>
      </form>
    </div>
  );
}
