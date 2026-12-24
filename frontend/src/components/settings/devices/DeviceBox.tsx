/**
 * 機器 1 台の箱。送信キー（鍵の札）と、持ち物のセンサーを出す。
 *
 * 操作: 「機器なし」のセンサーの札を箱へ運ぶと所属する。鍵の札を外へ出す（または「キーを失効」）と、
 * 確認してから失効する。失効した箱の帯を片付けへ運ぶ（または「この機器を削除」）と、確認してから削除する。
 * 所属を外す・別の機器へ移すのは、API が受け付けないので、画面には無い。
 *
 * 【誰が使うか】DevicesSettingsPanel.tsx。
 * 【引数（props）】device=機器。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { attachDeviceSensors, deleteDevice, revokeDevice } from "../../../lib/api";
import { describeDeviceError } from "../../../lib/errors";
import { useDropTarget } from "../../../lib/grab/use-drop-target";
import { useGrabSource } from "../../../lib/grab/use-grab-source";
import { formatLastReceived } from "../../../lib/time";
import type { Device } from "../../../types";
import { ConfirmDialog } from "../../ConfirmDialog";
import { Chip } from "../../grab/Chip";
import { KeyHint } from "./DeviceForms";

/** 運ぶセンサーの札の種類。id は Ingest Key */
export const SENSOR_KIND = "deviceSensor";

/** 所属付け・失効・削除の操作と、その結果の知らせ。失効と削除は元に戻せないので、確認の小窓を通す */
function useDeviceActions(device: Device) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<"revoke" | "delete" | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["devices"] });
    void queryClient.invalidateQueries({ queryKey: ["sensors"] });
  };
  const close = (message: string | null) => {
    setConfirming(null);
    setError(message);
  };
  const attach = useMutation({
    mutationFn: (ingestKey: string) => attachDeviceSensors(device.id, [ingestKey]),
    onSuccess: (result) => {
      refresh();
      // 見つからなかったセンサーがあれば、成功とは見せない
      setError(result.missing.length > 0 ? `見つからないセンサーがありました: ${result.missing.join("、")}` : null);
    },
    onError: (err) => setError(describeDeviceError(err, "センサーの所属付け")),
  });
  const revoke = useMutation({
    mutationFn: () => revokeDevice(device.id),
    onSuccess: () => {
      close(null);
      refresh();
    },
    onError: (err) => close(describeDeviceError(err, "キーの失効")),
  });
  const remove = useMutation({
    mutationFn: () => deleteDevice(device.id),
    onSuccess: () => {
      close(null);
      refresh();
    },
    onError: (err) => close(describeDeviceError(err, "機器の削除")),
  });
  return { error, setError, confirming, setConfirming, attach, revoke, remove };
}

type DeviceActions = ReturnType<typeof useDeviceActions>;

/** 鍵の場所。有効なら鍵の札、失効していれば削除の入口 */
function KeySlot({ device, onRevoke, onDelete }: { device: Device; onRevoke: () => void; onDelete: () => void }) {
  const buttonClass = "min-h-10 rounded border border-red-300 px-3 text-sm text-red-700 hover:bg-red-50";
  return (
    <div data-grab-own className="flex min-h-14 flex-wrap items-center gap-2 rounded-xl border-2 border-dashed border-gray-300 p-2">
      {device.revokedAt === null ? (
        <>
          <Chip
            attached
            payload={{ kind: "deviceKey", id: device.id, label: "🔑 送信キー" }}
            sub={<KeyHint hint={device.keyHint} />}
            onDragOut={onRevoke}
            onRemove={onRevoke}
          />
          <button type="button" onClick={onRevoke} className={buttonClass}>
            キーを失効
          </button>
        </>
      ) : (
        <>
          <span className="text-gray-500">鍵がないので、送信できません（失効済みです。再開するときは、新しい機器として作り直します）。</span>
          <button type="button" onClick={onDelete} className={buttonClass}>
            この機器を削除
          </button>
        </>
      )}
    </div>
  );
}

function DeviceConfirm({ device, actions }: { device: Device; actions: DeviceActions }) {
  const { confirming, setConfirming, revoke, remove } = actions;
  if (confirming === "revoke") {
    return (
      <ConfirmDialog
        title="キーを失効しますか"
        message={`機器 ${device.name} のキーを失効します。この機器からの送信は 401 になります。元に戻せません。`}
        confirmLabel="失効する"
        pending={revoke.isPending}
        onConfirm={() => revoke.mutate()}
        onCancel={() => setConfirming(null)}
      />
    );
  }
  if (confirming !== "delete") return null;
  return (
    <ConfirmDialog
      title="機器を削除しますか"
      message={`機器 ${device.name} を削除します。所属していたセンサー（${device.sensors.length} 件）と測定値は消えません。センサーは「機器なし」に戻り、共通の API キーで送れる状態になります。元に戻せません。`}
      confirmLabel="削除する"
      pending={remove.isPending}
      onConfirm={() => remove.mutate()}
      onCancel={() => setConfirming(null)}
    />
  );
}

export function DeviceBox({ device }: { device: Device }) {
  const actions = useDeviceActions(device);
  const { error, setError, setConfirming, attach } = actions;
  // 所属は画面から戻せないので、落としてすぐには確定しない
  const [attaching, setAttaching] = useState<{ id: string; label: string } | null>(null);
  const active = device.revokedAt === null;

  const drop = useDropTarget({
    accepts: (payload) => (payload.kind !== SENSOR_KIND ? false : active || "鍵が失効した機器には、所属させられません"),
    onDrop: (payload) => setAttaching(payload),
  });
  const grab = useGrabSource({
    payload: { kind: "device", id: device.id, label: device.name },
    onRemove: () => (active ? setError("先に鍵を失効してから、片付けます。") : setConfirming("delete")),
  });

  return (
    <li {...drop.props} aria-label={device.name} className={`overflow-hidden rounded-xl border border-gray-200 bg-white ${drop.className}`}>
      <div {...grab.props} className="flex min-h-10 cursor-grab items-center gap-2 border-b border-gray-200 px-3 text-sm">
        <span aria-hidden="true">⠿</span>
        <span className="min-w-0 flex-1 truncate font-mono font-bold text-gray-900">{device.name}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs ${active ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>
          {active ? "有効" : "失効"}
        </span>
      </div>
      <div className="flex flex-col gap-2 px-3 py-2 text-sm">
        <p className="text-xs text-gray-500">
          系統: {device.line ?? "なし"} ・ 最後の受信: {formatLastReceived(device.lastReceivedAt)}
        </p>
        <KeySlot device={device} onRevoke={() => setConfirming("revoke")} onDelete={() => setConfirming("delete")} />
        <div>
          <p className="mb-1 text-xs font-bold text-gray-500">所属しているセンサー（この機器のキーでしか送れません）</p>
          {device.sensors.length === 0 ? (
            <p className="text-gray-500">{active ? "センサーの札をここへ" : "ありません"}</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {device.sensors.map((key) => (
                <span key={key} className="rounded border border-gray-200 bg-gray-50 px-2 py-0.5 font-mono text-xs">
                  {key}
                </span>
              ))}
            </div>
          )}
        </div>
        {error && (
          <p role="alert" className="text-red-600">
            {error}
          </p>
        )}
      </div>
      <DeviceConfirm device={device} actions={actions} />
      {attaching && (
        <ConfirmDialog
          title="機器に所属させますか"
          message={`センサー「${attaching.label}」を機器 ${device.name} に所属させます。以後はこの機器のキーでしか送れなくなり、共通の API キーでの送信は止まります。画面からは外せません。`}
          confirmLabel="所属させる"
          confirmTone="primary"
          onConfirm={() => {
            setAttaching(null);
            attach.mutate(attaching.id);
          }}
          onCancel={() => setAttaching(null)}
        />
      )}
    </li>
  );
}
