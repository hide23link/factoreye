/**
 * 奥の画面の中身を、種類（pages.ts）ごとに選ぶ。
 *
 * 【誰が使うか】PhoneApp。
 */
import { AlarmsPage } from "./AlarmsPage";
import { AddPage, PickLinePage, PickSensorPage, SamplesPage } from "./AddPages";
import { BoardEditPage, BoardMenuPage, BoardsPage } from "./BoardPages";
import { DevicePage, DevicesPage, NewDevicePage, NewWebhookPage, RuntimePage, WebhookPage, WebhooksPage } from "./ConnectSettingsPages";
import { BackupPage, MigrationPage, PasskeyPage, PasskeysPage } from "./KeepSettingsPages";
import { LineEditPage, LinesPage } from "./LinePages";
import type { Page } from "./pages";
import { BigPage, PartPage, TablePage } from "./PartPages";
import { PartSettingsPage } from "./PartSettings";
import { ConnectPage, LimitsPage, NewSensorPage, SensorKeyPage, SensorNamePage, SensorPage } from "./SensorPages";
import { DashboardPage, DashboardsPage, DisplayPage, NotifyPage, SensorListPage } from "./SettingsPages";
import { SortPage } from "./SortPage";
import { DatePage, TimePage } from "./TimePages";
import { PlacePage } from "./WatchPages";

export function PageView({ page }: { page: Page }) {
  switch (page.name) {
    case "boards":
      return <BoardsPage />;
    case "boardMenu":
      return <BoardMenuPage />;
    case "boardEdit":
      return <BoardEditPage dashboardId={page.dashboardId} />;
    case "time":
      return <TimePage />;
    case "date":
      return <DatePage />;
    case "part":
      return <PartPage id={page.id} />;
    case "big":
      return <BigPage id={page.id} />;
    case "table":
      return <TablePage id={page.id} />;
    case "partSettings":
      return <PartSettingsPage id={page.id} />;
    case "add":
      return <AddPage />;
    case "pickSensor":
      return <PickSensorPage {...page} />;
    case "pickLine":
      return <PickLinePage {...page} />;
    case "samples":
      return <SamplesPage {...page} />;
    case "sort":
      return <SortPage />;
    case "alarms":
      return <AlarmsPage />;
    case "place":
      return <PlacePage placeKey={page.placeKey} />;
    case "sensor":
      return <SensorPage id={page.id} />;
    case "limits":
      return <LimitsPage id={page.id} />;
    case "sensorName":
      return <SensorNamePage id={page.id} />;
    case "sensorKey":
      return <SensorKeyPage id={page.id} />;
    case "connect":
      return <ConnectPage id={page.id} />;
    case "newSensor":
      return <NewSensorPage />;
    case "sensorList":
      return <SensorListPage />;
    case "notify":
      return <NotifyPage />;
    case "dashboards":
      return <DashboardsPage />;
    case "dashboard":
      return <DashboardPage dashboardId={page.dashboardId} />;
    case "display":
      return <DisplayPage />;
    case "devices":
      return <DevicesPage />;
    case "newDevice":
      return <NewDevicePage />;
    case "device":
      return <DevicePage id={page.id} />;
    case "runtime":
      return <RuntimePage />;
    case "webhooks":
      return <WebhooksPage />;
    case "newWebhook":
      return <NewWebhookPage />;
    case "webhook":
      return <WebhookPage id={page.id} />;
    case "backup":
      return <BackupPage />;
    case "migration":
      return <MigrationPage />;
    case "passkeys":
      return <PasskeysPage />;
    case "passkey":
      return <PasskeyPage id={page.id} />;
    case "lines":
      return <LinesPage />;
    case "lineEdit":
      return <LineEditPage lineId={page.lineId} create={page.create} />;
  }
}
