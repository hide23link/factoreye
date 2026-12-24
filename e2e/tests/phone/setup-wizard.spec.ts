import { expect, test } from "@playwright/test";

import { sendReading } from "../helpers";
import { openTab } from "./common";

// 「使い方」でセットアップガイドを通し、できた画面にグラフが出る
test("スマホ: 使い方でセンサー登録から画面の表示まで完了する", async ({ page, request }) => {
  await page.goto("/");
  await openTab(page, "使い方");
  await expect(page.getByRole("heading", { name: "最初のグラフを出すまで" })).toBeVisible();

  const ingestKey = await page.getByLabel("Ingest Key（デバイスが送信時に使う識別子）").inputValue();
  await page.getByRole("button", { name: "次へ" }).tap();
  await expect(page.getByText("1 / 4 完了")).toBeVisible();
  await sendReading(request, ingestKey, 42.0);
  await expect(page.getByText("2 / 4 完了")).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "計器盤を作る" }).tap();
  await expect(page.getByText("4 / 4 完了")).toBeVisible();
  await page.getByRole("button", { name: "ダッシュボードを見る" }).tap();
  await expect(page.getByRole("button", { name: /画面を替える/ })).toContainText("はじめてのダッシュボード");
  await expect(page.locator(".recharts-surface").first()).toBeVisible();
});
