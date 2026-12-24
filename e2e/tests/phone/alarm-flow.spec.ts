import { expect, test, type Page } from "@playwright/test";

import { sendReading } from "../helpers";
import { expectNoSideScroll, openTab } from "./common";

// スマホの画面で、センサーを足して上限を決め、超える値を送るとアラームが出て、確認できる
test("スマホ: 閾値超過でアラームが発生し、確認できる", async ({ page, request }) => {
  const sensorName = `スマホ警報-${Date.now()}`;
  const ingestKey = `phone-alarm-${Date.now()}`;

  await page.goto("/");
  await openTab(page, "設定");
  await page.getByRole("button", { name: /^センサー/ }).tap();
  await page.getByRole("button", { name: "＋ センサーを追加" }).tap();
  await page.getByLabel("名前", { exact: true }).fill(sensorName);
  await page.getByLabel("Ingest Key").fill(ingestKey);
  await page.getByRole("button", { name: "追加", exact: true }).tap();
  await page.getByRole("button", { name: "閉じる" }).tap();

  await page.getByRole("searchbox", { name: "名前で探す" }).fill(sensorName);
  await page.getByRole("button", { name: new RegExp(sensorName) }).tap();
  await page.getByRole("button", { name: /アラームを出す値/ }).tap();
  const critical = page.getByRole("spinbutton", { name: /重故障の上限/ });
  await critical.fill("50");
  await critical.press("Enter");
  await page.getByRole("button", { name: "これでよい" }).tap();
  await expect(page.getByRole("button", { name: /アラームを出す値.*危険（上） 50/ })).toBeVisible();

  await sendReading(request, ingestKey, 55);

  await backToMenu(page);
  await openTab(page, "設定");
  await page.getByRole("button", { name: /^アラームの記録/ }).tap();
  const card = page.getByRole("article", { name: `${sensorName}のアラーム` });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card.getByText("■ 危険（重故障）")).toBeVisible();
  await expectNoSideScroll(page);
  await card.getByRole("button", { name: "✓ 確認した" }).tap();
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: /^確認済み/ }).tap();
  await expect(card).toBeVisible();
});

/** 奥の画面から、下のメニューが出る所まで戻る */
async function backToMenu(page: Page) {
  const back = page.getByRole("button", { name: "‹ 戻る" });
  while (await back.isVisible()) {
    const title = await page.getByRole("heading", { level: 1 }).innerText();
    await back.tap();
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(title);
  }
}
