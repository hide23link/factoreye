/**
 * 設定の入口と、「いつも使う」項目: センサーの一覧・通知・ダッシュボード・表示（明るさ）。
 * 出す項目は、PC と同じく OSS 版と SaaS 版で違う。
 *
 * 【誰が使うか】PhoneApp（下のメニューの「設定」）と PageView。
 */
import { useState } from "react";

import { useDashboard, useDashboards, useNotificationSettings } from "../../hooks/queries";
import { useDashboardActions } from "../../hooks/useDashboardActions";
import { useDisplayDefault } from "../../hooks/useDisplayDefault";
import { useNotificationForm } from "../../hooks/useNotificationForm";
import { logout } from "../../lib/api";
import { SENSOR_KIND_LABEL, guessSensorKind, type SensorKind } from "../../lib/sensor-kind";
import { filterCounts, groupByDevice, matchesFilter, matchesQuery, type ListFilter } from "../../lib/sensor-list";
import { useAuthStore } from "../../store/useAuthStore";
import { useThemeStore } from "../../store/useThemeStore";
import { useUiStore } from "../../store/useUiStore";
import type { NotificationSettings } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { BoardEditPage, DeleteBoardRow, NewBoardButton } from "./BoardPages";
import { go, home } from "./nav";
import type { SettingsName } from "./pages";
import { SensorSub } from "./SensorSub";
import { Button, Choices, ErrorText, Field, Head, INPUT, Loading, Row, Say, Screen, Stack, Stepper } from "./ui";
import { useAsk } from "./useAsk";
import { useDraftGuard } from "./useDraftGuard";
import { useSensorLives } from "./useSensorLives";

const IS_MULTI_TENANT = import.meta.env.VITE_AUTH_MODE === "multi_tenant";

interface Item {
  page: SettingsName | "alarms";
  title: string;
  sub: string;
  icon: string;
  only?: "oss" | "saas";
}

const MENU: { group: string; items: Item[] }[] = [
  {
    group: "いつも使う",
    items: [
      { page: "sensorList", title: "センサー", sub: "名前・アラームを出す値", icon: "🌡" },
      { page: "alarms", title: "アラームの記録", sub: "出た警報と確認", icon: "⚠" },
      { page: "notify", title: "通知", sub: "警報を Discord に知らせる", icon: "🔔" },
      { page: "dashboards", title: "ダッシュボード", sub: "画面を作る・並べる・消す", icon: "▤" },
      { page: "lines", title: "ライン", sub: "工程とセンサーの登録・勤務時間", icon: "⇉" },
      { page: "display", title: "表示", sub: "画面の明るさ", icon: "◐" },
    ],
  },
  {
    group: "つなぐ",
    items: [
      { page: "devices", title: "機器と送信キー", sub: "データを送る機器とキー", icon: "📟", only: "oss" },
      { page: "runtime", title: "受信の設定", sub: "データの受け取り方", icon: "⇩", only: "oss" },
      { page: "webhooks", title: "Webhook（外部連携）", sub: "ほかのシステムに知らせる", icon: "↗" },
    ],
  },
  {
    group: "守る・移す",
    items: [
      { page: "backup", title: "バックアップ", sub: "データの控え", icon: "⛁", only: "oss" },
      { page: "migration", title: "データ移行", sub: "別のサーバーへ引っ越し", icon: "⇆" },
      { page: "passkeys", title: "ログイン端末", sub: "パスキーとログイン", icon: "🔑", only: "saas" },
    ],
  },
];

export function SettingsHome() {
  const me = useAuthStore((s) => s.me);
  const shown = (item: Item) => !item.only || item.only === (IS_MULTI_TENANT ? "saas" : "oss");
  return (
    <Screen title="設定">
      {MENU.map(({ group, items }) => (
        <section key={group} aria-label={group}>
          <Head>{group}</Head>
          <Stack>
            {items.filter(shown).map((item) => (
              <Row key={item.page} icon={item.icon} title={item.title} sub={item.sub} onClick={() => go({ name: item.page })} />
            ))}
          </Stack>
        </section>
      ))}
      {IS_MULTI_TENANT && me && (
        <section aria-label="ログイン中">
          <Head>ログイン中</Head>
          <Stack>
            <Say>
              {me.workspaceName}（{me.plan}）
            </Say>
            <Button onClick={() => void logout()}>ログアウト</Button>
          </Stack>
        </section>
      )}
    </Screen>
  );
}

const FILTERS: { value: ListFilter; label: string }[] = [
  { value: "all", label: "すべて" },
  { value: "receiving", label: "受信中" },
  { value: "stopped", label: "止まっている" },
  { value: "outside", label: "範囲の外" },
];
const PAGE_SIZE = 50;

export function SensorListPage() {
  const { sensors, isError, refetch, liveOf } = useSensorLives();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ListFilter>("all");
  const [kind, setKind] = useState<SensorKind | "all">("all");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const all = sensors ?? [];
  const counts = filterCounts(all, new Map(all.map((sensor) => [sensor.id, liveOf(sensor)])), query);
  const matched = all.filter((sensor) => matchesQuery(sensor, query) && matchesFilter(filter, sensor, liveOf(sensor)) && (kind === "all" || guessSensorKind(sensor) === kind));
  const groups = groupByDevice(matched.slice(0, limit));
  return (
    <Screen title="センサー">
      <Say>直したいセンサーを押してください。</Say>
      <Stack>
        <Button tone="primary" onClick={() => go({ name: "newSensor" })}>
          ＋ センサーを追加
        </Button>
      </Stack>
      <Field label="名前で探す">
        <input type="search" aria-label="名前で探す" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="名前・キー・機器" className={INPUT} />
      </Field>
      <div className="mb-2.5 grid grid-cols-2 gap-2">
        {FILTERS.map(({ value, label }) => (
          <Button key={value} tone={filter === value ? "on" : "plain"} pressed={filter === value} onClick={() => setFilter(value)}>
            {label} {counts[value]}
          </Button>
        ))}
      </div>
      <Choices
        label="種類"
        options={[{ value: "all" as const, label: "全種類" }, ...(Object.entries(SENSOR_KIND_LABEL) as [SensorKind, string][]).map(([value, label]) => ({ value, label }))]}
        value={kind}
        onChange={setKind}
      />
      {!sensors && (isError ? <ErrorNotice message="センサーの一覧を取得できませんでした。" onRetry={() => void refetch()} /> : <Loading />)}
      {groups.map((group) => (
        <section key={group.key} aria-label={group.title}>
          {(groups.length > 1 || group.key !== "none") && <Head>{group.line ? `${group.title} · ${group.line}` : group.title}</Head>}
          <Stack>
            {group.sensors.map((sensor) => (
              <Row key={sensor.id} title={sensor.name} sub={<SensorSub sensor={sensor} live={liveOf(sensor)} />} onClick={() => go({ name: "sensor", id: sensor.id })} />
            ))}
          </Stack>
        </section>
      ))}
      {sensors && matched.length === 0 && <Say>{all.length === 0 ? "まだセンサーが登録されていません。" : "該当するセンサーはありません。"}</Say>}
      {matched.length > limit && (
        <Button onClick={() => setLimit((n) => n + PAGE_SIZE)} className="w-full">
          もっと見る（残り {matched.length - limit} 件）
        </Button>
      )}
    </Screen>
  );
}

export function NotifyPage() {
  const { data, isLoading, isError, refetch } = useNotificationSettings();
  return (
    <Screen title="通知">
      {isLoading && <Loading />}
      {!isLoading && !data && isError && <ErrorNotice message="通知設定を取得できませんでした。" onRetry={() => void refetch()} />}
      {data && <NotifyForm data={data} />}
    </Screen>
  );
}

function NotifyForm({ data }: { data: NotificationSettings }) {
  const form = useNotificationForm(data);
  const changed =
    form.webhookUrlCritical !== data.discordWebhookUrlCritical ||
    form.webhookUrlWarning !== data.discordWebhookUrlWarning ||
    form.enabled !== data.enabled ||
    form.repeatEnabled !== data.criticalRepeatEnabled ||
    form.repeatIntervalMinutes !== data.criticalRepeatIntervalMinutes;
  const { dialog } = useDraftGuard(changed);
  const url = (label: string, value: string, onChange: (value: string) => void) => (
    <Field label={label}>
      <input type="url" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} placeholder="Discord の Webhook URL" className={INPUT} />
    </Field>
  );
  return (
    <>
      <Say>警報を Discord に知らせます。「連携サービス」→「ウェブフック」で作った URL を貼ります。</Say>
      <Choices
        label="通知"
        options={[
          { value: true, label: "知らせる" },
          { value: false, label: "知らせない" },
        ]}
        value={form.enabled}
        onChange={form.setEnabled}
      />
      {url("■ 危険（重故障）の送り先 URL", form.webhookUrlCritical, form.setWebhookUrlCritical)}
      {url("▲ 注意（軽故障）の送り先 URL（音なしで届く）", form.webhookUrlWarning, form.setWebhookUrlWarning)}
      <Choices
        label="危険が続くとき、もう一度知らせる"
        options={[
          { value: false, label: "送らない" },
          { value: true, label: "送る" },
        ]}
        value={form.repeatEnabled}
        onChange={form.setRepeatEnabled}
      />
      {form.repeatEnabled && (
        <Stepper label="知らせる間隔" unit="分" value={form.repeatIntervalMinutes} min={1} step={5} required onChange={(v) => form.setRepeatIntervalMinutes(v ?? 30)} />
      )}
      <ErrorText>{form.error}</ErrorText>
      {form.saved && <Say>保存しました</Say>}
      <Stack>
        <Button tone="primary" disabled={form.saveMutation.isPending} onClick={() => form.saveMutation.mutate()}>
          保存する
        </Button>
      </Stack>
      {dialog}
    </>
  );
}

export function DashboardsPage() {
  const { data: dashboards } = useDashboards();
  return (
    <Screen title="ダッシュボード">
      <Say>画面の一覧です。押すと、開く・直す・並べる・消すができます。</Say>
      {!dashboards && <Loading />}
      <Stack>
        {dashboards?.map((dashboard) => (
          <Row key={dashboard.id} title={dashboard.name} sub={dashboard.description} onClick={() => go({ name: "dashboard", dashboardId: dashboard.id })} />
        ))}
        <NewBoardButton tone="primary" />
      </Stack>
    </Screen>
  );
}

export function DashboardPage({ dashboardId }: { dashboardId: string }) {
  const { data: dashboard } = useDashboard(dashboardId);
  const { data: dashboards } = useDashboards();
  const { moveTo, error } = useDashboardActions(dashboards ?? []);
  const [editing, setEditing] = useState(false);
  const index = dashboards?.findIndex((d) => d.id === dashboardId) ?? -1;
  if (editing) return <BoardEditPage dashboardId={dashboardId} />;
  if (!dashboard) return <Screen title="ダッシュボード"><Loading /></Screen>;
  return (
    <Screen title={dashboard.name}>
      <Stack>
        <Row
          icon="▤"
          title="この画面を開く"
          onClick={() => {
            useUiStore.getState().switchDashboard(dashboardId);
            home();
          }}
        />
        <Row icon="✎" title="名前・説明を変える" sub={dashboard.description} onClick={() => setEditing(true)} />
        <Row icon="↑" title="一覧で上へ" right=" " disabled={index <= 0} onClick={() => moveTo(dashboardId, index - 1)} />
        <Row icon="↓" title="一覧で下へ" right=" " disabled={index < 0 || index >= (dashboards?.length ?? 0) - 1} onClick={() => moveTo(dashboardId, index + 1)} />
        <DeleteBoardRow dashboard={dashboard} />
      </Stack>
      {index >= 0 && <Say>一覧の {index + 1} 番目です。</Say>}
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}

export function DisplayPage() {
  const mode = useThemeStore((s) => s.mode);
  const setMode = useThemeStore((s) => s.setMode);
  const { saveDefault, error } = useDisplayDefault();
  const { ask, dialog } = useAsk();
  return (
    <Screen title="表示">
      <Choices
        label="この端末の明るさ"
        options={[
          { value: "dark" as const, label: "暗い" },
          { value: "light" as const, label: "明るい" },
          { value: "system" as const, label: "端末に合わせる" },
        ]}
        value={mode}
        onChange={setMode}
      />
      <Say>これは、このスマホだけに効きます。壁掛けの画面は、いつも暗く表示します。</Say>
      <Stack>
        <Button onClick={() => ask({ title: "全員の初期値を変えますか？", message: "明るさを選んでいない端末が、今の明るさで始まります。", yes: "変える", run: () => saveDefault.mutate(mode) })}>
          今の明るさを全員の初期値にする
        </Button>
      </Stack>
      {saveDefault.isSuccess && <Say>保存しました</Say>}
      <ErrorText>{error}</ErrorText>
      {dialog}
    </Screen>
  );
}
