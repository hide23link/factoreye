import { expect, test } from "@playwright/test";

import { sendReading } from "./helpers";

// 設定画面でセンサーに「上限」の札を付けて閾値を設定 → 閾値超過データを送信 → アラームが発生し確認(ack)できる、
// という一連の流れを確認する。
test("閾値超過でアラームが発生し、設定画面から確認できる", async ({ page, request }) => {
  const sensorName = `E2Eセンサー-${Date.now()}`;
  const ingestKey = `e2e-${Date.now()}`;

  await page.goto("/");
  await page.getByRole("navigation", { name: /メインメニュー|画面の切り替え/ }).getByRole("button", { name: "設定", exact: true }).click();

  // 追加のフォームは「＋センサーを追加」で開く（センサーが 0 件のときは最初から開いている）
  await page.getByRole("button", { name: "＋センサーを追加" }).click();
  await page.getByLabel("名前", { exact: true }).fill(sensorName);
  await page.getByLabel("Ingest Key").fill(ingestKey);
  await page.getByRole("button", { name: "追加", exact: true }).click();

  // 札は一度に 50 件まで。ほかのテストで増えたセンサーに埋もれないよう、名前で絞り込む
  await page.getByRole("searchbox", { name: "センサーを絞り込む" }).fill(sensorName);
  const card = page.getByRole("article", { name: sensorName });
  await expect(card).toBeVisible();

  // 棚の「上限」の札を選び、センサーの札を押して付ける（軽故障・重故障の上限が付く）
  await page.getByRole("region", { name: "センサーの棚" }).getByRole("button", { name: "上限", exact: true }).click();
  await card.click({ position: { x: 5, y: 5 } });
  // 軽故障の札を Delete で外し、重故障の札を押して数字を入れる
  await card.getByRole("button", { name: /^軽故障の上限 \d+$/ }).press("Delete");
  await expect(card.getByRole("button", { name: /^軽故障の上限 \d+$/ })).toHaveCount(0);
  await card.getByRole("button", { name: /^重故障の上限 \d+$/ }).click();
  await page.getByRole("textbox", { name: "重故障の上限" }).fill("50");
  await page.keyboard.press("Enter");
  await expect(card.getByRole("button", { name: "重故障の上限 50" })).toBeVisible();

  await sendReading(request, ingestKey, 55);

  await page.getByRole("button", { name: "アラームの記録" }).click();
  const activeColumn = page.getByRole("region", { name: "発生中" });
  const alarmCard = activeColumn.getByRole("listitem").filter({ hasText: sensorName });
  await expect(alarmCard).toBeVisible({ timeout: 15_000 });
  await expect(alarmCard.getByText(/上限超え/)).toBeVisible();
  // 重故障のしきい値を超えたので重故障（通常通知）として扱われることを確認
  await expect(alarmCard.getByText("■ 重故障")).toBeVisible();

  await alarmCard.getByRole("button", { name: "確認" }).click();
  // 確認すると「発生中」の列から消えて、「確認済み」の列へ移る
  await expect(activeColumn.getByRole("listitem").filter({ hasText: sensorName })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "確認済み" }).getByRole("listitem").filter({ hasText: sensorName })).toBeVisible();
});
