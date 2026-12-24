import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { render, renderWithQueryClient, screen } from "../test/test-utils";
import { useRefreshStore } from "../store/useRefreshStore";
import { RefreshControls } from "./RefreshControls";

afterEach(() => {
  useRefreshStore.setState({ choice: "graph" });
  localStorage.clear();
});

describe("RefreshControls", () => {
  it("既定は各グラフの設定に従い、「手動」は出ない", () => {
    renderWithQueryClient(<RefreshControls />);

    expect(screen.getByRole("button", { name: "更新間隔: 各グラフの設定" })).toHaveTextContent("自動");
  });

  it("Off を選ぶと「手動」が出て、端末には保存されない", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<RefreshControls />);

    await user.click(screen.getByRole("button", { name: "更新間隔: 各グラフの設定" }));
    await user.click(screen.getByRole("button", { name: "Off（手動）" }));

    expect(screen.getByRole("button", { name: "更新間隔: Off（手動）" })).toHaveTextContent("手動");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(useRefreshStore.getState().choice).toBe("off");
    // Off は端末に保存しない（再読み込みで既定に戻る）
    expect(localStorage.getItem("factoreye.refreshInterval")).toBe("graph");
  });

  it("選択の窓は、Esc と窓の外を押すと閉じる。開いたときは今の選択にフォーカスする", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<RefreshControls />);
    const toggle = screen.getByRole("button", { name: "更新間隔: 各グラフの設定" });

    await user.click(toggle);
    expect(screen.getByRole("button", { name: "各グラフの設定" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();

    await user.click(toggle);
    await user.click(document.body);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("⟳ でウィジェットの測定値だけを取り直し、現在時刻を進める", async () => {
    const spy = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    const user = userEvent.setup();
    renderWithQueryClient(<RefreshControls />);

    await user.click(screen.getByRole("button", { name: "ウィジェットを今すぐ更新" }));

    expect(spy).toHaveBeenCalledTimes(1);
    const predicate = (spy.mock.calls[0][0] as unknown as { predicate: (q: { queryKey: unknown[] }) => boolean }).predicate;
    expect(predicate({ queryKey: ["readings-downsampled", "s1"] })).toBe(true);
    expect(predicate({ queryKey: ["sensors"] })).toBe(false);
    expect(useRefreshStore.getState().manualAt).toBeGreaterThan(0);
    spy.mockRestore();
  });

  it("別の部品の描画中にキャッシュが増えても、描画中の setState にならない", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    function Adds() {
      useQuery({ queryKey: ["readings", "added"], queryFn: () => 1, initialData: 1, staleTime: Number.POSITIVE_INFINITY });
      return null;
    }
    const client = new QueryClient();
    const screenOf = (adds: boolean) => (
      <QueryClientProvider client={client}>
        <RefreshControls />
        {adds && <Adds />}
      </QueryClientProvider>
    );
    render(screenOf(false)).rerender(screenOf(true));
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
