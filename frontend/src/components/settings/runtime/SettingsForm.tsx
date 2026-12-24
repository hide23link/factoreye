/**
 * 受信の設定の中身（切り替え・つまみ・札）。form が null の間（錠が閉まっている間）は、サーバーの今の値を、直せない状態で出す。
 *
 * 【誰が使うか】RuntimeSettingsPanel.tsx。
 * 【引数（props）】current=サーバーの今の値、form=直している途中の値、newKey=作った取り込みキー（未保存）、
 * onChange=直したとき、onNewKey=「新しい鍵」を置いたとき、onDropNewKey=作った鍵を外したとき。
 */
import type { ReactNode } from "react";

import { useDropTarget } from "../../../lib/grab/use-drop-target";
import { toForm, type RuntimeForm } from "../../../lib/runtime-settings";
import type { RuntimeSettings } from "../../../types";
import { Chip } from "../../grab/Chip";
import { Dial } from "../../grab/Dial";
import { SlideSwitch } from "../../grab/SlideSwitch";

const NEW_KEY_KIND = "newIngestKey";
const inputClass = "mt-1 block min-h-11 w-full rounded border border-gray-300 px-2 text-sm font-normal disabled:bg-gray-100";

interface Props {
  current: RuntimeSettings;
  form: RuntimeForm | null;
  newKey: string | null;
  onChange: (form: RuntimeForm) => void;
  onNewKey: () => void;
  onDropNewKey: () => void;
}

/** 1 つの項目の箱（見出し・操作・説明） */
function Box({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col items-start gap-2 rounded-xl border border-gray-200 bg-white p-3">
      <h3 className="max-w-full text-sm font-bold text-gray-900 [overflow-wrap:anywhere]">{title}</h3>
      {children}
      {note && <p className="text-xs text-gray-500">{note}</p>}
    </section>
  );
}

/** 取り込みキー。値は表示せず、新しく作ったキーだけを、保存の前に控えられるように出す */
function KeyBox({ current, editing, newKey, onNewKey, onDropNewKey }: { current: RuntimeSettings; editing: boolean; newKey: string | null; onNewKey: () => void; onDropNewKey: () => void }) {
  const drop = useDropTarget({ accepts: (payload) => payload.kind === NEW_KEY_KIND, onDrop: onNewKey, disabled: !editing });
  return (
    <Box title="取り込みキー（INGEST_API_KEY）" note="機器が値を送るときの合言葉（X-API-Key ヘッダー）。替えると、機器すべての書き直しが必要です。">
      <input
        aria-label="取り込みキー"
        readOnly
        value={newKey ?? (current.ingestApiKeyConfigured ? "••••••••••••••••••••••••（設定済み）" : "（未設定）")}
        className="block w-full rounded border border-gray-300 bg-gray-100 px-2 py-1.5 font-mono text-sm text-gray-500"
      />
      <div {...drop.props} data-grab-own className={`flex min-h-14 w-full flex-wrap items-center gap-2 rounded-xl border-2 border-dashed border-gray-300 p-2 ${drop.className}`}>
        {newKey ? (
          <Chip attached payload={{ kind: "madeKey", id: "madeKey", label: "🔑 新しい鍵" }} onDragOut={onDropNewKey} onRemove={onDropNewKey} />
        ) : (
          <span className="text-sm text-gray-500">今の鍵を使用中</span>
        )}
      </div>
      {editing && !newKey && <Chip payload={{ kind: NEW_KEY_KIND, id: NEW_KEY_KIND, label: "新しい鍵を作る" }} onTap={onNewKey} />}
      {newKey && (
        <p className="text-xs text-amber-700">
          保存すると、キーを入れている機器すべてを書き直すまで、取り込みが 401 になります。保存後はこのキーを表示できないので、先に控えてください。
        </p>
      )}
    </Box>
  );
}

export function SettingsForm({ current, form, newKey, onChange, onNewKey, onDropNewKey }: Props) {
  const editing = form !== null;
  const values = form ?? toForm(current);
  const update = (patch: Partial<RuntimeForm>) => onChange({ ...values, ...patch });
  const toggle = (label: string, value: boolean, names: [string, string], set: (value: boolean) => void) => (
    <SlideSwitch
      label={label}
      value={value}
      options={[
        { value: false, label: names[0] },
        { value: true, label: names[1] },
      ]}
      disabled={!editing}
      onChange={set}
    />
  );
  // 空欄は空欄のまま持つ（保存のときにサーバーが検査する）
  const numberDial = (label: string, value: string, set: (value: string) => void, min: number) => (
    <Dial label={label} min={min} value={value === "" ? null : Number(value)} emptyText="未入力" disabled={!editing} onChange={(next) => set(next === null ? "" : String(next))} />
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
        <Box title="受け取りに鍵が要るか（INGEST_AUTH）" note="鍵なしは、取り込みの口を社内の LAN などに限定した運用だけで使ってください。">
          <SlideSwitch
            label="受け取りに鍵が要るか"
            value={values.ingestAuth}
            options={[
              { value: "key", label: "鍵が要る" },
              { value: "off", label: "鍵なし" },
            ]}
            disabled={!editing}
            onChange={(ingestAuth) => update({ ingestAuth })}
          />
        </Box>
        <KeyBox current={current} editing={editing} newKey={newKey} onNewKey={onNewKey} onDropNewKey={onDropNewKey} />
        <Box title="知らないセンサーが来たら（INGEST_AUTO_CREATE）" note="自動で作ると、打ち間違いの ID でもセンサーができます。">
          {toggle("知らないセンサーが来たら", values.ingestAutoCreate, ["受け取らない", "自動で作る"], (ingestAutoCreate) => update({ ingestAutoCreate }))}
          {numberDial("作る数の上限", values.ingestAutoCreateMaxSensors, (ingestAutoCreateMaxSensors) => update({ ingestAutoCreateMaxSensors }), 1)}
        </Box>
        <Box title="測定した時刻（INGEST_DEVICE_TIME）" note="機器の時計が NTP で合っているときだけ「機器の時刻」にします。">
          {toggle("測定した時刻", values.ingestDeviceTime, ["届いた時刻", "機器の時刻"], (ingestDeviceTime) => update({ ingestDeviceTime }))}
        </Box>
        <Box title="外部連携の送り先（WEBHOOK_ALLOW_PRIVATE_NETWORKS）" note="社内 LAN の n8n などへ送るときだけ「社内も許す」にします（http・プライベート IP）。">
          {toggle("外部連携の送り先", values.webhookAllowPrivateNetworks, ["社外だけ", "社内も許す"], (webhookAllowPrivateNetworks) => update({ webhookAllowPrivateNetworks }))}
        </Box>
        <Box title="混みすぎを防ぐ" note="上限は同じ接続元から数えます（例: 100/minute、off で解除）。照合を覚えておく秒数は 0 で無効です。">
          <label className="w-full text-sm">
            取り込みの上限（INGEST_RATE_LIMIT）
            <input value={values.ingestRateLimit} disabled={!editing} onChange={(e) => update({ ingestRateLimit: e.target.value })} className={inputClass} />
          </label>
          {numberDial("照合を覚えておく秒数", values.ingestCacheSeconds, (ingestCacheSeconds) => update({ ingestCacheSeconds }), 0)}
        </Box>
        <Box title="画面のアドレス（FRONTEND_URL）">
          <input type="url" aria-label="画面のアドレス" value={values.frontendUrl} disabled={!editing} onChange={(e) => update({ frontendUrl: e.target.value })} className={inputClass} />
        </Box>
      </div>
      <p className="text-xs text-gray-500">
        🔒 JWT_SECRET・データベースのパスワードは、安全のためこの画面には表示も変更もできません（<code>.env</code> を直接編集してください）。
      </p>
    </div>
  );
}
