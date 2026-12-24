import { expect, type Page } from "@playwright/test";

/** 下のメニュー（画面・全体監視・設定・使い方）を押す */
export const openTab = (page: Page, name: string) => page.getByRole("navigation", { name: "画面の切り替え" }).getByRole("button", { name, exact: true }).tap();

/** 横に送る場所が無いこと */
export async function expectNoSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}
