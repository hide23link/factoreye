/**
 * スマホの画面の「奥の画面」の種類と、それぞれが受け取る値。画面の中身は PageView が選ぶ。
 */

/** 見せ方を選ぶ画面に並べる部品の仲間 */
export type KindGroup = "value" | "production" | "line" | "other";

/** 設定の項目（値を受け取らない画面） */
export type SettingsName = "sensorList" | "notify" | "dashboards" | "lines" | "display" | "devices" | "newDevice" | "runtime" | "webhooks" | "newWebhook" | "backup" | "migration" | "passkeys";

export type Page =
  | { name: "boards" | "boardMenu" | "time" | "date" | "add" | "sort" | "alarms" | "newSensor" }
  | { name: SettingsName }
  | { name: "dashboard"; dashboardId: string }
  | { name: "device" | "webhook" | "passkey"; id: string }
  | { name: "place"; placeKey: string }
  | { name: "sensor" | "limits" | "sensorName" | "sensorKey" | "connect"; id: string }
  /** ラインの登録。create なら新しいラインを足して開く */
  | { name: "lineEdit"; lineId?: string; create?: boolean }
  | { name: "boardEdit"; dashboardId: string }
  | { name: "part" | "big" | "table" | "partSettings"; id: string }
  /** 足すとき（group）か、置いてある部品のセンサーを替えるとき（widgetId） */
  | { name: "pickSensor"; group?: KindGroup; widgetId?: string }
  | { name: "pickLine"; widgetId?: string }
  /** 見本から選ぶ。widgetId があれば、その部品の見せ方を替える */
  | { name: "samples"; group: KindGroup; sensorId?: string; lineId?: string; widgetId?: string };
