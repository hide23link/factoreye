/**
 * 機器と送信キー（設定画面）。OSS 版（self-hosted）だけで出す。
 *
 * 機器ごとの箱を並べ、「機器なし」の箱のセンサーの札を運んで所属させる（箱の中の操作は devices/DeviceBox.tsx）。
 * 機器を足すのは、下の棚の「機器を追加」を置く（押すだけでも可）。
 * 機器ごとのキー（X-Device-Key）の扱いは、コマンド app/device_cli.py と同じ:
 * - キーは作成した直後に 1 回だけ表示する。DB にはハッシュしか残らないので、あとから見る方法は無い
 * - あとから見分けられるよう、キーの先頭 6 文字を「目印」として出す
 * - 失効すると、その機器のキーでの送信は 401 になる。削除できるのは、失効した機器だけ
 *
 * 【誰が使うか】SettingsPage.tsx が、OSS 版のときだけ出す。引数（props）はない。
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useDevices, useSensors } from "../../hooks/queries";
import { useDropTarget } from "../../lib/grab/use-drop-target";
import type { Device, DeviceCreated, Sensor } from "../../types";
import { ErrorNotice } from "../ErrorNotice";
import { Chip } from "../grab/Chip";
import { Tray, TrayRow } from "../grab/Tray";
import { DeviceBox, SENSOR_KIND } from "./devices/DeviceBox";
import { AddDeviceForm, KeyDialog } from "./devices/DeviceForms";

const NEW_KIND = "newDevice";

/** 機器の箱の並びと、どの機器にも属さないセンサーの箱、下の棚 */
function DeviceBoard({ devices, unattached, onCreated }: { devices: Device[]; unattached: Sensor[]; onCreated: (created: DeviceCreated) => void }) {
  const [adding, setAdding] = useState(false);
  const drop = useDropTarget({ accepts: (payload) => payload.kind === NEW_KIND, onDrop: () => setAdding(true) });

  return (
    <div className="flex flex-col gap-3">
      <div {...drop.props} className={`flex flex-col gap-3 rounded-xl ${drop.className}`}>
        {devices.length === 0 && !adding && <p className="text-sm text-gray-500">機器がありません。棚の「機器を追加」から作ります。</p>}
        {adding && (
          <AddDeviceForm
            onCancel={() => setAdding(false)}
            onCreated={(created) => {
              setAdding(false);
              onCreated(created);
            }}
          />
        )}
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <ul aria-label="機器の一覧" className="contents">
            {devices.map((device) => (
              <DeviceBox key={device.id} device={device} />
            ))}
          </ul>
          <section aria-label="機器なし" className="rounded-xl border-2 border-dashed border-gray-300 p-3">
            <h3 className="mb-2 text-sm font-bold text-gray-900">機器なし</h3>
            <div className="flex flex-wrap gap-2">
              {unattached.length === 0 && <span className="text-sm text-gray-500">未所属のセンサーはありません</span>}
              {unattached.map((sensor) => (
                <Chip key={sensor.id} payload={{ kind: SENSOR_KIND, id: sensor.ingestKey, label: sensor.ingestKey }} touchAction="none" />
              ))}
            </div>
          </section>
        </div>
      </div>
      <Tray>
        <TrayRow title="棚">
          <Chip payload={{ kind: NEW_KIND, id: NEW_KIND, label: "機器を追加" }} onTap={() => setAdding(true)} />
        </TrayRow>
      </Tray>
    </div>
  );
}

export function DevicesSettingsPanel() {
  const queryClient = useQueryClient();
  const devicesQuery = useDevices();
  const sensorsQuery = useSensors();
  const [created, setCreated] = useState<DeviceCreated | null>(null);
  const keyDialog = created && <KeyDialog created={created} onClose={() => setCreated(null)} />;

  // 取得に失敗しても、すでに一覧があるあいだは画面を保つ（作成直後のキーの小窓を消さない）
  if (devicesQuery.isError && !devicesQuery.data) {
    return (
      <>
        <ErrorNotice message="機器の一覧を取得できませんでした。" onRetry={() => void devicesQuery.refetch()} />
        {keyDialog}
      </>
    );
  }
  const unattached = (sensorsQuery.data ?? []).filter((sensor) => !sensor.deviceId);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-gray-900">機器と送信キー</h2>
        <p className="text-sm text-gray-600">機器ごとのキーで送信を確かめます。キーが漏れたら、その機器だけ止められます。</p>
      </div>
      {devicesQuery.isLoading ? (
        <p className="text-sm text-gray-500">読み込み中...</p>
      ) : (
        <DeviceBoard
          devices={devicesQuery.data ?? []}
          unattached={unattached}
          onCreated={(device) => {
            setCreated(device);
            void queryClient.invalidateQueries({ queryKey: ["devices"] });
          }}
        />
      )}
      {keyDialog}
    </div>
  );
}
