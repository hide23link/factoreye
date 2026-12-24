import { defineConfig, devices } from "@playwright/test";

// docker-compose（backend:8000 / frontend:3001）が起動済みであることを前提とする。
// 起動方法はe2e/README.md参照。webServerで自動起動しないのは、postgresのヘルスチェック
// 待ちを含むdocker composeの起動をPlaywrightのwebServer機構に委ねるより、
// CI/ローカルで同じ`docker compose up`手順を明示的に踏む方がシンプルなため。
export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  // CI では GitHub の注釈に加え、HTML レポート（playwright-report/）も作る。
  // 失敗時のトレースは test-results/ に残る（workflow がどちらもアップロードする）
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : "list",
  use: {
    // 既定は docker-compose の frontend。別のポートで動かすとき（手元の確認）は環境変数 E2E_BASE_URL で変える
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3001",
    trace: "retain-on-failure",
  },
  // chromium は必須（CI で失敗するとマージ不可）。それ以外は互換性の確認用で、CI では失敗しても
  // マージを止めない（.github/workflows/e2e-test.yml の matrix 参照）。
  // 幅 575px 以下は別の画面なので、流れも別に書く（tests/phone/ はスマホだけ、ほかはパソコンだけ）
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, testIgnore: "phone/**" },
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, testIgnore: "phone/**" },
    { name: "webkit", use: { ...devices["Desktop Safari"] }, testIgnore: "phone/**" },
    // スマホ縦画面（タブレット・現場の携帯端末を想定）
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] }, testMatch: "phone/**/*.spec.ts" },
  ],
});
