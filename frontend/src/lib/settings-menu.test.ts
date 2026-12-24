import { describe, expect, it } from "vitest";

import { settingsGroups } from "./settings-menu";

const labels = (isMultiTenant: boolean) => settingsGroups(isMultiTenant).flatMap((group) => group.items.map((item) => item.label));

describe("settingsGroups", () => {
  it("まとまりは つなぐ／生産／知らせる／画面／管理 の順", () => {
    expect(settingsGroups(false).map((group) => group.title)).toEqual(["つなぐ", "生産", "知らせる", "画面", "管理"]);
  });

  it("OSS 版はログイン端末を出さず、SaaS 版は機器・受信・バックアップを出さない", () => {
    expect(labels(false)).toContain("機器と送信キー");
    expect(labels(false)).not.toContain("ログイン端末");
    expect(labels(true)).toContain("ログイン端末");
    for (const hidden of ["機器と送信キー", "受信の設定", "バックアップ"]) expect(labels(true)).not.toContain(hidden);
  });
});
