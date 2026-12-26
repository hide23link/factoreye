/**
 * main.tsx の振り分けのテスト。/admin の管理者画面は SaaS 版だけで出る。
 */
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./App", () => ({ default: () => <p>通常の画面</p> }));
vi.mock("./components/admin/AdminApp", () => ({ AdminApp: () => <p>管理者の画面</p> }));
vi.mock("./components/grab/GrabLayer", () => ({ GrabLayer: () => null }));

async function openAt(path: string, authMode: string) {
  vi.stubEnv("VITE_AUTH_MODE", authMode);
  window.history.pushState({}, "", path);
  await import("./main");
}

describe("main の振り分け", () => {
  beforeEach(() => {
    vi.resetModules();
    document.body.innerHTML = '<div id="root"></div>';
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    window.history.pushState({}, "", "/");
  });

  it("self-hosted は、/admin でも通常の画面を出す", async () => {
    await openAt("/admin", "");
    expect(await screen.findByText("通常の画面")).toBeTruthy();
    expect(screen.queryByText("管理者の画面")).toBeNull();
  });

  it("SaaS 版は、/admin で管理者の画面を出す", async () => {
    await openAt("/admin", "multi_tenant");
    expect(await screen.findByText("管理者の画面")).toBeTruthy();
  });
});
