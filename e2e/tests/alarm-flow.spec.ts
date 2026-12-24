import { expect, test } from "@playwright/test";

import { sendReading } from "./helpers";

// 設定画面でセンサーの閾値を設定 → 閾値超過データを送信 → アラームが発生し確認(ack)できる、
// という一連の流れを確認する。
test("閾値超過でアラームが発生し、設定画面から確認できる", async ({ page, request }) => {
  const sensorName = `E2Eセンサー-${Date.now()}`;
  const ingestKey = `e2e-${Date.now()}`;

  await page.goto("/");
  await page.getByRole("navigation", { name: /メインメニュー|画面の切り替え/ }).getByRole("button", { name: "設定" }).click();

  // 追加のフォームは「＋センサーを追加」で開く（センサーが 0 件のときは最初から開いている）
  await page.getByRole("button", { name: "＋センサーを追加" }).click();
  await page.getByLabel("名前").fill(sensorName);
  await page.getByLabel("Ingest Key").fill(ingestKey);
  await page.getByRole("button", { name: "追加", exact: true }).click();

  // 札は一度に 50 件まで。ほかのテストで増えたセンサーに埋もれないよう、名前で絞り込む
  await page.getByRole("searchbox", { name: "センサーを絞り込む" }).fill(sensorName);
  const card = page.getByRole("article", { name: sensorName });
  await expect(card).toBeVisible();

  // 棚の「上限」の札を置き、軽故障は外して、重故障の上限を 50 にする
  await page.getByRole("button", { name: "上限", exact: true }).click();
  await card.getByText("しきい値なし。棚の札をここへ").click();
  await card.getByRole("button", { name: /^軽故障の上限/ }).press("Delete");
  await expect(card.getByRole("button", { name: /^軽故障の上限/ })).toHaveCount(0);
  await card.getByRole("button", { name: /^重故障の上限/ }).click();
  await page.getByRole("textbox", { name: "重故障の上限" }).fill("50");
  await page.getByRole("textbox", { name: "重故障の上限" }).press("Enter");
  await expect(card.getByRole("button", { name: "重故障の上限 50" })).toBeVisible();

  await sendReading(request, ingestKey, 55);

  await page.getByRole("button", { name: "アラーム" }).click();
  const active = page.getByRole("region", { name: "発生中" });
  const alarm = active.getByRole("article", { name: sensorName });
  await expect(alarm).toBeVisible({ timeout: 15_000 });
  await expect(alarm.getByText("上限超過")).toBeVisible();
  // 重故障のしきい値を超えたので重故障（通常通知）として扱われることを確認
  await expect(alarm.getByText("🚨 重故障")).toBeVisible();

  await alarm.getByRole("button", { name: "確認", exact: true }).click();
  // 確認すると「発生中」の列から「確認済み」の列へ移る
  await expect(alarm).toHaveCount(0);
  await expect(page.getByRole("region", { name: "確認済み" }).getByRole("article", { name: sensorName })).toBeVisible();
});
