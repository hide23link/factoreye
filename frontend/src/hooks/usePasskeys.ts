/**
 * ログイン端末（SaaS 版）: パスキーの一覧・追加・名前変更・削除と、「ログインしたままにする」端末。
 *
 * 【誰が使うか】設定の「ログイン端末」（PC とスマホ）。
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { beginAddPasskey, deletePasskey, endKeptSession, fetchKeptSessions, fetchPasskeys, finishAddPasskey, keepSignedIn, renamePasskey } from "../lib/api";
import { describeActionError } from "../lib/errors";
import { PasskeyCancelledError, createPasskey, defaultDeviceName } from "../lib/passkey";
import { getStoredRefreshToken } from "../store/useAuthStore";
import type { PasskeyItem } from "../types";

const PASSKEYS_KEY = ["passkeys"] as const;
const KEPT_KEY = ["kept-sessions"] as const;

/** 日付を「2026/11/23」の形にする。読めなければ「—」。 */
export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("ja-JP");
}

export function usePasskeys() {
  const queryClient = useQueryClient();
  const passkeys = useQuery({ queryKey: PASSKEYS_KEY, queryFn: fetchPasskeys });
  const [deviceName, setDeviceName] = useState(defaultDeviceName);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<PasskeyItem | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: PASSKEYS_KEY });

  // この端末を足す: 端末の確認画面（指紋・顔・PIN）を出して、できたパスキーを送る
  const add = useMutation({
    mutationFn: async () => {
      const begin = await beginAddPasskey();
      const credential = await createPasskey(begin.options);
      return finishAddPasskey({
        challengeId: begin.challengeId,
        credential,
        deviceName: deviceName.trim(),
      });
    },
    onSuccess: () => {
      setError(null);
      void refresh();
    },
    onError: (err) => {
      // 端末の画面をやめただけなら、エラーにしない
      if (!(err instanceof PasskeyCancelledError)) setError(describeActionError(err, "端末の追加"));
    },
  });
  const rename = useMutation({
    mutationFn: (v: { id: string; name: string }) => renamePasskey(v.id, v.name),
    onSuccess: () => void refresh(),
    onError: (err) => setError(describeActionError(err, "名前の変更")),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deletePasskey(id),
    onSuccess: () => {
      setToDelete(null);
      void refresh();
    },
    onError: (err) => {
      setToDelete(null);
      setError(describeActionError(err, "端末の削除"));
    },
  });

  return { passkeys, deviceName, setDeviceName, error, toDelete, setToDelete, add, rename, remove };
}

export function useKeptSessions() {
  const queryClient = useQueryClient();
  const kept = useQuery({ queryKey: KEPT_KEY, queryFn: fetchKeptSessions });
  const [deviceName, setDeviceName] = useState(defaultDeviceName);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: KEPT_KEY });

  const keep = useMutation({
    mutationFn: async () => {
      const refreshToken = getStoredRefreshToken();
      if (!refreshToken) throw new Error("no refresh token");
      return keepSignedIn(refreshToken, deviceName.trim());
    },
    onSuccess: () => {
      setConfirming(false);
      setError(null);
      void refresh();
    },
    onError: (err) => {
      setConfirming(false);
      setError(describeActionError(err, "ログインしたままにする設定"));
    },
  });
  const end = useMutation({
    mutationFn: (id: string) => endKeptSession(id),
    onSuccess: () => void refresh(),
    onError: (err) => setError(describeActionError(err, "ログインの終了")),
  });

  return { kept, deviceName, setDeviceName, confirming, setConfirming, error, keep, end };
}
