/**
 * スマホの画面の不具合の再発を防ぐテスト（確認なしの確定・保存の失敗・回転・通信エラーなど）。
 */
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useEditorStore } from "../../store/useEditorStore";
import { useUiStore } from "../../store/useUiStore";
import { drag, resetGrab } from "../../test/grab";
import { act, fireEvent, renderHook, renderWithQueryClient, screen, waitFor, within } from "../../test/test-utils";
import type { Alarm, DashboardDetail, Sensor, Widget } from "../../types";
import { useNarrowScreen } from "../../hooks/useNarrowScreen";
import { startLimit } from "../settings/sensor-scale";
import { AlarmAlertWidget } from "../widgets/AlarmAlertWidget";
import { PhoneApp } from "./PhoneApp";
import { Stepper } from "./ui";
import { useDraftGuard } from "./useDraftGuard";
import { tileHeight } from "./widget-info";

vi.mock("../../lib/api", () => ({
  API_BASE_URL: "",
  fetchHealth: vi.fn(),
  fetchDashboard: vi.fn(),
  fetchDashboards: vi.fn(),
  updateDashboard: vi.fn(),
  fetchSensors: vi.fn(),
  updateSensor: vi.fn(),
  fetchLatestReadings: vi.fn(),
  fetchSensorReadings: vi.fn(),
  fetchSensorReadingsDownsampled: vi.fn(),
  fetchSensorReadingsAggregate: vi.fn(),
  fetchAlarms: vi.fn(),
  acknowledgeAlarm: vi.fn(),
  fetchLineConfig: vi.fn(),
  addWidget: vi.fn(),
  updateWidget: vi.fn(),
  deleteWidget: vi.fn(),
  fetchDevices: vi.fn(),
  createDevice: vi.fn(),
}));

import * as api from "../../lib/api";

const at = "2024-01-01T00:00:00.000Z";
const sensor: Sensor = {
  id: "s1", name: "炉の温度", ingestKey: "temp", unit: "℃", thresholdMinWarning: null, thresholdMinCritical: null,
  thresholdMaxWarning: null, thresholdMaxCritical: null, thresholdDeadBand: 0, enabled: true, createdAt: at, updatedAt: at,
};
const widget = (id: string, title: string, over: Partial<Widget> = {}): Widget => ({
  id, dashboardId: "d1", sensorId: null, type: "AlarmAlert", gridColumn: 1, gridRow: 1, gridWidth: 4, gridHeight: 4, config: { title }, createdAt: at, updatedAt: at, ...over,
});
const first = widget("w1", "1 つ目");
const second = widget("w2", "2 つ目", { gridColumn: 5 });
const dashboard: DashboardDetail = { id: "d1", name: "確認用", description: null, layoutConfig: { order: 2 }, widgets: [first, second], createdAt: at, updatedAt: at };
const alarm: Alarm = { id: "a1", sensorId: "s1", triggeredAt: at, resolvedAt: null, acknowledgedAt: null, acknowledgedBy: null, value: 91, status: "active", thresholdBreached: "max", severity: "critical" };
const initialUi = useUiStore.getState();

/** matchMedia を、問い合わせの文字ごとの答えに差し替える */
function media(matches: (query: string) => boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: matches(query), addEventListener: () => {}, removeEventListener: () => {} }));
}

beforeEach(() => {
  resetGrab();
  let saved = dashboard;
  vi.mocked(api.fetchHealth).mockResolvedValue({ status: "ok" } as Awaited<ReturnType<typeof api.fetchHealth>>);
  vi.mocked(api.fetchDashboard).mockImplementation(async () => saved);
  vi.mocked(api.fetchDashboards).mockImplementation(async () => [saved]);
  vi.mocked(api.updateDashboard).mockImplementation(async (_id, data) => (saved = { ...saved, ...data } as DashboardDetail));
  vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
  vi.mocked(api.updateSensor).mockResolvedValue(sensor);
  vi.mocked(api.fetchLatestReadings).mockResolvedValue({ readings: [{ sensorId: "s1", value: 80, recordedAt: new Date().toISOString() }], total: 1 } as Awaited<ReturnType<typeof api.fetchLatestReadings>>);
  vi.mocked(api.fetchSensorReadings).mockResolvedValue({ readings: [], total: 0 });
  vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({ bucketSeconds: 60, buckets: [] });
  vi.mocked(api.fetchAlarms).mockResolvedValue({ alarms: [], total: 0 });
  vi.mocked(api.fetchLineConfig).mockResolvedValue({ definition: { lines: [], shifts: [] }, revision: 0 });
  vi.mocked(api.fetchDevices).mockResolvedValue([]);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  useUiStore.setState(initialUi, true);
  useEditorStore.getState().reset();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

const user = () => userEvent.setup();
const heading = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name });
const toast = () => screen.getByRole("status").textContent;

async function openPhone() {
  renderWithQueryClient(<PhoneApp />);
  await screen.findByRole("button", { name: "1 つ目を開く" });
  return user();
}

async function openSensor() {
  const me = await openPhone();
  await me.click(screen.getByRole("button", { name: "設定" }));
  await me.click(screen.getByRole("button", { name: /^センサー/ }));
  await me.click(await screen.findByRole("button", { name: /^炉の温度/ }));
  return me;
}

describe("1. アラームの行の払い", () => {
  it("スマホでは、行を横に払っても確認しない（ボタンだけ）", async () => {
    media((query) => query.includes("max-width"));
    vi.mocked(api.fetchAlarms).mockImplementation(async (status) => (status === "active" ? { alarms: [alarm], total: 1 } : { alarms: [], total: 0 }));
    renderWithQueryClient(<AlarmAlertWidget />);

    drag(await screen.findByRole("group", { name: "炉の温度 のアラーム" }), { from: [200, 0], to: [40, 2] });

    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(api.acknowledgeAlarm).not.toHaveBeenCalled();
  });
});

describe("2. アラームを出す値", () => {
  it("空から ＋ を押しても保存せず、今の値（80）より上の値が入る。「保存する」でまとめて保存する", async () => {
    const me = await openSensor();
    await me.click(screen.getByRole("button", { name: /アラームを出す値/ }));

    await me.click(screen.getByRole("button", { name: /危険：これより上.*を増やす/ }));

    expect(api.updateSensor).not.toHaveBeenCalled();
    const value = Number((screen.getByRole("spinbutton", { name: /危険：これより上/ }) as HTMLInputElement).value);
    expect(value).toBeGreaterThan(80);
    await me.click(screen.getByRole("button", { name: "保存する" }));
    await waitFor(() => expect(api.updateSensor).toHaveBeenCalledWith("s1", expect.objectContaining({ thresholdMaxCritical: value })));
  });

  it("保存していないまま戻ると確かめる", async () => {
    const me = await openSensor();
    await me.click(screen.getByRole("button", { name: /アラームを出す値/ }));
    await me.click(screen.getByRole("button", { name: /危険：これより上.*を増やす/ }));

    await me.click(screen.getByRole("button", { name: "‹ 戻る" }));

    expect(await screen.findByRole("dialog", { name: "変更を破棄しますか" })).toBeInTheDocument();
    expect(api.updateSensor).not.toHaveBeenCalled();
  });
});

describe("3. 保存に失敗したら、成功の通知を出さない", () => {
  const failed = () => Promise.reject(new Error("500"));

  it("並び替え", async () => {
    vi.mocked(api.updateDashboard).mockImplementation(failed);
    vi.mocked(api.updateWidget).mockImplementation(failed);
    const me = await openPhone();
    await me.click(screen.getByRole("button", { name: "⇅ 並び替え" }));

    await me.click(await screen.findByRole("button", { name: "2 つ目を上へ" }));

    await waitFor(() => expect(toast()).toMatch(/失敗|できません/));
    expect(toast()).not.toContain("順番を変えました");
  });

  it("同じものをもう 1 つ", async () => {
    vi.mocked(api.addWidget).mockImplementation(failed);
    const me = await openPhone();
    await me.click(screen.getByRole("button", { name: "1 つ目を開く" }));

    await me.click(screen.getByRole("button", { name: /同じものをもう 1 つ/ }));

    await waitFor(() => expect(toast()).toMatch(/失敗|できません/));
    expect(toast()).not.toContain("増やしました");
  });

  it("別のセンサーにする", async () => {
    const value = widget("w1", "1 つ目", { type: "StatValue" });
    vi.mocked(api.fetchDashboard).mockResolvedValue({ ...dashboard, widgets: [value] });
    vi.mocked(api.updateWidget).mockImplementation(failed);
    const me = await openPhone();
    await me.click(screen.getByRole("button", { name: "1 つ目を開く" }));
    await me.click(screen.getByRole("button", { name: /別のセンサーにする/ }));

    await me.click(await screen.findByRole("button", { name: /^炉の温度/ }));

    await waitFor(() => expect(toast()).toMatch(/失敗|できません/));
    expect(toast()).not.toContain("替えました");
  });
});

describe("4. スマホの並び順は、PC の配置と別に持つ", () => {
  it("layoutConfig に順番だけを保存し、部品の位置は変えない。元に戻せる", async () => {
    const me = await openPhone();
    await me.click(screen.getByRole("button", { name: "⇅ 並び替え" }));
    await me.click(await screen.findByRole("button", { name: "2 つ目を上へ" }));

    await waitFor(() => expect(api.updateDashboard).toHaveBeenCalledWith("d1", { layoutConfig: { order: 2, phoneOrder: ["w2", "w1"] } }));
    expect(api.updateWidget).not.toHaveBeenCalled();
    await me.click(await screen.findByRole("button", { name: "元に戻す" }));
    await waitFor(() => expect(api.updateDashboard).toHaveBeenLastCalledWith("d1", { layoutConfig: { order: 2, phoneOrder: ["w1", "w2"] } }));
  });

  it("保存が遅くても、↑ ↓ を続けて押した分が抜けない（13）", async () => {
    const third = widget("w3", "3 つ目", { gridRow: 5 });
    let saved: DashboardDetail = { ...dashboard, widgets: [first, second, third] };
    vi.mocked(api.fetchDashboard).mockImplementation(async () => saved);
    vi.mocked(api.updateDashboard).mockImplementation(async (_id, data) => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return (saved = { ...saved, ...data } as DashboardDetail);
    });
    const me = await openPhone();
    await me.click(screen.getByRole("button", { name: "⇅ 並び替え" }));

    await me.click(await screen.findByRole("button", { name: "1 つ目を下へ" }));
    await me.click(screen.getByRole("button", { name: "1 つ目を下へ" }));

    await waitFor(() => expect(saved.layoutConfig.phoneOrder).toEqual(["w2", "w3", "w1"]), { timeout: 3000 });
  });
});

describe("5. 選んだ期間", () => {
  it("画面に戻っても、URL（再読み込みで読む所）に残る", async () => {
    const me = await openPhone();
    await me.click(screen.getByRole("button", { name: /期間を替える/ }));
    await me.click(screen.getByRole("button", { name: "6時間" }));

    await screen.findByRole("button", { name: "1 つ目を開く" });
    await waitFor(() => expect(window.location.search).toContain("range=6h"));
  });
});

describe("6. 端末を回しても、スマホの画面のまま", () => {
  it("指の端末で短い辺が 575px 以下なら、横向きでもスマホ", () => {
    media((query) => query.includes("coarse"));
    vi.stubGlobal("screen", { width: 844, height: 390 });

    expect(renderHook(() => useNarrowScreen()).result.current).toBe(true);
  });

  it("タブレット（短い辺が 576px 以上）とマウスの広い画面は、PC の画面", () => {
    media((query) => query.includes("coarse"));
    vi.stubGlobal("screen", { width: 1180, height: 820 });
    expect(renderHook(() => useNarrowScreen()).result.current).toBe(false);

    media(() => false);
    vi.stubGlobal("screen", { width: 844, height: 390 });
    expect(renderHook(() => useNarrowScreen()).result.current).toBe(false);
  });
});

describe("7. アラームを取得できないとき", () => {
  it("「出ているアラームはありません」と出さない", async () => {
    vi.mocked(api.fetchAlarms).mockRejectedValue(new Error("500"));
    const me = await openPhone();

    await me.click(screen.getByRole("button", { name: "全体監視" }));

    expect(await screen.findByText(/アラームの状況を確認できません/)).toBeInTheDocument();
    expect(screen.queryByText("出ているアラームはありません。")).not.toBeInTheDocument();
  });
});

describe("9. 今と同じ見せ方を選んだとき", () => {
  it("作り直さない", async () => {
    const me = await openPhone();
    vi.mocked(api.fetchDashboard).mockResolvedValue({ ...dashboard, widgets: [widget("w1", "1 つ目", { type: "StatValue", sensorId: "s1" })] });
    await me.click(screen.getByRole("button", { name: "1 つ目を開く" }));
    await me.click(await screen.findByRole("button", { name: /見せ方を変える/ }, { timeout: 3000 }));

    await me.click(await screen.findByRole("button", { name: "大きな数字の見本を開く" }));

    await screen.findByRole("button", { name: "1 つ目を開く" });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(api.addWidget).not.toHaveBeenCalled();
  });
});

describe("10. 入力中の文字と、保存の失敗", () => {
  it("端末の「戻る」でも、入力中の表示の名前を保存する", async () => {
    vi.mocked(api.updateWidget).mockResolvedValue(first);
    const me = await openPhone();
    await me.click(screen.getByRole("button", { name: "1 つ目を開く" }));
    await me.click(screen.getByRole("button", { name: /名前や細かい設定/ }));
    await me.type(screen.getByRole("textbox", { name: "表示の名前" }), "改");

    act(() => window.history.back());

    await waitFor(() => expect(api.updateWidget).toHaveBeenCalledWith("w1", expect.objectContaining({ config: { title: "1 つ目改" } })));
  });

  it("センサーの名前を保存できなければ、画面はそのままで理由を出す", async () => {
    vi.mocked(api.updateSensor).mockRejectedValue(new Error("409"));
    const me = await openSensor();
    await me.click(screen.getByRole("button", { name: /名前と単位/ }));
    await me.type(screen.getByRole("textbox", { name: "名前" }), "改");

    await me.click(screen.getByRole("button", { name: "保存する" }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(await heading("名前と単位")).toBeInTheDocument();
  });

  it("受信キーを直して保存する。機器も書き直す注意を出す", async () => {
    vi.mocked(api.updateSensor).mockResolvedValue({} as never);
    const me = await openSensor();
    await me.click(screen.getByRole("button", { name: /機器のつなぎ方/ }));
    await me.click(screen.getByRole("button", { name: "受信キーを直す ›" }));
    expect(screen.getByText(/書き直すまで、このセンサーは受信できません/)).toBeInTheDocument();
    const box = screen.getByRole("textbox", { name: "新しい受信キー" });
    await me.clear(box);
    await me.type(box, " new-key ");

    await me.click(screen.getByRole("button", { name: "保存する" }));

    await waitFor(() => expect(api.updateSensor).toHaveBeenCalledWith(expect.any(String), { ingestKey: "new-key" }));
    expect(await heading("機器のつなぎ方")).toBeInTheDocument();
  });

  it("名前を直したまま端末の「戻る」を押すと確かめる", async () => {
    const me = await openSensor();
    await me.click(screen.getByRole("button", { name: /名前と単位/ }));
    await me.type(screen.getByRole("textbox", { name: "名前" }), "改");

    act(() => window.history.back());

    expect(await screen.findByRole("dialog", { name: "変更を破棄しますか" })).toBeInTheDocument();
  });
});

describe("11. 機器のキーの小窓", () => {
  it("「控えました」の前は、端末の「戻る」で閉じない", async () => {
    vi.mocked(api.createDevice).mockResolvedValue({ id: "dev", name: "atom", line: null, createdAt: at, revokedAt: null, keyHint: "abcdef", lastReceivedAt: null, sensors: [], key: "secret-key" });
    const me = await openPhone();
    await me.click(screen.getByRole("button", { name: "設定" }));
    await me.click(screen.getByRole("button", { name: /^機器と送信キー/ }));
    await me.click(screen.getByRole("button", { name: "＋ 機器を追加してキーを出す" }));
    await me.type(screen.getByRole("textbox", { name: "機器名" }), "atom");
    await me.click(screen.getByRole("button", { name: "追加してキーを発行" }));
    await screen.findByRole("dialog", { name: "キーを控えてください" });

    act(() => window.history.back());

    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(screen.getByRole("dialog", { name: "キーを控えてください" })).toBeInTheDocument();

    // 控えたあとは、小窓の「閉じる」で一覧へ戻れる
    await me.click(screen.getByRole("checkbox", { name: "控えました" }));
    await me.click(within(screen.getByRole("dialog")).getByRole("button", { name: "閉じる" }));
    expect(await screen.findByRole("button", { name: "＋ 機器を追加してキーを出す" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("12・13. 数の入力", () => {
  it("± で正負を替えられる（iPhone の数字キーボードにはマイナスが無い）", async () => {
    const changed = vi.fn();
    renderWithQueryClient(<Stepper label="下限" value={20} onChange={changed} />);

    await user().click(screen.getByRole("button", { name: "下限の正負を替える" }));

    expect(changed).toHaveBeenCalledWith(-20);
  });

  it("保存が遅れて古い値が届いても、続けて押した分が抜けない", () => {
    const changed = vi.fn();
    const view = renderWithQueryClient(<Stepper label="目標" value={200} step={10} onChange={changed} />);
    const plus = screen.getByRole("button", { name: "目標を増やす" });
    fireEvent.click(plus);
    fireEvent.click(plus);

    // 1 回目の保存だけが反映された
    view.rerender(<Stepper label="目標" value={210} step={10} onChange={changed} />);
    fireEvent.click(plus);

    expect(changed).toHaveBeenLastCalledWith(230);
    expect(screen.getByRole("spinbutton", { name: "目標" })).toHaveValue(230);
  });
});

describe("15. 通知と期間のボタン", () => {
  it("左右に払って画面を替えたときの通知が残る", async () => {
    vi.mocked(api.fetchDashboards).mockResolvedValue([dashboard, { ...dashboard, id: "d2", name: "2 つ目の画面" }]);
    vi.mocked(api.fetchDashboard).mockImplementation(async (id) => ({ ...dashboard, id }));
    useUiStore.setState({ selectedDashboardId: "d1" });
    await openPhone();
    const board = screen.getByRole("button", { name: "1 つ目を開く" });

    fireEvent.touchStart(board, { touches: [{ clientX: 300, clientY: 10 }] });
    fireEvent.touchEnd(board, { changedTouches: [{ clientX: 50, clientY: 12 }] });

    await waitFor(() => expect(useUiStore.getState().selectedDashboardId).toBe("d2"));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(within(screen.getByRole("status")).getByText("「2 つ目の画面」の画面です")).toBeInTheDocument();
  });

  it("期間の無い部品の「大きく見る」には、期間のボタンを出さない", async () => {
    const me = await openPhone();
    await me.click(screen.getByRole("button", { name: "1 つ目を開く" }));

    await me.click(screen.getByRole("button", { name: /大きく見る/ }));

    expect(screen.queryByRole("button", { name: "24時間" })).not.toBeInTheDocument();
  });
});

describe("再評価で見つかったもの", () => {
  it("危険を先に入れても、注意は今の値と危険の間に入る。危険は注意の外側に入る", () => {
    const critical = startLimit(sensor, "thresholdMaxCritical", 26);
    const warning = startLimit({ ...sensor, thresholdMaxCritical: critical }, "thresholdMaxWarning", 26);
    expect(warning).toBeGreaterThan(26);
    expect(warning).toBeLessThan(critical);
    expect(startLimit({ ...sensor, thresholdMaxWarning: 90 }, "thresholdMaxCritical", 26)).toBeGreaterThan(90);
    const low = startLimit(sensor, "thresholdMinCritical", 26);
    const lowWarning = startLimit({ ...sensor, thresholdMinCritical: low }, "thresholdMinWarning", 26);
    expect(lowWarning).toBeLessThan(26);
    expect(lowWarning).toBeGreaterThan(low);
  });

  it("7 インチのタッチ画面（800x480）は PC の画面、横のスマホ（932x430）はスマホの画面", () => {
    media((query) => query === "(pointer: coarse)");
    vi.stubGlobal("screen", { width: 800, height: 480 });
    expect(renderHook(() => useNarrowScreen()).result.current).toBe(false);
    vi.stubGlobal("screen", { width: 932, height: 430 });
    expect(renderHook(() => useNarrowScreen()).result.current).toBe(true);
  });

  it("保存が終わる前に画面を離れても、2 つ戻らない", () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const twice = renderHook(() => useDraftGuard(true));
    twice.result.current.leave();
    twice.result.current.leave();
    expect(back).toHaveBeenCalledTimes(1);
    const gone = renderHook(() => useDraftGuard(true));
    gone.unmount();
    gone.result.current.leave();
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });

  it("線の多いグラフは、凡例の分だけ高くする", () => {
    const graph = (ids: string[]) => widget("g", "", { type: "SensorGraph", sensorId: ids[0], config: { sensorIds: ids } });
    expect(tileHeight(graph(["a", "b", "c"]))).toBeGreaterThan(tileHeight(graph(["a"])) as number);
  });
});
