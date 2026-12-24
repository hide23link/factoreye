/**
 * ダッシュボードの名前（見出し）と、説明・削除（下の棚の「この画面」の行）。直すモードで使う。
 * 名前と説明は、入力欄を離れたとき（Enter でも）に保存する。
 *
 * 【誰が使うか】DashboardView。
 * 【引数（props）】dashboard = 直しているダッシュボード。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { deleteDashboard, updateDashboard } from "../../lib/api";
import { describeActionError } from "../../lib/errors";
import { isImeComposing } from "../../lib/ime";
import { useEditorStore } from "../../store/useEditorStore";
import { useUiStore } from "../../store/useUiStore";
import type { DashboardDetail } from "../../types";
import { ConfirmDialog } from "../ConfirmDialog";
import { TrayRow } from "../grab/Tray";

function useSaveDashboard(dashboardId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (change: { name?: string; description?: string }) => updateDashboard(dashboardId, change),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["dashboard", dashboardId] });
      void queryClient.invalidateQueries({ queryKey: ["dashboards"] });
    },
  });
}

const commitOnEnter = (commit: () => void) => (event: KeyboardEvent) => {
  if (event.key === "Enter" && !isImeComposing(event)) commit();
};

const INPUT = "min-w-0 rounded-md border border-gray-300 bg-white px-2.5 py-1.5";

export function DashboardNameInput({ dashboard }: { dashboard: DashboardDetail }) {
  const save = useSaveDashboard(dashboard.id);
  // 入力中の値。null は「保存済みの値をそのまま出す」
  const [name, setName] = useState<string | null>(null);
  const [emptyNotice, setEmptyNotice] = useState(false);

  // 新しく作った直後は、名前の入力欄にフォーカスして全選択する（そのまま打てば名前が変わる）
  const inputRef = useRef<HTMLInputElement>(null);
  const focusName = useEditorStore((s) => s.focusName);
  useEffect(() => {
    if (!focusName) return;
    inputRef.current?.focus();
    inputRef.current?.select();
    useEditorStore.getState().clearFocusName();
  }, [focusName]);

  // 保存が終わるまでは、入力した値を表示し続ける（古い名前に一瞬戻って、保存失敗に見えないように）
  const commit = () => {
    const next = (name ?? dashboard.name).trim();
    setEmptyNotice(false);
    if (next === "" || next === dashboard.name) {
      // 名前は必須。空なら元に戻し、理由を出す
      setName(null);
      setEmptyNotice(next === "");
      return;
    }
    save.mutate({ name: next }, { onSettled: () => setName(null) });
  };

  return (
    <div className="min-w-0 flex-[1_1_8rem]">
      <input
        ref={inputRef}
        aria-label="名前"
        value={name ?? dashboard.name}
        maxLength={100}
        onChange={(event) => setName(event.target.value)}
        onBlur={commit}
        onKeyDown={commitOnEnter(commit)}
        className={`${INPUT} w-full max-w-sm text-lg font-bold`}
      />
      {emptyNotice && (
        <p role="alert" className="text-xs text-red-600">
          名前は空にできません。元の名前に戻しました。
        </p>
      )}
      {save.isError && (
        <p role="alert" className="text-xs text-red-600">
          {describeActionError(save.error, "名前の保存")}
        </p>
      )}
    </div>
  );
}

export function DashboardRow({ dashboard }: { dashboard: DashboardDetail }) {
  const save = useSaveDashboard(dashboard.id);
  const queryClient = useQueryClient();
  const selectDashboard = useUiStore((s) => s.selectDashboard);
  const [description, setDescription] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const remove = useMutation({
    mutationFn: () => deleteDashboard(dashboard.id),
    // 一覧を取り直し終えてから、選びを外す（古い一覧のまま、消したダッシュボードを開き直さないため。外すと、次のものが開く）
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["dashboards"] });
      selectDashboard(null);
    },
  });
  const commit = () => {
    const next = description ?? dashboard.description ?? "";
    if (next === (dashboard.description ?? "")) setDescription(null);
    else save.mutate({ description: next }, { onSettled: () => setDescription(null) });
  };

  return (
    <TrayRow title="この画面">
      <input
        aria-label="説明"
        placeholder="説明（なくてもよい）"
        value={description ?? dashboard.description ?? ""}
        maxLength={500}
        onChange={(event) => setDescription(event.target.value)}
        onBlur={commit}
        onKeyDown={commitOnEnter(commit)}
        className={`${INPUT} w-64 shrink-0 text-sm`}
      />
      <button
        type="button"
        onClick={() => setConfirmingDelete(true)}
        className="min-h-[2.625rem] shrink-0 whitespace-nowrap rounded-xl border border-red-300 bg-white px-3 text-sm font-semibold text-red-600"
      >
        このダッシュボードを削除
      </button>
      {save.isError && (
        <p role="alert" className="shrink-0 text-xs text-red-600">
          {describeActionError(save.error, "説明の保存")}
        </p>
      )}
      {remove.isError && (
        <p role="alert" className="shrink-0 text-xs text-red-600">
          {describeActionError(remove.error, "ダッシュボードの削除")}
        </p>
      )}
      {confirmingDelete && (
        <ConfirmDialog
          title="ダッシュボードを削除"
          message="このダッシュボードを削除しますか？置いたウィジェットもすべて見えなくなります。"
          pending={remove.isPending}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={() => {
            setConfirmingDelete(false);
            remove.mutate();
          }}
        />
      )}
    </TrayRow>
  );
}
