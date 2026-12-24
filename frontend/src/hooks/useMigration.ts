/**
 * データ移行の書き出しと取り込み（確認してから取り込む 2 段階）。
 *
 * 【誰が使うか】設定の「データ移行」（PC とスマホ）。
 */
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { downloadWorkspaceExport, importWorkspaceFile } from "../lib/api";
import type { MigrationImportResult } from "../types";

// テーブル名を、画面に出す日本語の名前にする（一覧に出す件数の見出し）
export const TABLE_LABELS: Record<string, string> = {
  ingest_devices: "機器（取り込みのキー）",
  sensors: "センサー",
  readings: "測定値",
  alarms: "アラーム",
  dashboards: "ダッシュボード",
  widgets: "ウィジェット",
  webhook_subscriptions: "Webhook連携",
  notification_settings: "通知設定",
};

// 書き出しのダウンロード時のファイル名
const EXPORT_FILE_NAME = "factoreye-workspace.jsonl.gz";

export function useWorkspaceExport() {
  const [error, setError] = useState<string | null>(null);

  const exportMutation = useMutation({
    mutationFn: downloadWorkspaceExport,
    onSuccess: (blob) => {
      // 一時的な URL を作ってダウンロードさせ、すぐ解放する
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = EXPORT_FILE_NAME;
      link.click();
      // Safari はクリック直後に解放するとダウンロードが止まるため、少し遅らせる
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError(null);
    },
    onError: (e: Error) => setError(e.message),
  });

  return { exportMutation, error };
}

export function useWorkspaceImport() {
  const [file, setFile] = useState<File | null>(null);
  const [withNotifications, setWithNotifications] = useState(false);
  // 確認（dry-run）の結果。ファイルや設定を変えたら作り直すので、古い結果は残さない
  const [preview, setPreview] = useState<MigrationImportResult | null>(null);
  const [done, setDone] = useState<MigrationImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const changeFile = (next: File | null) => {
    setFile(next);
    setPreview(null);
    setDone(null);
    setError(null);
  };

  const previewMutation = useMutation({
    mutationFn: () => importWorkspaceFile(file as File, { dryRun: true, withNotifications }),
    onSuccess: (result) => {
      setPreview(result);
      setError(null);
    },
    onError: (e: Error) => {
      setPreview(null);
      setError(e.message);
    },
  });

  const importMutation = useMutation({
    mutationFn: () => importWorkspaceFile(file as File, { dryRun: false, withNotifications }),
    onSuccess: (result) => {
      setDone(result);
      setPreview(null);
      setError(null);
    },
    onError: (e: Error) => setError(e.message),
  });

  const busy = previewMutation.isPending || importMutation.isPending;

  const changeNotifications = (next: boolean) => {
    setWithNotifications(next);
    setPreview(null);
  };

  return { file, changeFile, withNotifications, changeNotifications, preview, done, error, previewMutation, importMutation, busy };
}
