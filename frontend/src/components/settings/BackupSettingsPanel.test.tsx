import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/** VITE_RECOVERY_URL は読み込み時に決まるので、値を決めてから読み込み直す */
async function renderWithUrl(url: string) {
  vi.stubEnv("VITE_RECOVERY_URL", url);
  vi.resetModules();
  const { BackupSettingsPanel } = await import("./BackupSettingsPanel");
  render(<BackupSettingsPanel />);
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("BackupSettingsPanel", () => {
  it("VITE_RECOVERY_URL が無いときは、URL 未設定の案内を出し、開く帯は出さない", async () => {
    await renderWithUrl("");

    expect(screen.queryByRole("button", { name: "右へ引いて、復旧ツールを開く" })).toBeNull();
    expect(screen.getByText(/復旧ツールの URL が設定されていません/)).toBeInTheDocument();
  });

  it("帯を実行すると、復旧ツールを新しいタブで開く", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await renderWithUrl("http://192.168.0.10:8090");

    // キーボードの Enter は、座標の無い click になる
    fireEvent.click(screen.getByRole("button", { name: "右へ引いて、復旧ツールを開く" }));

    expect(open).toHaveBeenCalledWith("http://192.168.0.10:8090", "_blank", "noopener,noreferrer");
  });
});
