import { expect, test } from "@playwright/test";

import { BACKEND_URL, sendReading } from "../helpers";
import { expectNoSideScroll } from "./common";

// スマホの画面で、画面を作る → 見本から足す → 順番を替える → 期間を替える → 消して戻す、を通す
test("スマホ: 見たいものを足して、並び替えて、消して戻せる", async ({ page, request }) => {
  const stamp = Date.now();
  const sensorName = `スマホ温度-${stamp}`;
  const ingestKey = `phone-${stamp}`;
  await request.post(`${BACKEND_URL}/api/sensors`, { data: { name: sensorName, ingestKey, unit: "℃" } });
  await sendReading(request, ingestKey, 25);
  // 開いたときに選ぶ画面が要るので、空の画面を 1 つ用意する
  await request.post(`${BACKEND_URL}/api/dashboards`, { data: { name: `用意-${stamp}` } });

  await page.goto("/");
  await page.getByRole("button", { name: /画面を替える/ }).tap();
  await page.getByRole("button", { name: "＋ 新しい画面を作る" }).tap();
  await expect(page.getByText("この画面はまだ空です。", { exact: false })).toBeVisible();

  for (const sample of ["大きな数字の見本を開く", "グラフの見本を開く"]) {
    await page.getByRole("button", { name: "＋ 見たいものを足す" }).tap();
    await page.getByRole("button", { name: /センサーの値/ }).tap();
    await page.getByRole("button", { name: new RegExp(sensorName) }).tap();
    await page.getByRole("button", { name: sample }).tap();
    await expect(page.getByRole("button", { name: "＋ 見たいものを足す" })).toBeVisible();
  }
  const tiles = page.locator("[data-tile]");
  await expect(tiles).toHaveCount(2);
  await expect(page.locator(".recharts-surface").first()).toBeVisible();
  await expectNoSideScroll(page);

  const first = () => tiles.first().getAttribute("data-tile");
  const before = await first();
  await page.getByRole("button", { name: "⇅ 並び替え" }).tap();
  await page.getByRole("button", { name: `${sensorName}を下へ` }).first().tap();
  await page.getByRole("button", { name: "これでよい" }).tap();
  await expect.poll(first).not.toBe(before);
  // 読み直しても、同じ順（格子の位置に保存している）
  await page.reload();
  await expect(tiles).toHaveCount(2);
  expect(await first()).not.toBe(before);

  await page.getByRole("button", { name: /期間を替える/ }).tap();
  await page.getByRole("button", { name: "24時間", exact: true }).tap();
  await expect(page.getByRole("button", { name: /今までの 24時間.*期間を替える/ })).toBeVisible();

  await page.getByRole("button", { name: `${sensorName}を開く` }).first().tap();
  await page.getByRole("button", { name: /この画面から消す/ }).tap();
  await expect(tiles).toHaveCount(1);
  await page.getByRole("button", { name: "元に戻す" }).tap();
  await expect(tiles).toHaveCount(2);
});
