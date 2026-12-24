/**
 * 設定画面。選んでいる項目のパネルだけを描画する（ほかのパネルは作らない＝不要な通信をしない）。
 * 項目を選ぶ所は、パソコンは左のメニュー（App.tsx）、スマホはこの画面の上の横の列。
 *
 * 【誰が使うか】App.tsx が、メニューで「設定」を選んだときに出す。引数（props）はない。
 */
import { settingsGroups } from "../lib/settings-menu";
import { useSettingsTabStore } from "../store/useSettingsTabStore";
import { SettingsMenu } from "./SettingsMenu";
import { AlarmRecordsPanel } from "./settings/AlarmRecordsPanel";
import { BackupSettingsPanel } from "./settings/BackupSettingsPanel";
import { DashboardsSettingsPanel } from "./settings/DashboardsSettingsPanel";
import { DevicesSettingsPanel } from "./settings/DevicesSettingsPanel";
import { DisplaySettingsPanel } from "./settings/DisplaySettingsPanel";
import { LinesSettingsPanel } from "./settings/LinesSettingsPanel";
import { MigrationSettingsPanel } from "./settings/MigrationSettingsPanel";
import { NotificationSettingsPanel } from "./settings/NotificationSettingsPanel";
import { PasskeysSettingsPanel } from "./settings/PasskeysSettingsPanel";
import { RuntimeSettingsPanel } from "./settings/RuntimeSettingsPanel";
import { SensorSettingsPanel } from "./settings/SensorSettingsPanel";
import { WebhookSettingsPanel } from "./settings/WebhookSettingsPanel";

// ビルド時に決まる動作モード（.env の VITE_AUTH_MODE）。SaaS 版（multi_tenant）では、機器・バックアップ・受信の設定は出さない
const IS_MULTI_TENANT = import.meta.env.VITE_AUTH_MODE === "multi_tenant";

/** 設定画面の本体 */
export function SettingsPage() {
  const tab = useSettingsTabStore((state) => state.tab);
  const title = settingsGroups(IS_MULTI_TENANT)
    .flatMap((group) => group.items)
    .find((item) => item.value === tab)?.label;

  return (
    <div className="flex w-full flex-col gap-3 p-3 sm:p-4">
      <h1 className="sr-only">設定 › {title}</h1>
      <nav aria-label="設定の項目" className="sm:hidden">
        <SettingsMenu layout="strip" />
      </nav>

      <div className="min-w-0 rounded border border-gray-200 bg-white p-3 sm:p-4">
        {tab === "dashboards" && <DashboardsSettingsPanel />}
        {tab === "sensors" && <SensorSettingsPanel />}
        {tab === "alarms" && <AlarmRecordsPanel />}
        {tab === "lines" && <LinesSettingsPanel />}
        {tab === "notifications" && <NotificationSettingsPanel />}
        {tab === "webhooks" && <WebhookSettingsPanel />}
        {tab === "migration" && <MigrationSettingsPanel />}
        {tab === "devices" && !IS_MULTI_TENANT && <DevicesSettingsPanel />}
        {tab === "backup" && !IS_MULTI_TENANT && <BackupSettingsPanel />}
        {tab === "runtime" && !IS_MULTI_TENANT && <RuntimeSettingsPanel />}
        {tab === "display" && <DisplaySettingsPanel />}
        {tab === "passkeys" && IS_MULTI_TENANT && <PasskeysSettingsPanel />}
      </div>
    </div>
  );
}
