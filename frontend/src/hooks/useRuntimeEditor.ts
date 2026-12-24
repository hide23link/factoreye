/**
 * 受信の設定（OSS 版の .env）を直す流れ: 管理パスワードで解錠 → 下書きを直す → 保存してバックエンドを再起動 → 戻るのを待つ。
 *
 * 【誰が使うか】設定の「受信の設定」（PC とスマホ）。【引数】data = サーバーの今の設定（読み込み中は undefined）。
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { changeRuntimePassword, reflectRuntimeSettings, saveRuntimeSettings, waitForBackendRestart } from "../lib/api";
import { describeActionError, errorDetails, errorStatus } from "../lib/errors";
import { buildChanges, toForm, type RuntimeForm } from "../lib/runtime-settings";
import type { RuntimeSettings } from "../types";

/** 許可証（解錠のしるし）。画面を閉じると消える（保存しない）。 */
interface Unlock {
  token: string;
  expiresAt: number;
}

/** 画面上部に出す知らせ。lines は箇条書き（検査の誤りなど）。 */
export interface Notice {
  kind: "ok" | "error";
  text: string;
  lines?: string[];
}

export function isUnlockValid(unlock: Unlock | null): unlock is Unlock {
  return unlock !== null && unlock.expiresAt > Date.now();
}

export function useRuntimeEditor(data: RuntimeSettings | undefined) {
  const queryClient = useQueryClient();

  const [unlock, setUnlock] = useState<Unlock | null>(null);
  const [form, setForm] = useState<RuntimeForm | null>(null); // null = 閲覧のみ
  const [newKey, setNewKey] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const stopEditing = () => {
    setForm(null);
    setNewKey(null);
  };
  const startEditing = () => {
    setNotice(null);
    if (data) setForm(toForm(data));
  };

  /** 再起動を頼んだあとの共通の流れ: 戻るのを待つ → 画面全体の値を取り直す → 結果を知らせる。 */
  const waitAndRefresh = async (successText: string) => {
    setRestarting(true);
    stopEditing();
    const back = await waitForBackendRestart();
    setRestarting(false);
    if (!back) {
      setNotice({
        kind: "error",
        text: "サーバーが戻りません。サーバーで ./factoreye.sh logs を確認し、直前の設定に戻すなら ./factoreye.sh restore-env を実行してください。",
      });
      return;
    }
    await queryClient.invalidateQueries();
    setNotice({ kind: "ok", text: successText });
  };

  /** 保存・反映の失敗を、知らせにする。401（許可証の期限切れ）は、解錠し直しを求める。 */
  const showFailure = (error: unknown, action: string) => {
    if (errorStatus(error) === 401) {
      setUnlock(null);
      stopEditing();
      setNotice({ kind: "error", text: "管理パスワードの確認が切れました。もう一度「変更する」を押してください。" });
      return;
    }
    const lines = errorDetails(error);
    setNotice({ kind: "error", text: lines.length > 0 ? `${action}できませんでした。内容を直してください。` : describeActionError(error, action), lines });
  };

  const save = async () => {
    if (!data || !form || !isUnlockValid(unlock)) return;
    const changes = buildChanges(data, form, newKey);
    if (Object.keys(changes).length === 0) {
      setNotice({ kind: "error", text: "変更された項目がありません。" });
      return;
    }
    try {
      await saveRuntimeSettings(changes, unlock.token);
    } catch (error) {
      showFailure(error, "保存");
      return;
    }
    await waitAndRefresh("保存して、再起動しました。（直前の内容は config/.env.bak に残してあります）");
  };

  const reflect = async () => {
    setNotice(null);
    try {
      await reflectRuntimeSettings();
    } catch (error) {
      if (errorStatus(error) === 409) {
        setNotice({ kind: "error", text: "設定ファイルは、起動したときから変わっていません。" });
      } else {
        showFailure(error, "反映");
      }
      return;
    }
    await waitAndRefresh(".env の内容を反映しました（再起動済み）。表示を更新しました。");
  };

  const changePassword = async (password: string) => {
    if (!isUnlockValid(unlock)) return;
    try {
      await changeRuntimePassword(password, unlock.token);
    } catch (error) {
      showFailure(error, "パスワードの変更");
      return;
    }
    await waitAndRefresh("管理パスワードを変更しました。");
  };

  const setUnlocked = (result: { token: string; expiresInSeconds: number }) =>
    setUnlock({ token: result.token, expiresAt: Date.now() + result.expiresInSeconds * 1000 });

  return { unlock, setUnlocked, form, setForm, newKey, setNewKey, restarting, notice, stopEditing, startEditing, save, reflect, changePassword };
}
