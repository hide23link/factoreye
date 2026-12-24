import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "./App";
import { useThemeStore } from "./store/useThemeStore";
import { useTimeRangeStore } from "./store/useTimeRangeStore";
import { useUiStore } from "./store/useUiStore";
import { renderWithQueryClient, screen, within } from "./test/test-utils";
import type { DashboardDetail, Widget } from "./types";

vi.mock("./lib/api", () => ({
  fetchHealth: vi.fn(),
  fetchDashboard: vi.fn(),
  fetchDashboards: vi.fn(),
  fetchSensors: vi.fn(),
  fetchSensorReadingsDownsampled: vi.fn(),
  createDashboard: vi.fn(),
  fetchMe: vi.fn(),
  fetchAlarms: vi.fn(),
  fetchDisplaySettings: vi.fn(),
  logout: vi.fn(),
  refreshTokens: vi.fn(),
}));

import * as api from "./lib/api";

const graph: Widget = {
  id: "w1",
  dashboardId: "d1",
  sensorId: "s1",
  type: "SensorGraph",
  gridColumn: 1,
  gridRow: 1,
  gridWidth: 6,
  gridHeight: 6,
  config: { title: "炉の温度" },
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
};
const dashboard: DashboardDetail = {
  id: "d1",
  name: "ライン1",
  description: null,
  layoutConfig: {},
  widgets: [graph],
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
};
const initialUi = useUiStore.getState();

beforeEach(() => {
  vi.mocked(api.fetchHealth).mockResolvedValue({ status: "ok" } as Awaited<ReturnType<typeof api.fetchHealth>>);
  vi.mocked(api.fetchDashboard).mockResolvedValue(dashboard);
  vi.mocked(api.fetchDashboards).mockResolvedValue([dashboard]);
  vi.mocked(api.fetchSensors).mockResolvedValue([]);
  vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({ bucketSeconds: 60, buckets: [] });
  vi.mocked(api.fetchAlarms).mockResolvedValue({ alarms: [], total: 0 });
});

afterEach(() => {
  vi.restoreAllMocks();
  useUiStore.setState(initialUi, true);
  useThemeStore.setState({ mode: "dark", applied: "dark", saved: false });
  document.documentElement.removeAttribute("data-theme");
});

describe("App の画面の分け方", () => {
  it("リンクで開いたときは、ヘッダー・メニュー・下のメニューを出さず、グラフ 1 つの画面を出す", async () => {
    useUiStore.setState({ graphLink: { dashboardId: "d1", graphId: "w1", rangeMinutes: 30 } });
    renderWithQueryClient(<App />);

    expect(await screen.findByText("炉の温度", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText("FactorEye")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "画面の切り替え" })).not.toBeInTheDocument();
  });

  it("リンクが無ければ、ヘッダー・下のメニューつきで、ダッシュボード（一覧ではなく、先頭のもの）を開く", async () => {
    renderWithQueryClient(<App />);

    expect(await screen.findByText("炉の温度", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText("ダッシュボード一覧")).not.toBeInTheDocument();
    expect(screen.getByText("FactorEye")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "画面の切り替え" })).toBeInTheDocument();
  });

  it("左のメニューの「ダッシュボード」の下に、ダッシュボード名が並び、今のものに印が付く", async () => {
    renderWithQueryClient(<App />);

    const rail = await screen.findByRole("navigation", { name: "メインメニュー" });
    const list = await within(rail).findByRole("list", { name: "ダッシュボードの切り替え" });
    expect(within(list).getByRole("button", { name: "ライン1" })).toHaveAttribute("aria-current", "page");
    expect(within(rail).queryByRole("button", { name: "＋ 新しいダッシュボード" })).not.toBeInTheDocument();
  });

  it("左のメニューに全体監視があり、上の帯に警報・注意の表示灯を出す", async () => {
    renderWithQueryClient(<App />);

    const rail = await screen.findByRole("navigation", { name: "メインメニュー" });
    expect(within(rail).getByRole("button", { name: "全体監視" })).toBeInTheDocument();
    expect(within(rail).getByRole("button", { name: "ダッシュボード" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByRole("button", { name: /警報 0 件/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /注意 0 件/ })).toBeInTheDocument();
  });

  it("警報・注意は重さで分けて数え、押すと全体監視へ移る", async () => {
    const alarm = (id: string, severity: "warning" | "critical") => ({
      id,
      sensorId: "s",
      triggeredAt: "2026-11-18T00:00:00Z",
      resolvedAt: null,
      acknowledgedAt: null,
      acknowledgedBy: null,
      value: 1,
      status: "active" as const,
      thresholdBreached: "max" as const,
      severity,
    });
    vi.mocked(api.fetchAlarms).mockResolvedValue({ alarms: [alarm("1", "critical"), alarm("2", "warning"), alarm("3", "warning")], total: 3 });
    renderWithQueryClient(<App />);

    const lamp = await screen.findByRole("button", { name: /警報 1 件/ });
    expect(screen.getByRole("button", { name: /注意 2 件/ })).toBeInTheDocument();
    lamp.click();
    expect(useUiStore.getState().view).toBe("overview");
  });

  it("画面表示モード（kiosk）は、前と同じくヘッダーと下のメニューを隠す", async () => {
    useUiStore.setState({ selectedDashboardId: "d1", kiosk: true });
    renderWithQueryClient(<App />);

    expect(await screen.findByText("炉の温度", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText("FactorEye")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "画面の切り替え" })).not.toBeInTheDocument();
  });

  it("画面の明るさ: この端末で選んでいなければ、サーバーの「全員の初期値」で始まる。選んでいれば、その選択が優先", async () => {
    vi.mocked(api.fetchDisplaySettings).mockResolvedValue({ defaultTheme: "light" });
    useThemeStore.setState({ mode: "dark", applied: "dark", saved: false });
    renderWithQueryClient(<App />);

    await vi.waitFor(() => expect(document.documentElement.getAttribute("data-theme")).toBe("light"));
    expect(useThemeStore.getState().mode).toBe("light");
    // 端末の選択が無いままなので、保存はしていない
    expect(localStorage.getItem("factoreye.theme")).toBeNull();

    // この端末で「暗い」を選んでいる場合は、全員の初期値より優先する
    useThemeStore.setState({ mode: "dark", applied: "dark", saved: true });
    useThemeStore.getState().applyServerDefault("light");
    expect(useThemeStore.getState().mode).toBe("dark");
  });

  it("画面表示モード（壁掛け）の間は、全員の初期値が明るくても常に暗い。抜けると明るさに戻る", async () => {
    vi.mocked(api.fetchDisplaySettings).mockResolvedValue({ defaultTheme: "light" });
    useUiStore.setState({ view: "main", selectedDashboardId: "d1", kiosk: true });
    renderWithQueryClient(<App />);

    await vi.waitFor(() => expect(useThemeStore.getState().mode).toBe("light"));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

    act(() => useUiStore.setState({ kiosk: false }));
    await vi.waitFor(() => expect(document.documentElement.getAttribute("data-theme")).toBe("light"));
  });
});

describe("ブラウザの「戻る」とダッシュボード", () => {
  const HOUR = 60 * 60 * 1000;
  const NOW = Date.now();

  afterEach(() => {
    localStorage.removeItem("factoreye_time_range");
  });
  const zoom = (hoursAgo: number) => ({ mode: "absolute" as const, from: NOW - hoursAgo * HOUR, to: NOW - (hoursAgo - 1) * HOUR });

  /** 左のメニューで、ほかの画面へ移る */
  async function goTo(name: string, gone = "炉の温度") {
    const rail = screen.getByRole("navigation", { name: "メインメニュー" });
    act(() => within(rail).getByRole("button", { name }).click());
    await vi.waitFor(() => expect(screen.queryByText(gone)).not.toBeInTheDocument());
  }

  it("開く→（範囲を変えずに）全体監視へ→「戻る」1 回で、ダッシュボードに帰る（アプリの外へ出ない）", async () => {
    localStorage.setItem("factoreye_time_range", JSON.stringify({ mode: "relative", durationMs: 6 * HOUR }));
    renderWithQueryClient(<App />);
    expect(await screen.findByText("炉の温度", {}, { timeout: 5000 })).toBeInTheDocument();
    const urlBefore = window.location.href;
    await goTo("全体監視");

    act(() => window.history.back());

    expect(await screen.findByText("炉の温度", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(window.location.href).toBe(urlBefore);
    expect(useTimeRangeStore.getState().range).toEqual({ mode: "relative", durationMs: 6 * HOUR });
  });

  it("6 時間 → 24 時間 → 全体監視へ →「戻る」1 回で、出る直前の 24 時間で帰る", async () => {
    localStorage.setItem("factoreye_time_range", JSON.stringify({ mode: "relative", durationMs: 6 * HOUR }));
    renderWithQueryClient(<App />);
    expect(await screen.findByText("炉の温度", {}, { timeout: 5000 })).toBeInTheDocument();
    act(() => useTimeRangeStore.getState().pushRange({ mode: "relative", durationMs: 24 * HOUR }));
    await goTo("全体監視");

    act(() => window.history.back());

    expect(await screen.findByText("炉の温度", {}, { timeout: 5000 })).toBeInTheDocument();
    await vi.waitFor(() => expect(useTimeRangeStore.getState().range).toEqual({ mode: "relative", durationMs: 24 * HOUR }));
    expect(window.location.search).toBe("?range=24h");
  });

  it("開く→3 回拡大→全体監視へ→「戻る」1 回で、出る直前（3 回目の拡大）の範囲でダッシュボードに帰る", async () => {
    renderWithQueryClient(<App />);
    expect(await screen.findByText("炉の温度", {}, { timeout: 5000 })).toBeInTheDocument();
    act(() => {
      useTimeRangeStore.getState().pushRange(zoom(5));
      useTimeRangeStore.getState().pushRange(zoom(4));
      useTimeRangeStore.getState().pushRange(zoom(3));
    });

    await goTo("全体監視");

    act(() => window.history.back());

    expect(await screen.findByText("炉の温度", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(useUiStore.getState().view).toBe("main");
    await vi.waitFor(() => expect(useTimeRangeStore.getState().range).toEqual(zoom(3)));
  });

  it("一覧に無い（消した）ダッシュボードの履歴に戻ったときは、何もしない（見つからない画面にしない）", async () => {
    renderWithQueryClient(<App />);
    expect(await screen.findByText("炉の温度", {}, { timeout: 5000 })).toBeInTheDocument();
    const rail = screen.getByRole("navigation", { name: "メインメニュー" });
    act(() => within(rail).getByRole("button", { name: "全体監視" }).click());

    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate", { state: { factoreyeDashboard: "deleted" } }));
    });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(useUiStore.getState().view).toBe("overview");
    expect(useUiStore.getState().selectedDashboardId).not.toBe("deleted");
  });
});

describe("ダッシュボードを切り替えた後の「戻る」", () => {
  const HOUR = 60 * 60 * 1000;
  /** 名前とグラフの題名だけが違うダッシュボード */
  const board = (id: string, name: string): DashboardDetail => ({
    ...dashboard,
    id,
    name,
    widgets: [{ ...graph, id: `w-${id}`, dashboardId: id, config: { title: `${name}のグラフ` } }],
  });
  const boards = [board("d1", "ライン1"), board("d2", "ライン2"), board("d3", "ライン3")];

  beforeEach(() => {
    vi.mocked(api.fetchDashboards).mockResolvedValue(boards);
    vi.mocked(api.fetchDashboard).mockImplementation(async (id) => boards.find((b) => b.id === id) ?? boards[0]);
    useUiStore.setState({ selectedDashboardId: "d1" });
  });

  afterEach(() => {
    localStorage.removeItem("factoreye_time_range");
  });

  /** 左の一覧で、ダッシュボードを切り替える */
  async function switchTo(name: string) {
    const list = await within(screen.getByRole("navigation", { name: "メインメニュー" })).findByRole("list", { name: "ダッシュボードの切り替え" });
    act(() => within(list).getByRole("button", { name }).click());
    expect(await screen.findByText(`${name}のグラフ`)).toBeInTheDocument();
  }

  it("A を（範囲を変えずに）B へ切り替え →「戻る」1 回で A に帰る（アプリの外へ出ない）", async () => {
    localStorage.setItem("factoreye_time_range", JSON.stringify({ mode: "relative", durationMs: 6 * HOUR }));
    renderWithQueryClient(<App />);
    expect(await screen.findByText("ライン1のグラフ")).toBeInTheDocument();
    const urlOfA = window.location.href;
    await switchTo("ライン2");

    act(() => window.history.back());

    expect(await screen.findByText("ライン1のグラフ")).toBeInTheDocument();
    expect(useUiStore.getState().selectedDashboardId).toBe("d1");
    expect(window.location.href).toBe(urlOfA);
  });

  it("A → B → C と切り替え →「戻る」で B、もう 1 回で A（出る直前の 24 時間）に帰る", async () => {
    renderWithQueryClient(<App />);
    expect(await screen.findByText("ライン1のグラフ")).toBeInTheDocument();
    act(() => useTimeRangeStore.getState().pushRange({ mode: "relative", durationMs: 24 * HOUR }));
    await switchTo("ライン2");
    await switchTo("ライン3");

    act(() => window.history.back());
    expect(await screen.findByText("ライン2のグラフ")).toBeInTheDocument();
    expect(useUiStore.getState().selectedDashboardId).toBe("d2");

    act(() => window.history.back());
    expect(await screen.findByText("ライン1のグラフ")).toBeInTheDocument();
    expect(useUiStore.getState().selectedDashboardId).toBe("d1");
    await vi.waitFor(() => expect(useTimeRangeStore.getState().range).toEqual({ mode: "relative", durationMs: 24 * HOUR }));
  });

  it("B で範囲を変えていたら、B の中の範囲の履歴をたどってから A へ帰る", async () => {
    renderWithQueryClient(<App />);
    expect(await screen.findByText("ライン1のグラフ")).toBeInTheDocument();
    await switchTo("ライン2");
    act(() => useTimeRangeStore.getState().pushRange({ mode: "relative", durationMs: 12 * HOUR }));

    act(() => window.history.back());
    await vi.waitFor(() => expect(useTimeRangeStore.getState().range).not.toEqual({ mode: "relative", durationMs: 12 * HOUR }));
    expect(screen.getByText("ライン2のグラフ")).toBeInTheDocument();

    act(() => window.history.back());
    expect(await screen.findByText("ライン1のグラフ")).toBeInTheDocument();
  });

  it("全体監視から帰った後に「進む」を押しても、URL の範囲は消えない", async () => {
    renderWithQueryClient(<App />);
    expect(await screen.findByText("ライン1のグラフ")).toBeInTheDocument();
    act(() => within(screen.getByRole("navigation", { name: "メインメニュー" })).getByRole("button", { name: "全体監視" }).click());
    await vi.waitFor(() => expect(screen.queryByText("ライン1のグラフ")).not.toBeInTheDocument());
    act(() => window.history.back());
    expect(await screen.findByText("ライン1のグラフ")).toBeInTheDocument();
    const search = window.location.search;

    act(() => window.history.forward());
    await vi.waitFor(() => expect(window.history.state).toMatchObject({ factoreyeDashboard: "d1" }));
    expect(window.location.search).toBe(search);
  });
});
