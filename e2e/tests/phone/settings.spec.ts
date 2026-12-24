import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { sampleExportFile } from "../helpers";
import { expectNoSideScroll, openTab } from "./common";

// 取り込みは「内容を確認」まで（確定すると開発用 DB にセンサーが入るため、押さない）
test("スマホ: データ移行で、書き出しファイルの件数を確認できる", async ({ page }) => {
  await page.goto("/");
  await openTab(page, "設定");
  await page.getByRole("button", { name: /^データ移行/ }).tap();
  await expect(page.getByRole("button", { name: "データを書き出す" })).toBeVisible();
  await page.getByLabel("取り込むファイル").setInputFiles(sampleExportFile());
  await page.getByRole("button", { name: "内容を確認" }).tap();
  await expect(page.getByText("センサー: 1 件")).toBeVisible();
  await expect(page.getByRole("button", { name: "この内容で取り込む" })).toBeVisible();
  await expectNoSideScroll(page);
});

// 主な画面に、致命的な（critical）アクセシビリティの違反が無い（基準は tests/a11y.spec.ts と同じ）
const screens: { name: string; open: (page: Page) => Promise<void> }[] = [
  { name: "画面", open: async () => {} },
  { name: "全体監視", open: (page) => openTab(page, "全体監視") },
  { name: "設定", open: (page) => openTab(page, "設定") },
];

for (const screen of screens) {
  test(`スマホ: アクセシビリティ: ${screen.name}に致命的な違反が無い`, async ({ page }) => {
    await page.goto("/");
    await screen.open(page);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeAttached();
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "critical").map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    await expectNoSideScroll(page);
  });
}
