/**
 * 設定のメニュー（まとまりと項目）の一覧。左のメニュー（パソコン）と、設定画面の上の列（スマホ）が、同じものを使う。
 *
 * 【誰が使うか】components/SettingsMenu.tsx と SettingsPage.tsx。
 */
export type SettingsTab =
  | "sensors"
  | "devices"
  | "runtime"
  | "webhooks"
  | "lines"
  | "alarms"
  | "notifications"
  | "dashboards"
  | "display"
  | "migration"
  | "backup"
  | "passkeys";

export interface SettingsItem {
  value: SettingsTab;
  /** ボタンの名前にもなる（テストと e2e が使う） */
  label: string;
  /** OSS 版（self-hosted）だけの項目 */
  ossOnly?: boolean;
  /** SaaS 版だけの項目 */
  saasOnly?: boolean;
}

export interface SettingsGroup {
  title: string;
  items: SettingsItem[];
}

const GROUPS: SettingsGroup[] = [
  {
    title: "つなぐ",
    items: [
      { value: "sensors", label: "センサー" },
      { value: "devices", label: "機器と送信キー", ossOnly: true },
      { value: "runtime", label: "受信の設定", ossOnly: true },
      { value: "webhooks", label: "外部連携" },
    ],
  },
  { title: "生産", items: [{ value: "lines", label: "ラインと勤務時間" }] },
  {
    title: "知らせる",
    items: [
      { value: "alarms", label: "アラームの記録" },
      { value: "notifications", label: "通知" },
    ],
  },
  {
    title: "画面",
    items: [
      // 左のメニューの「ダッシュボード」と同じ名前にならないようにする
      { value: "dashboards", label: "ダッシュボードの管理" },
      { value: "display", label: "画面の明るさ" },
    ],
  },
  {
    title: "管理",
    items: [
      { value: "migration", label: "データ移行" },
      { value: "backup", label: "バックアップ", ossOnly: true },
      { value: "passkeys", label: "ログイン端末", saasOnly: true },
    ],
  },
];

/** この動作モードで出す項目だけのまとまり */
export function settingsGroups(isMultiTenant: boolean): SettingsGroup[] {
  return GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !(item.ossOnly && isMultiTenant) && !(item.saasOnly && !isMultiTenant)),
  })).filter((group) => group.items.length > 0);
}
