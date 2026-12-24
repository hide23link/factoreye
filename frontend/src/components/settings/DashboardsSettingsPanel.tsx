/**
 * 「ダッシュボードの管理」パネル（設定画面）。ダッシュボードを札にして並べる。
 *
 * 操作: 作る＝棚の「白い画面」を一覧へ置く（または名前を入れて「作成」）／名前＝帯を押す／
 * 並べ替え＝帯を運ぶ・矢印キー／片付ける＝帯を下の赤い所へ運ぶ・Delete・「削除」（どれも確認してから）。
 * 作ったら、そのダッシュボードを編集モードで開く。今ある名前と同じ名前は付けられない。
 * 編集中は、どれも使えない（途中で移ると「元に戻す」の履歴が消えるため。ダッシュボードの画面で「完了」にしてから使う）。
 *
 * 【誰が使うか】SettingsPage.tsx が出す。引数（props）はない。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { useDashboards } from "../../hooks/queries";
import { useCreateDashboard } from "../../hooks/useCreateDashboard";
import { deleteDashboard, updateDashboard } from "../../lib/api";
import { moveDashboard } from "../../lib/dashboard-order";
import { describeActionError } from "../../lib/errors";
import { insertIndexAt } from "../../lib/grab/targets";
import { useDropTarget } from "../../lib/grab/use-drop-target";
import { useGrabSource } from "../../lib/grab/use-grab-source";
import { useEditorStore } from "../../store/useEditorStore";
import { keepTimeRangeForNextDashboard } from "../../store/useTimeRangeStore";
import { useUiStore } from "../../store/useUiStore";
import type { Dashboard } from "../../types";
import { ConfirmDialog } from "../ConfirmDialog";
import { Chip } from "../grab/Chip";
import { useTextPopup } from "../grab/TextPopup";
import { Tray, TrayRow } from "../grab/Tray";

const DASHBOARD_KIND = "dashboardCard";
const NEW_KIND = "newDashboard";

/** 名前の変更・並べ替え・削除の操作 */
function useDashboardActions(dashboards: Dashboard[]) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["dashboards"] });
  const failed = (action: string) => (err: Error) => setError(describeActionError(err, action));

  const rename = useMutation({
    mutationFn: (v: { id: string; name: string }) => updateDashboard(v.id, { name: v.name }),
    onSuccess: (_data, v) => {
      setError(null);
      void refresh();
      void queryClient.invalidateQueries({ queryKey: ["dashboard", v.id] });
    },
    onError: failed("名前の変更"),
  });
  const reorder = useMutation({
    mutationFn: async (updates: Pick<Dashboard, "id" | "layoutConfig">[]) => {
      for (const update of updates) await updateDashboard(update.id, { layoutConfig: update.layoutConfig });
    },
    onSuccess: () => setError(null),
    onError: failed("並べ替え"),
    onSettled: () => void refresh(),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteDashboard(id),
    // 一覧を取り直し終えてから、選びを外す（古い一覧のまま、消したダッシュボードを開き直さないため）
    onSuccess: async (_data, id) => {
      setError(null);
      await refresh();
      // selectDashboard は画面が切り替わるので使わない（設定の画面に残る）
      if (useUiStore.getState().selectedDashboardId === id) useUiStore.setState({ selectedDashboardId: null });
    },
    onError: failed("ダッシュボードの削除"),
  });

  return {
    error,
    remove,
    renameTo: (dashboard: Dashboard, name: string) => {
      if (!name || name === dashboard.name) return;
      if (dashboards.some((other) => other.name === name)) setError("同じ名前のダッシュボードがあります。別の名前にしてください。");
      else rename.mutate({ id: dashboard.id, name });
    },
    moveTo: (id: string, index: number) => {
      const updates = moveDashboard(dashboards, id, index);
      if (updates.length > 0) reorder.mutate(updates);
    },
  };
}

/** ダッシュボード 1 枚の札 */
function DashboardCard({
  dashboard,
  editing,
  onRename,
  onStep,
  onDelete,
}: {
  dashboard: Dashboard;
  editing: boolean;
  onRename: (name: string) => void;
  onStep: (step: -1 | 1) => void;
  onDelete: () => void;
}) {
  const selectDashboard = useUiStore((s) => s.selectDashboard);
  const { ask, popup } = useTextPopup();
  const grab = useGrabSource({
    payload: { kind: DASHBOARD_KIND, id: dashboard.id, label: dashboard.name },
    disabled: editing,
    onRemove: onDelete,
    onMove: onStep,
    onTap: (event) => {
      const box = (event.currentTarget as Element).getBoundingClientRect();
      ask({ label: "画面の名前", value: dashboard.name, point: { x: box.left + box.width / 2, y: box.top }, onDone: onRename });
    },
  });
  const buttonClass = "min-h-10 rounded border border-gray-200 px-3 text-sm hover:bg-gray-100 disabled:opacity-50";

  return (
    <li data-grab-item={dashboard.id} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div {...grab.props} className="flex min-h-11 cursor-grab items-center gap-2 border-b border-gray-200 px-3 text-sm font-semibold text-gray-900">
        <span aria-hidden="true">⠿</span>
        <span className="truncate">{dashboard.name}</span>
      </div>
      <div className="flex justify-between gap-2 px-3 py-2">
        <button
          type="button"
          disabled={editing}
          onClick={() => {
            keepTimeRangeForNextDashboard();
            selectDashboard(dashboard.id);
          }}
          aria-label={`${dashboard.name}を開く`}
          className={`${buttonClass} text-blue-600`}
        >
          開く
        </button>
        <button type="button" disabled={editing} onClick={onDelete} aria-label={`${dashboard.name}を削除`} className={`${buttonClass} text-gray-500`}>
          削除
        </button>
      </div>
      {popup}
    </li>
  );
}

/** 札の一覧。「白い画面」を置くと作り、札を運ぶと並びが変わる */
function DashboardGrid({ dashboards, editing, onCreate }: { dashboards: Dashboard[]; editing: boolean; onCreate: () => void }) {
  const listRef = useRef<HTMLUListElement>(null);
  const { error, remove, renameTo, moveTo } = useDashboardActions(dashboards);
  const [deleting, setDeleting] = useState<Dashboard | null>(null);
  const drop = useDropTarget({
    accepts: (payload) => payload.kind === NEW_KIND || payload.kind === DASHBOARD_KIND,
    onDrop: (payload, { point }) => {
      if (payload.kind === NEW_KIND) onCreate();
      else if (listRef.current) moveTo(payload.id, insertIndexAt(listRef.current, point, payload.id));
    },
    disabled: editing,
  });

  return (
    <div {...drop.props} className={`min-h-24 rounded-xl ${drop.className}`}>
      {dashboards.length === 0 && <p className="text-sm text-gray-500">まだありません。</p>}
      <ul ref={listRef} aria-label="ダッシュボードの一覧" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {dashboards.map((dashboard, index) => (
          <DashboardCard
            key={dashboard.id}
            dashboard={dashboard}
            editing={editing}
            onRename={(name) => renameTo(dashboard, name)}
            onStep={(step) => moveTo(dashboard.id, index + step)}
            onDelete={() => setDeleting(dashboard)}
          />
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      )}
      {deleting && (
        <ConfirmDialog
          title="ダッシュボードを削除"
          message={`「${deleting.name}」を削除しますか？置いたウィジェットもすべて見えなくなります。`}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            setDeleting(null);
            remove.mutate(deleting.id);
          }}
        />
      )}
    </div>
  );
}

export function DashboardsSettingsPanel() {
  const { data: dashboards } = useDashboards();
  const editing = useEditorStore((s) => s.editing);
  const [name, setName] = useState("");
  const names = (dashboards ?? []).map((d) => d.name);
  const createMutation = useCreateDashboard(names);
  const trimmed = name.trim();
  const duplicated = trimmed !== "" && names.includes(trimmed);
  const canCreate = !editing && !createMutation.isPending && !!dashboards && !duplicated;
  const create = () => {
    if (canCreate) createMutation.mutate(trimmed);
  };

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-bold text-gray-900">ダッシュボードの管理</h2>
      <form
        className="flex max-w-xl flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <input
          type="text"
          value={name}
          maxLength={100}
          placeholder="名前（空なら「新しいダッシュボード」）"
          aria-label="新しいダッシュボードの名前"
          onChange={(e) => setName(e.target.value)}
          className="min-h-11 min-w-0 flex-1 rounded border border-gray-200 bg-white px-2 text-sm text-gray-900"
        />
        <button type="submit" disabled={!canCreate} className="min-h-11 rounded bg-blue-600 px-4 text-sm text-white hover:bg-blue-700 disabled:opacity-50">
          作成
        </button>
      </form>
      {duplicated && (
        <p role="alert" className="text-xs text-red-600">
          同じ名前のダッシュボードがあります。別の名前にしてください。
        </p>
      )}
      {editing && <p className="text-xs text-gray-500">編集中は作れません。ダッシュボードの画面で「完了」を押してから作ってください。</p>}
      {createMutation.isError && (
        <p role="alert" className="text-xs text-red-600">
          {describeActionError(createMutation.error, "ダッシュボードの作成")}
        </p>
      )}
      <p className="text-sm text-gray-500">帯を押すと名前を直せます。帯を運ぶと並べ替え、下の赤い所へ運ぶと片付きます。</p>
      <DashboardGrid dashboards={dashboards ?? []} editing={editing} onCreate={create} />
      <Tray>
        <TrayRow title="棚">
          <Chip payload={{ kind: NEW_KIND, id: NEW_KIND, label: "白い画面" }} disabled={editing} />
        </TrayRow>
      </Tray>
    </div>
  );
}
