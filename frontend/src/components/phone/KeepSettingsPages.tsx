/**
 * 設定の「守る・移す」: バックアップ（OSS 版）・データ移行・ログイン端末（SaaS 版）。処理は PC と同じ hooks。
 *
 * 【誰が使うか】PageView。
 */
import { useMigrationStatus } from "../../hooks/queries";
import { TABLE_LABELS, useWorkspaceExport, useWorkspaceImport } from "../../hooks/useMigration";
import { formatDate, useKeptSessions, usePasskeys } from "../../hooks/usePasskeys";
import { describeActionError } from "../../lib/errors";
import { RECOVERY_URL } from "../../lib/recovery-url";
import { useAuthStore } from "../../store/useAuthStore";
import { useEditorStore } from "../../store/useEditorStore";
import { ErrorNotice } from "../ErrorNotice";
import { back, go } from "./nav";
import { Button, Choices, ErrorText, Field, Head, INPUT, Loading, Row, Say, Screen, Stack, TextInput } from "./ui";
import { useAsk } from "./useAsk";

export function BackupPage() {
  return (
    <Screen title="バックアップ">
      <Say>バックアップの中身を今のデータと比べ、無い行だけを戻せます（復旧ツール）。復旧ツールは、同じネットワーク（LAN）からだけ開けます。</Say>
      <Stack>
        {RECOVERY_URL ? (
          <Button tone="primary" onClick={() => window.open(RECOVERY_URL, "_blank", "noopener,noreferrer")}>
            復旧ツールを開く
          </Button>
        ) : (
          <Say>復旧ツールの URL が設定されていません（ビルド時の設定 VITE_RECOVERY_URL）。</Say>
        )}
      </Stack>
      <Head>復旧ツールでできること</Head>
      <ul className="list-disc pl-5">
        <li>バックアップの一覧と、壊れていないかの確認</li>
        <li>今のデータとの比較（件数の差）</li>
        <li>今のデータに無い行だけを足す（試算 → 確認 → 実行）</li>
        <li>R2 からの復旧</li>
      </ul>
    </Screen>
  );
}

export function MigrationPage() {
  const { data: status, isLoading } = useMigrationStatus();
  return (
    <Screen title="データ移行">
      {isLoading && <Loading />}
      {!isLoading && !status && <ErrorText>移行機能の状態を取得できませんでした</ErrorText>}
      {status && !status.canExport && !status.canImport && <Say>このサーバーでは移行機能を使えません。</Say>}
      {status?.canExport && <ExportPart selfHosted={status.mode === "self_hosted"} />}
      {status?.canImport && <ImportPart />}
      {status?.mode === "self_hosted" && (
        <p className="mt-3 text-xs text-gray-500">
          OSS 版と SaaS 版の間の移行は、復旧ツール（運営者向け）で行います。
          <a href="https://github.com/hide23link/factoreye/tree/main/tools/recovery" target="_blank" rel="noopener noreferrer" className="ml-1 inline-block min-h-11 py-3 text-blue-600 underline">
            tools/recovery の説明
          </a>
        </p>
      )}
    </Screen>
  );
}

function ExportPart({ selfHosted }: { selfHosted: boolean }) {
  const { exportMutation, error } = useWorkspaceExport();
  return (
    <>
      <Head>{selfHosted ? "このサーバーから持ち出す" : "書き出し（SaaS → OSS）"}</Head>
      <Say>{selfHosted ? "全データ（センサー・測定値・アラーム・画面・Webhook）をファイルにします。" : "このワークスペースのデータをファイルにします。ユーザー情報とログイン情報は含みません。"}</Say>
      <Stack>
        <Button disabled={exportMutation.isPending} onClick={() => exportMutation.mutate()}>
          {exportMutation.isPending ? "書き出し中..." : "データを書き出す"}
        </Button>
      </Stack>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

function Counts({ counts }: { counts: Record<string, number> }) {
  return (
    <ul className="mb-2">
      {Object.entries(counts).map(([table, count]) => (
        <li key={table}>
          {TABLE_LABELS[table] ?? table}: {count.toLocaleString("ja-JP")} 件
        </li>
      ))}
    </ul>
  );
}

function ImportPart() {
  const { file, changeFile, withNotifications, changeNotifications, preview, done, error, previewMutation, importMutation, busy } = useWorkspaceImport();
  const { ask, dialog } = useAsk();
  const confirmImport = () => ask({ title: "取り込みますか", message: "確認した内容を、このサーバーに取り込みます。画面からは元に戻せません。", yes: "取り込む", run: () => importMutation.mutate() });
  return (
    <>
      <Head>ほかのサーバーから取り込む</Head>
      <Say>SaaS 版などで書き出したファイル（.jsonl.gz）を選び、まず件数を確かめます。今のデータは消えません。</Say>
      <input type="file" aria-label="取り込むファイル" accept=".gz,application/gzip" onChange={(event) => changeFile(event.target.files?.[0] ?? null)} className="mb-3 block min-h-11 w-full text-sm" />
      <Choices
        label="通知の設定も一緒に（今の設定を上書き）"
        options={[
          { value: false, label: "移さない" },
          { value: true, label: "移す" },
        ]}
        value={withNotifications}
        onChange={changeNotifications}
      />
      <Stack>
        <Button disabled={!file || busy} onClick={() => previewMutation.mutate()}>
          {previewMutation.isPending ? "確認中..." : "内容を確認"}
        </Button>
      </Stack>
      {preview && (
        <Stack>
          <p className="font-bold">取り込める件数</p>
          <Counts counts={preview.counts} />
          <Button tone="primary" disabled={busy} onClick={confirmImport}>
            {importMutation.isPending ? "取り込み中..." : "この内容で取り込む"}
          </Button>
        </Stack>
      )}
      {done && (
        <Stack>
          <p className="font-bold text-green-600">取り込みが完了しました</p>
          <Counts counts={done.counts} />
        </Stack>
      )}
      <ErrorText>{error}</ErrorText>
      {dialog}
    </>
  );
}

/** メールのリンクだけで入ったときは、端末の管理はできない */
function useCanManage() {
  const method = useAuthStore((s) => s.me?.loginMethod);
  return method === "passkey" || method === "recover";
}

export function PasskeysPage() {
  const canManage = useCanManage();
  return (
    <Screen title="ログイン端末">
      {canManage ? <PasskeyList /> : <Say>メールのリンクでログインしているため、端末（パスキー）の追加・削除はできません。パスキーでログインし直してください。</Say>}
      <KeptSessions />
    </Screen>
  );
}

function PasskeyList() {
  const { passkeys, deviceName, setDeviceName, error, add } = usePasskeys();
  return (
    <>
      <Head>登録した端末（パスキー）</Head>
      {passkeys.isError && <ErrorNotice message="端末の一覧を取得できませんでした。" onRetry={() => void passkeys.refetch()} />}
      <Stack>
        {passkeys.data?.map((item) => (
          <Row key={item.id} title={item.name} sub={`登録 ${formatDate(item.createdAt)}・最後 ${formatDate(item.lastUsedAt)}`} onClick={() => go({ name: "passkey", id: item.id })} />
        ))}
        {passkeys.data?.length === 1 && <Say>端末が 1 台だけです。もう 1 台登録しておくと、失くしても入れます。</Say>}
      </Stack>
      <Field label="この端末の名前">
        <input aria-label="この端末の名前" value={deviceName} maxLength={50} onChange={(event) => setDeviceName(event.target.value)} className={INPUT} />
      </Field>
      <Stack>
        <Button tone="primary" disabled={add.isPending} onClick={() => add.mutate()}>
          ＋ この端末を追加
        </Button>
      </Stack>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

export function PasskeyPage({ id }: { id: string }) {
  const { passkeys, rename, remove, error } = usePasskeys();
  const { ask, dialog } = useAsk();
  const item = passkeys.data?.find((p) => p.id === id);
  if (!item) return <Screen title="端末">{passkeys.data ? <Say>この端末はありません。</Say> : <Loading />}</Screen>;
  const isLast = (passkeys.data?.length ?? 0) <= 1;
  const askDelete = () =>
    ask({ title: "端末を削除しますか？", message: `「${item.name}」のパスキーを削除します。その端末では、パスキーでログインできなくなります。`, yes: "削除する", run: () => remove.mutate(item.id, { onSuccess: back }) });
  return (
    <Screen title="端末">
      <TextInput label="名前" value={item.name} maxLength={50} required onDone={(name) => void rename.mutateAsync({ id: item.id, name }).catch((e: unknown) => useEditorStore.getState().showToast(describeActionError(e, "名前の変更")))} />
      <Stack>
        <Button tone="primary" onClick={back}>
          これでよい
        </Button>
        <Button tone="danger" disabled={isLast} onClick={askDelete}>
          この端末を削除
        </Button>
        {isLast && <Say>最後の 1 台は消せません。</Say>}
      </Stack>
      <ErrorText>{error}</ErrorText>
      {dialog}
    </Screen>
  );
}

function KeptSessions() {
  const { kept, deviceName, setDeviceName, confirming, setConfirming, error, keep, end } = useKeptSessions();
  const { ask, dialog } = useAsk();
  const askKeep = () =>
    ask({
      title: "この端末のログインを、期限なしにしますか？",
      message: "この端末を盗まれると、その人があなたの全権限で使い続けられます（「ログインを終了」するまで）。壁掛けの画面など、管理できる端末だけに使ってください。",
      yes: "ログインしたままにする",
      run: () => keep.mutate(),
    });
  const askEnd = (id: string, name: string) => ask({ title: "ログインを終了しますか", message: `「${name}」のログインを終了します。`, yes: "終了する", run: () => end.mutate(id) });
  return (
    <>
      <Head>ログインしたままにする（壁掛け用）</Head>
      <Say>ログインし直す人がいない端末のために、この端末のログインを期限なしにできます（通常は 180 日）。</Say>
      <Field label="この端末の名前（壁掛け用）">
        <input aria-label="壁掛け用の端末の名前" value={deviceName} maxLength={50} onChange={(event) => setDeviceName(event.target.value)} className={INPUT} />
      </Field>
      <Stack>
        <Button disabled={keep.isPending || confirming} onClick={() => (setConfirming(false), askKeep())}>
          この端末はログインしたままにする
        </Button>
        {kept.data?.map((item) => (
          <Row key={item.id} title={item.name || "（名前なし）"} sub={`開始 ${formatDate(item.startedAt)}・最後 ${formatDate(item.lastUsedAt)}`} right="終了" onClick={() => askEnd(item.id, item.name || "この端末")} />
        ))}
      </Stack>
      <ErrorText>{error}</ErrorText>
      {dialog}
    </>
  );
}
