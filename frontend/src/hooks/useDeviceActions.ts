/**
 * 機器 1 台への操作（センサーの所属付け・キーの失効・削除）と、その結果の知らせ。
 *
 * 【誰が使うか】設定の「機器と送信キー」（PC とスマホ）。
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { attachDeviceSensors, deleteDevice, revokeDevice } from "../lib/api";
import { describeDeviceError } from "../lib/errors";
import type { Device } from "../types";

/** 所属付け・失効・削除の操作と、その結果の知らせ。失効と削除は元に戻せないので、確認の小窓を通す */
export function useDeviceActions(device: Device) {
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
