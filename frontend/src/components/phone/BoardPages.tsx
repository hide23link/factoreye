/**
 * 画面（ダッシュボード）の操作: どの画面を見るか・画面の操作（壁掛け・名前・更新・アラーム・リンク・消す）・名前と説明。
 *
 * 【誰が使うか】PageView と、設定の「ダッシュボード」（BoardEditPage）。
 */
import { Suspense, useState } from "react";

import { useDashboard, useDashboards } from "../../hooks/queries";
import { useCreateDashboard } from "../../hooks/useCreateDashboard";
import { useDashboardActions } from "../../hooks/useDashboardActions";
import { useDashboardTools } from "../../hooks/useDashboardTools";
import { enterKiosk } from "../../hooks/useKioskMode";
import { useSaveDashboard } from "../../hooks/useSaveDashboard";
import { describeActionError } from "../../lib/errors";
import { lazyNamed } from "../../lib/lazyWithRetry";
import { useEditorStore } from "../../store/useEditorStore";
import { KIOSK_CYCLES, useKioskStore } from "../../store/useKioskStore";
import { useUiStore } from "../../store/useUiStore";
import type { Dashboard, DashboardDetail } from "../../types";
import { ConfirmDialog } from "../ConfirmDialog";
import { go, home } from "./nav";
import { useActiveAlarmCounts } from "./useActiveAlarmCounts";
import { useAsk } from "./useAsk";
import { useBoard } from "./useBoard";
import { useDraftGuard } from "./useDraftGuard";
import { Button, Choices, ErrorText, Field, Hint, INPUT, Loading, Row, Screen, Stack } from "./ui";

const GraphLinkDialog = lazyNamed(() => import("../link/GraphLinkDialog"), "GraphLinkDialog");

/** 新しい画面を作って開く */
export function NewBoardButton({ tone = "plain" }: { tone?: "plain" | "primary" }) {
  const { data: dashboards } = useDashboards();
  const create = useCreateDashboard((dashboards ?? []).map((d) => d.name));
  const make = async () => {
    try {
      await create.mutateAsync(undefined);
    } catch {
      return; // 理由は下に出す
    }
    // PC の「直す」は使わない
    useUiStore.setState({ openInEditMode: false });
    home();
    useEditorStore.getState().showToast("新しい画面を作りました");
  };
  return (
    <>
      <Button tone={tone} disabled={create.isPending} onClick={() => void make()}>
        ＋ 新しい画面を作る
      </Button>
      <ErrorText>{create.isError ? describeActionError(create.error, "画面の作成") : null}</ErrorText>
    </>
  );
}

export function BoardsPage() {
  const { data: dashboards } = useDashboards();
  const selectedId = useUiStore((s) => s.selectedDashboardId);
  const open = (dashboard: Dashboard) => {
    useUiStore.getState().switchDashboard(dashboard.id);
    home();
  };
  return (
    <Screen title="どの画面を見ますか？">
      <Stack>
        {!dashboards && <Loading />}
        {dashboards?.map((dashboard) => (
          <Row key={dashboard.id} title={dashboard.name} sub={dashboard.description} right={dashboard.id === selectedId ? "✓" : "›"} onClick={() => open(dashboard)} />
        ))}
        <NewBoardButton />
        <Hint>画面の上で指を左右に払っても、切り替わります</Hint>
      </Stack>
    </Screen>
  );
}

export function BoardMenuPage() {
  const { dashboard, actions } = useBoard();
  const tools = useDashboardTools(() => undefined);
  const canUndo = useEditorStore((s) => s.history.length > 0);
  const alarms = useActiveAlarmCounts();
  const { cycleSeconds, update } = useKioskStore();
  const { data: dashboards } = useDashboards();
  const [linking, setLinking] = useState(false);
  if (!dashboard) return <Screen title="画面の操作"><Loading /></Screen>;
  return (
    <Screen title={`「${dashboard.name}」の画面`}>
      <Stack>
        <Row
          icon="⛶"
          title="壁掛けにする"
          sub="メニューを隠して、表示だけを大きく"
          onClick={() => {
            enterKiosk();
            home();
          }}
        />
        <Row icon="✎" title="名前・説明を変える" sub={dashboard.name} onClick={() => go({ name: "boardEdit", dashboardId: dashboard.id })} />
        <Row icon="⟳" title="今すぐ更新" sub="最新の値を取り直す" onClick={() => tools.run("refresh")} />
        <Row icon="✓" title="アラームをすべて確認" sub={alarms.isError || !alarms.loaded ? "件数を確認できません" : `${alarms.critical + alarms.warning} 件`} onClick={() => tools.run("acknowledge")} />
        <Row icon="🔗" title="この画面へのリンクを作る" sub="ほかのスマホで同じ画面を開く" onClick={() => setLinking(true)} />
        {canUndo && <Row icon="↶" title="ひとつ元に戻す" sub="直前の変更を取り消す" onClick={() => void actions.undo()} />}
        <DeleteBoardRow dashboard={dashboard} />
      </Stack>
      {(dashboards?.length ?? 0) > 1 && (
        <Choices label="壁掛けで、画面を自動で切り替える間隔" options={KIOSK_CYCLES} value={cycleSeconds} onChange={(value) => update({ cycleSeconds: value })} />
      )}
      {tools.pending && (
        <ConfirmDialog
          title="すべて確認"
          message={`発生中のアラーム ${tools.pending.length} 件を、全部「確認済み」にします。`}
          confirmLabel={`${tools.pending.length} 件を確認する`}
          confirmTone="primary"
          onConfirm={() => void tools.confirm()}
          onCancel={tools.cancel}
        />
      )}
      {linking && (
        <Suspense fallback={null}>
          <GraphLinkDialog dashboard={dashboard} onClose={() => setLinking(false)} />
        </Suspense>
      )}
    </Screen>
  );
}

/** 「この画面を消す」の行（確かめてから消す。元に戻せない） */
export function DeleteBoardRow({ dashboard }: { dashboard: Pick<DashboardDetail, "id" | "name"> }) {
  const { data: dashboards } = useDashboards();
  const { remove } = useDashboardActions(dashboards ?? []);
  const { ask, dialog } = useAsk();
  const confirm = () =>
    ask({
      title: "画面を消しますか？",
      message: `「${dashboard.name}」を消します。置いた表示もすべて見えなくなり、元に戻せません。`,
      yes: "消す",
      // 消すとこの画面は作り直されるので、先に戻り、結果は通知で知らせる
      run: () => {
        home();
        const toast = useEditorStore.getState().showToast;
        void remove.mutateAsync(dashboard.id).then(
          () => toast("画面を消しました"),
          (error: unknown) => toast(describeActionError(error, "画面の削除")),
        );
      },
    });
  return (
    <>
      <Row icon="✕" title="この画面を消す" sub="確かめてから消します" tone="danger" onClick={confirm} />
      {dialog}
    </>
  );
}

export function BoardEditPage({ dashboardId }: { dashboardId: string }) {
  const { data: dashboard } = useDashboard(dashboardId);
  if (!dashboard) {
    return (
      <Screen title="画面の名前と説明">
        <Loading />
      </Screen>
    );
  }
  return <BoardEditBody dashboard={dashboard} />;
}

function BoardEditBody({ dashboard }: { dashboard: DashboardDetail }) {
  const dashboardId = dashboard.id;
  const { data: dashboards } = useDashboards();
  const save = useSaveDashboard(dashboardId);
  const { renameTo, error } = useDashboardActions(dashboards ?? []);
  const { cycleExcluded, update } = useKioskStore();
  const [name, setName] = useState(dashboard.name);
  const [description, setDescription] = useState(dashboard.description ?? "");
  const [base] = useState(() => ({ name: dashboard.name, description: dashboard.description ?? "" }));
  const changed = name.trim() !== base.name || description !== base.description;
  const { leave, dialog } = useDraftGuard(changed);
  const shown = !cycleExcluded.includes(dashboardId);
  const [saving, setSaving] = useState(false);
  const [nameMissing, setNameMissing] = useState(false);
  const submit = async () => {
    setNameMissing(!name.trim());
    if (!name.trim()) return;
    if (!changed) return leave();
    setSaving(true);
    await saveChanges();
    setSaving(false);
  };
  const saveChanges = async () => {
    if (!(await renameTo(dashboard, name.trim()))) return;
    if (description !== base.description) {
      const saved = await save.mutateAsync({ description }).then(
        () => true,
        () => false,
      );
      if (!saved) return;
    }
    useEditorStore.getState().showToast("保存しました");
    leave();
  };
  return (
    <Screen title="画面の名前と説明">
      <Field label="名前">
        <input aria-label="名前" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} className={INPUT} />
      </Field>
      <Field label="説明">
        <input aria-label="説明" value={description} maxLength={500} placeholder="なくてもよい" onChange={(event) => setDescription(event.target.value)} className={INPUT} />
      </Field>
      <Choices
        label="壁掛けの自動切り替えに出す（このスマホだけ）"
        options={[
          { value: true, label: "出す" },
          { value: false, label: "出さない" },
        ]}
        value={shown}
        onChange={(next) => update({ cycleExcluded: next ? cycleExcluded.filter((id) => id !== dashboardId) : [...cycleExcluded, dashboardId] })}
      />
      <ErrorText>{nameMissing ? "名前を入れてください。" : error ?? (save.isError ? describeActionError(save.error, "説明の保存") : null)}</ErrorText>
      <Stack>
        <Button tone="primary" disabled={saving} onClick={() => void submit()}>
          {saving ? "保存しています…" : "保存する"}
        </Button>
      </Stack>
      {dialog}
    </Screen>
  );
}
