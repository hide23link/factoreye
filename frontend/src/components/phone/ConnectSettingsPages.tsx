/**
 * 設定の「つなぐ」: 機器と送信キー・受信の設定（どちらも OSS 版）・Webhook（外部連携）。
 * 保存の処理は PC と同じ hooks。壊す操作（失効・削除・所属・再起動）は確かめる。
 *
 * 【誰が使うか】PageView。
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";

import { useDevices, useRuntimeSettings, useSensors, useWebhookSubscriptions } from "../../hooks/queries";
import { useDeviceActions } from "../../hooks/useDeviceActions";
import { isUnlockValid, useRuntimeEditor } from "../../hooks/useRuntimeEditor";
import { useCreateWebhook, useWebhookActions } from "../../hooks/useWebhookActions";
import { useEditorStore } from "../../store/useEditorStore";
import { describeWebhookError } from "../../lib/errors";
import { generateIngestKey, toForm, type RuntimeForm } from "../../lib/runtime-settings";
import { formatLastReceived } from "../../lib/time";
import type { Device, DeviceCreated, RuntimeSettings, WebhookEventType, WebhookSubscription } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { AddDeviceForm, KeyDialog } from "../settings/devices/DeviceForms";
import { NoticeBox, PasswordChange, UnlockDialog } from "../settings/RuntimeSettingsPanel";
import { back, go, useLeaveGuard } from "./nav";
import { Button, Choices, ErrorText, Field, Head, INPUT, Loading, Row, Say, Screen, Stack, Stepper } from "./ui";
import { useAsk } from "./useAsk";
import { useDraftGuard } from "./useDraftGuard";

export function DevicesPage() {
  const { data: devices, isError, refetch } = useDevices();
  return (
    <Screen title="機器と送信キー">
      <Say>データを送ってくる機器です。機器ごとのキーは、漏れたらその機器だけ止められます。</Say>
      {!devices && (isError ? <ErrorNotice message="機器の一覧を取得できませんでした。" onRetry={() => void refetch()} /> : <Loading />)}
      <Stack>
        {devices?.map((device) => (
          <Row
            key={device.id}
            title={device.name}
            sub={`${device.revokedAt === null ? "キー有効" : "キー失効"}・センサー ${device.sensors.length}・最後の受信 ${formatLastReceived(device.lastReceivedAt)}`}
            onClick={() => go({ name: "device", id: device.id })}
          />
        ))}
        {devices?.length === 0 && <Say>機器がありません。</Say>}
        <Button tone="primary" onClick={() => go({ name: "newDevice" })}>
          ＋ 機器を追加してキーを出す
        </Button>
      </Stack>
    </Screen>
  );
}

export function NewDevicePage() {
  const queryClient = useQueryClient();
  const [created, setCreated] = useState<DeviceCreated | null>(null);
  // キーは 1 回しか出せないので、作っている間と小窓が出ている間は、端末の「戻る」を受け付けない
  const shown = useRef(false);
  shown.current = created !== null;
  useLeaveGuard(
    useCallback(() => {
      if (shown.current) return true;
      if (queryClient.isMutating() === 0) return false;
      useEditorStore.getState().showToast("キーを作っています。終わるまで待ってください");
      return true;
    }, [queryClient]),
  );
  return (
    <Screen title="機器を追加">
      <div className="phone-form">
        <AddDeviceForm
          onCancel={back}
          onCreated={(device) => {
            setCreated(device);
            void queryClient.invalidateQueries({ queryKey: ["devices"] });
          }}
        />
        {/* キーは、この小窓でしか見られない。「控えました」にチェックするまで閉じられない */}
        {created && (
          <KeyDialog
            created={created}
            onClose={() => {
              shown.current = false;
              back();
            }}
          />
        )}
      </div>
    </Screen>
  );
}

export function DevicePage({ id }: { id: string }) {
  const { data: devices } = useDevices();
  const device = devices?.find((d) => d.id === id);
  if (!device) return <Screen title="機器">{devices ? <Say>この機器はありません。</Say> : <Loading />}</Screen>;
  return <DeviceBody device={device} />;
}

function DeviceBody({ device }: { device: Device }) {
  const { data: sensors } = useSensors();
  const { error, attach, revoke, remove } = useDeviceActions(device);
  const { ask, dialog } = useAsk();
  const active = device.revokedAt === null;
  const unattached = (sensors ?? []).filter((sensor) => !sensor.deviceId);
  const askAttach = (ingestKey: string) => {
    const sensor = unattached.find((s) => s.ingestKey === ingestKey);
    if (!sensor) return;
    ask({
      title: "機器に所属させますか",
      message: `センサー「${sensor.name}」を機器 ${device.name} に所属させます。以後はこの機器のキーでしか送れなくなります。画面からは外せません。`,
      yes: "所属させる",
      run: () => attach.mutate(sensor.ingestKey),
    });
  };
  const askRevoke = () =>
    ask({ title: "キーを失効しますか", message: `機器 ${device.name} のキーを失効します。この機器からの送信は 401 になります。元に戻せません。`, yes: "失効する", run: () => revoke.mutate() });
  const askDelete = () =>
    ask({
      title: "機器を削除しますか",
      message: `機器 ${device.name} を削除します。所属していたセンサーと測定値は消えず、「機器なし」に戻ります。元に戻せません。`,
      yes: "削除する",
      run: () => remove.mutate(undefined, { onSuccess: back }),
    });
  return (
    <Screen title={device.name}>
      <Say>{active ? "キーは有効です。" : "キーは失効しています。再開するときは、新しい機器として作り直します。"}</Say>
      <p className="mb-2 text-xs text-gray-500">
        キーの目印: {device.keyHint ? `${device.keyHint}••••` : "なし"}{"\u3000"}系統: {device.line ?? "なし"}{"\u3000"}最後の受信: {formatLastReceived(device.lastReceivedAt)}
      </p>
      <Head>この機器のセンサー</Head>
      {device.sensors.length === 0 && <Say>ありません</Say>}
      {device.sensors.map((key) => (
        <Say key={key}>{sensors?.find((s) => s.ingestKey === key)?.name ?? key}</Say>
      ))}
      {active && (
        <Field label="センサーを所属させる（あとで外せません）">
          <select aria-label="センサーを所属させる" value="" onChange={(event) => askAttach(event.target.value)} className={INPUT}>
            <option value="">選ぶ…</option>
            {unattached.map((sensor) => (
              <option key={sensor.id} value={sensor.ingestKey}>
                {sensor.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <ErrorText>{error}</ErrorText>
      <Stack>
        {active ? (
          <Button tone="danger" onClick={askRevoke}>
            キーを失効する
          </Button>
        ) : (
          <Button tone="danger" onClick={askDelete}>
            この機器を削除する
          </Button>
        )}
      </Stack>
      {dialog}
    </Screen>
  );
}

export function RuntimePage() {
  const { data, isLoading, isError, refetch } = useRuntimeSettings();
  return (
    <Screen title="受信の設定">
      {isLoading && <Loading />}
      {!isLoading && !data && isError && <ErrorNotice message="設定を取得できませんでした。" onRetry={() => void refetch()} />}
      {data && <RuntimeBody data={data} />}
    </Screen>
  );
}

function RuntimeBody({ data }: { data: RuntimeSettings }) {
  const editor = useRuntimeEditor(data);
  const [askPassword, setAskPassword] = useState(false);
  const { ask, dialog } = useAsk();
  const restart = (run: () => void) => () => ask({ title: "再起動しますか", message: "バックエンドが再起動します。少しの間、受信が止まります。", yes: "再起動する", run });
  return (
    <>
      <Say>機器からの取り込みの設定です（サーバーの .env）。変えるには、管理パスワードを入れます。</Say>
      {editor.restarting && <Say>⏳ 再起動しています…戻ったら自動で表示を更新します。</Say>}
      {editor.notice && <NoticeBox notice={editor.notice} />}
      {data.fileChanged && !editor.restarting && (
        <Stack>
          <Say>設定ファイル（.env）が、起動したあとに書き換えられています。下は反映前の値です。</Say>
        </Stack>
      )}
      {!data.passwordConfigured && <Say>管理パスワードが未設定のため、画面からは変えられません。サーバーで ./factoreye.sh set-password を実行してください。</Say>}
      {editor.form ? (
        <>
          <RuntimeFields form={editor.form} onChange={editor.setForm} />
          <Field label="取り込みキー（INGEST_API_KEY）">
            {editor.newKey ? (
              <>
                <p className="mb-1 break-all rounded-[10px] border border-gray-300 bg-white p-2 font-mono text-sm">{editor.newKey}</p>
                <p className="mb-2 text-xs text-amber-600">保存すると、機器すべての書き直しが要ります。保存後は表示できないので、控えてください。</p>
                <Button onClick={() => editor.setNewKey(null)} className="w-full">
                  新しい鍵をやめる
                </Button>
              </>
            ) : (
              <Button onClick={() => editor.setNewKey(generateIngestKey())} className="w-full">
                新しい鍵を作る
              </Button>
            )}
          </Field>
          <Stack>
            <Button tone="primary" onClick={restart(() => void editor.save())}>
              保存して再起動する
            </Button>
            <Button onClick={editor.stopEditing}>変えずに閉じる</Button>
          </Stack>
          <div className="phone-form">
            <PasswordChange onChange={(password) => void editor.changePassword(password)} />
          </div>
        </>
      ) : (
        <>
          <CurrentValues data={data} />
          <Stack>
            <Button tone="primary" disabled={!data.passwordConfigured || editor.restarting} onClick={() => (isUnlockValid(editor.unlock) ? editor.startEditing() : setAskPassword(true))}>
              パスワードを入れて変える
            </Button>
            <Button disabled={!data.passwordConfigured || editor.restarting} onClick={restart(() => void editor.reflect())}>
              設定ファイルを直接直したので反映
            </Button>
          </Stack>
        </>
      )}
      {askPassword && (
        <div className="phone-form">
          <UnlockDialog
            onCancel={() => setAskPassword(false)}
            onUnlocked={(result) => {
              editor.setUnlocked(result);
              setAskPassword(false);
              editor.startEditing();
            }}
          />
        </div>
      )}
      {dialog}
    </>
  );
}

function CurrentValues({ data }: { data: RuntimeSettings }) {
  const values = toForm(data);
  const rows = [
    ["受け取りに鍵が要るか", values.ingestAuth === "key" ? "鍵が要る" : "鍵なし"],
    ["知らないセンサー", values.ingestAutoCreate ? `自動で作る（上限 ${values.ingestAutoCreateMaxSensors}）` : "受け取らない"],
    ["測定した時刻", values.ingestDeviceTime ? "機器の時刻" : "届いた時刻"],
    ["外部連携の送り先", values.webhookAllowPrivateNetworks ? "社内も許す" : "社外だけ"],
    ["取り込みの上限", values.ingestRateLimit],
    ["照合を覚える秒数", values.ingestCacheSeconds],
    ["画面のアドレス", values.frontendUrl],
  ];
  return (
    <dl className="mb-3 rounded-[10px] border border-gray-300 bg-white p-2.5">
      {rows.map(([label, value]) => (
        <div key={label} className="mb-1">
          <dt className="text-xs text-gray-500">{label}</dt>
          <dd className="[overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function RuntimeFields({ form, onChange }: { form: RuntimeForm; onChange: (form: RuntimeForm) => void }) {
  const update = (patch: Partial<RuntimeForm>) => onChange({ ...form, ...patch });
  const yesNo = (label: string, value: boolean, names: [string, string], set: (value: boolean) => void) => (
    <Choices
      label={label}
      options={[
        { value: false, label: names[0] },
        { value: true, label: names[1] },
      ]}
      value={value}
      onChange={set}
    />
  );
  const number = (label: string, value: string, set: (value: string) => void, min: number) => (
    <Stepper label={label} value={value === "" ? null : Number(value)} min={min} empty="未入力" onChange={(next) => set(next === null ? "" : String(next))} />
  );
  return (
    <>
      <Choices
        label="受け取りに鍵が要るか"
        options={[
          { value: "key" as const, label: "鍵が要る" },
          { value: "off" as const, label: "鍵なし" },
        ]}
        value={form.ingestAuth}
        onChange={(ingestAuth) => update({ ingestAuth })}
      />
      {yesNo("知らないセンサーが来たら", form.ingestAutoCreate, ["受け取らない", "自動で作る"], (ingestAutoCreate) => update({ ingestAutoCreate }))}
      {number("作る数の上限", form.ingestAutoCreateMaxSensors, (ingestAutoCreateMaxSensors) => update({ ingestAutoCreateMaxSensors }), 1)}
      {yesNo("測定した時刻", form.ingestDeviceTime, ["届いた時刻", "機器の時刻"], (ingestDeviceTime) => update({ ingestDeviceTime }))}
      {yesNo("外部連携の送り先", form.webhookAllowPrivateNetworks, ["社外だけ", "社内も許す"], (webhookAllowPrivateNetworks) => update({ webhookAllowPrivateNetworks }))}
      <Field label="取り込みの上限（例: 100/minute、off で解除）">
        <input aria-label="取り込みの上限" value={form.ingestRateLimit} onChange={(event) => update({ ingestRateLimit: event.target.value })} className={INPUT} />
      </Field>
      {number("照合を覚えておく秒数", form.ingestCacheSeconds, (ingestCacheSeconds) => update({ ingestCacheSeconds }), 0)}
      <Field label="画面のアドレス（FRONTEND_URL）">
        <input type="url" aria-label="画面のアドレス" value={form.frontendUrl} onChange={(event) => update({ frontendUrl: event.target.value })} className={INPUT} />
      </Field>
    </>
  );
}

const EVENTS: { value: WebhookEventType; label: string }[] = [
  { value: "alarm.triggered", label: "アラームが発生するたび" },
  { value: "reading.received", label: "センサー値を受信するたび" },
];
const eventLabel = (type: WebhookEventType) => EVENTS.find((event) => event.value === type)?.label ?? type;

export function WebhooksPage() {
  const { data: webhooks, isError, refetch } = useWebhookSubscriptions();
  return (
    <Screen title="Webhook（外部連携）">
      <Say>出来事を、ほかのシステム（Zapier・Make・n8n など）に知らせます。</Say>
      {!webhooks && (isError ? <ErrorNotice message="Webhookの一覧を取得できませんでした。" onRetry={() => void refetch()} /> : <Loading />)}
      <Stack>
        {webhooks?.map((webhook) => (
          <Row key={webhook.id} title={webhook.url} sub={`${eventLabel(webhook.eventType)}・${webhook.enabled ? "送る" : "止めている"}`} onClick={() => go({ name: "webhook", id: webhook.id })} />
        ))}
        {webhooks?.length === 0 && <Say>送り先がまだありません。</Say>}
        <Button tone="primary" onClick={() => go({ name: "newWebhook" })}>
          ＋ 送り先を追加
        </Button>
      </Stack>
    </Screen>
  );
}

export function NewWebhookPage() {
  const [eventType, setEventType] = useState<WebhookEventType>("alarm.triggered");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const create = useCreateWebhook(back);
  const add = () => {
    if (!url.trim()) return setError("URLを入力してください");
    create.mutate({ eventType, url: url.trim() }, { onError: (e: Error) => setError(describeWebhookError(e, "Webhook の追加")) });
  };
  return (
    <Screen title="送り先を追加">
      <Choices label="知らせる出来事" options={EVENTS} value={eventType} onChange={setEventType} />
      <Field label="URL（https）">
        <input type="url" aria-label="URL" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://…" className={INPUT} />
      </Field>
      <ErrorText>{error}</ErrorText>
      <Stack>
        <Button tone="primary" disabled={create.isPending} onClick={add}>
          追加する
        </Button>
      </Stack>
    </Screen>
  );
}

export function WebhookPage({ id }: { id: string }) {
  const { data: webhooks } = useWebhookSubscriptions();
  const webhook = webhooks?.find((w) => w.id === id);
  if (!webhook) return <Screen title="送り先">{webhooks ? <Say>この送り先はありません。</Say> : <Loading />}</Screen>;
  return <WebhookBody webhook={webhook} />;
}

function WebhookBody({ webhook }: { webhook: WebhookSubscription }) {
  const { toggle, remove, changeUrl, error } = useWebhookActions(webhook);
  const { ask, dialog } = useAsk();
  const [url, setUrl] = useState(webhook.url);
  const [base] = useState(webhook.url);
  const guard = useDraftGuard(url.trim() !== base);
  const submit = async () => {
    if (url.trim() === base) return guard.leave();
    const saved = await changeUrl.mutateAsync(url.trim()).then(
      () => true,
      () => false,
    );
    if (!saved) return;
    useEditorStore.getState().showToast("保存しました");
    guard.leave();
  };
  const askDelete = () =>
    ask({ title: "Webhookを削除", message: `このWebhook（${webhook.url}）を削除しますか？再登録にはURLの入力が必要です。`, yes: "削除する", run: () => remove.mutate(undefined, { onSuccess: guard.leave }) });
  return (
    <Screen title="送り先">
      <Say>知らせる出来事：{eventLabel(webhook.eventType)}</Say>
      <Field label="URL（https）">
        <input type="url" aria-label="URL（https）" value={url} maxLength={2000} onChange={(event) => setUrl(event.target.value)} className={INPUT} />
      </Field>
      <Choices
        label="使う"
        options={[
          { value: true, label: "送る" },
          { value: false, label: "止める" },
        ]}
        value={webhook.enabled}
        onChange={(enabled) => enabled !== webhook.enabled && toggle.mutate()}
      />
      <ErrorText>{error}</ErrorText>
      <Stack>
        <Button tone="primary" disabled={changeUrl.isPending} onClick={() => void submit()}>
          保存する
        </Button>
        <Button tone="danger" onClick={askDelete}>
          削除する
        </Button>
      </Stack>
      {dialog}
      {guard.dialog}
    </Screen>
  );
}
