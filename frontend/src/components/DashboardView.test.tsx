import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { act, cleanup, createEvent, fireEvent, renderWithQueryClient, screen, waitFor, within } from "../test/test-utils";
import { useCursorTimeStore } from "../store/useCursorTimeStore";
import { useEditorStore } from "../store/useEditorStore";
import { useKioskStore } from "../store/useKioskStore";
import { useUiStore } from "../store/useUiStore";
import { drag, pointAt, resetGrab, setBox } from "../test/grab";
import type { DashboardDetail, Sensor, Widget } from "../types";
import { DashboardNavList } from "./DashboardNavList";
import { DashboardView } from "./DashboardView";

vi.mock("../lib/api", () => ({
  fetchDashboard: vi.fn(),
  fetchDashboards: vi.fn(),
  deleteDashboard: vi.fn(),
  createDashboard: vi.fn(),
  updateDashboard: vi.fn(),
  updateWidget: vi.fn(),
  addWidget: vi.fn(),
  deleteWidget: vi.fn(),
  fetchSensors: vi.fn(),
  fetchSensorReadings: vi.fn(),
  fetchSensorReadingsAggregate: vi.fn(),
  fetchSensorReadingsDownsampled: vi.fn(),
  fetchAlarms: vi.fn(),
}));

import * as api from "../lib/api";

const emptyDashboard: DashboardDetail = {
  id: "d1",
  name: "工場A",
  description: "メイン工場の監視",
  layoutConfig: {},
  widgets: [],
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
};

function makeSensor(id: string, name: string, unit = "℃"): Sensor {
  return {
    id,
    name,
    ingestKey: id,
    unit,
    thresholdMinWarning: null,
    thresholdMinCritical: null,
    thresholdMaxWarning: null,
    thresholdMaxCritical: null,
    thresholdDeadBand: 0,
    enabled: true,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
  };
}

function makeWidget(overrides: Partial<Widget> = {}): Widget {
  return {
    id: "w1",
    dashboardId: "d1",
    sensorId: null,
    type: "AlarmAlert",
    gridColumn: 1,
    gridRow: 1,
    gridWidth: 4,
    gridHeight: 4,
    config: {},
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const sensors = [makeSensor("s1", "乾燥炉 温度"), makeSensor("s2", "ライン1 生産数", "個"), makeSensor("s3", "ライン1 稼働", "")];

beforeEach(() => {
  resetGrab();
  useEditorStore.getState().reset();
  useUiStore.setState({ kiosk: false });
  useKioskStore.setState({ cycleSeconds: 0, cycleExcluded: [] });
  vi.mocked(api.fetchSensors).mockResolvedValue(sensors);
  vi.mocked(api.fetchDashboards).mockResolvedValue([]);
  vi.mocked(api.fetchSensorReadings).mockResolvedValue({ readings: [], total: 0 });
  vi.mocked(api.fetchSensorReadingsAggregate).mockResolvedValue({ sum: 0, count: 0 });
  vi.mocked(api.fetchAlarms).mockResolvedValue({ alarms: [], total: 0 });
});

afterEach(() => {
  vi.restoreAllMocks();
  useEditorStore.getState().reset();
});

type User = ReturnType<typeof userEvent.setup>;

/** 上のつまみを「直す」にする */
async function startEditing(user: User) {
  await user.click(await screen.findByRole("radio", { name: "直す" }));
}

/** 下の棚の「一覧」で、センサーの一覧の窓を開く */
async function openShelf(user: User) {
  await user.click(screen.getByRole("button", { name: "☰ 一覧" }));
  return screen.getByRole("complementary", { name: "センサー棚" });
}

/** 下の棚のセンサーの札（センサーの取得を待つ） */
const sensorChip = (name: string) => screen.findByRole("button", { name: new RegExp(`^${name}`) });

describe("DashboardView", () => {
  it("画面表示中の自動切替は、間隔が過ぎたら次のダッシュボードへ移り、モードを保つ", async () => {
    const other = { ...emptyDashboard, id: "d2", name: "工場B", widgets: [] };
    vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
    vi.mocked(api.fetchDashboards).mockResolvedValue([emptyDashboard, other]);
    useKioskStore.setState({ cycleSeconds: 10, cycleExcluded: [] });
    useUiStore.setState({ selectedDashboardId: "d1", kiosk: true });
    renderWithQueryClient(<DashboardView dashboardId="d1" />);
    await screen.findByRole("button", { name: "操作バーを出す" });

    await waitFor(() => expect(useUiStore.getState().selectedDashboardId).toBe("d2"), { timeout: 12000 });
    expect(useUiStore.getState().kiosk).toBe(true);
    useKioskStore.setState({ cycleSeconds: 0 });
  }, 15000);

  it("「壁掛け」で操作類を隠し、右へ引く帯（Enter）で元に戻る", async () => {
    vi.mocked(api.fetchDashboard).mockResolvedValue({ ...emptyDashboard, widgets: [makeWidget({ type: "StatValue", sensorId: "s1" })] });
    const user = userEvent.setup();
    renderWithQueryClient(<DashboardView dashboardId="d1" />);

    await user.click(await screen.findByRole("radio", { name: "壁掛け" }));
    expect(useUiStore.getState().kiosk).toBe(true);
    expect(screen.queryByRole("radio", { name: "直す" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "下の棚" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "操作バーを出す", hidden: true }));
    (await screen.findByRole("button", { name: /壁掛けを終える/ })).focus();
    await user.keyboard("{Enter}");
    expect(useUiStore.getState().kiosk).toBe(false);
    expect(await screen.findByRole("radio", { name: "直す" })).toBeInTheDocument();
  });

  it("ダッシュボードを閉じると、グラフのカーソルは「今」（現在位置）に戻る（次に開いたとき、前の位置から始まらない）", async () => {
    vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
    const { unmount } = renderWithQueryClient(<DashboardView dashboardId="d1" />);
    await screen.findByRole("heading", { name: "工場A" });
    act(() => useCursorTimeStore.getState().setTime(123456));

    unmount();

    expect(useCursorTimeStore.getState().time).toBeNull();
  });

  it("ダッシュボードを開くときも、グラフのカーソルは「今」から始まる（ほかの画面で動かした時刻を引き継がない）", async () => {
    vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
    act(() => useCursorTimeStore.getState().setTime(123456));

    renderWithQueryClient(<DashboardView dashboardId="d1" />);
    await screen.findByRole("heading", { name: "工場A" });

    expect(useCursorTimeStore.getState().time).toBeNull();
  });

  it("ローディング中はスピナーテキストを表示する", () => {
    vi.mocked(api.fetchDashboard).mockReturnValue(new Promise(() => {}));

    renderWithQueryClient(<DashboardView dashboardId="d1" />);

    expect(screen.getByText("読み込み中...")).toBeInTheDocument();
  });

  it("取得に失敗したとき、エラーと再試行・先頭を開く導線を表示する", async () => {
    vi.mocked(api.fetchDashboard).mockRejectedValue(new Error("boom"));

    renderWithQueryClient(<DashboardView dashboardId="d1" />);

    expect(await screen.findByText("ダッシュボードを取得できませんでした。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "再試行" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "先頭のダッシュボードを開く" })).toBeInTheDocument();
    expect(screen.queryByText("読み込み中...")).not.toBeInTheDocument();
  });

  it("取得に失敗したとき「先頭のダッシュボードを開く」で、選びを外す（DashboardHome が最後に見たもの・先頭を開く）", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchDashboard).mockRejectedValue(new Error("boom"));
    useUiStore.setState({ selectedDashboardId: "d1" });

    renderWithQueryClient(<DashboardView dashboardId="d1" />);
    await user.click(await screen.findByRole("button", { name: "先頭のダッシュボードを開く" }));

    expect(useUiStore.getState().selectedDashboardId).toBeNull();
  });

  it("ダッシュボード名と説明を表示する", async () => {
    vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
    vi.mocked(api.fetchSensors).mockResolvedValue([]);

    renderWithQueryClient(<DashboardView dashboardId="d1" />);

    expect(await screen.findByText("工場A")).toBeInTheDocument();
    expect(screen.getByText("メイン工場の監視")).toBeInTheDocument();
  });

  it("ウィジェットが0件のときガイドメッセージを表示する", async () => {
    vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
    vi.mocked(api.fetchSensors).mockResolvedValue([]);

    renderWithQueryClient(<DashboardView dashboardId="d1" />);

    expect(await screen.findByText(/まだウィジェットがありません/)).toBeInTheDocument();
  });

  it("グラフが 1 つも無いダッシュボードでも「🔗 リンク」の札を押せる（ダッシュボード全体のリンクは作れる）", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchDashboard).mockResolvedValue({ ...emptyDashboard, widgets: [makeWidget()] });

    renderWithQueryClient(<DashboardView dashboardId="d1" />);

    const button = await screen.findByRole("button", { name: "🔗 リンク" });
    expect(button).toBeEnabled();
    await user.click(button);
    expect(await screen.findByText(/\?dashboard=d1&range=30m$/, {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it("「🔗 リンク」で、リンクを作る窓を開く", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchDashboard).mockResolvedValue({
      ...emptyDashboard,
      widgets: [makeWidget({ id: "g1", type: "SensorGraph", sensorId: "s1" })],
    });
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({ bucketSeconds: 60, buckets: [] });

    renderWithQueryClient(<DashboardView dashboardId="d1" />);
    await user.click(await screen.findByRole("button", { name: "🔗 リンク" }));

    expect(await screen.findByRole("heading", { name: "リンクを作る（工場A）" }, { timeout: 5000 })).toBeInTheDocument();
    // 既定は「ダッシュボード全体」（graph なし）
    expect(screen.getByText(/\?dashboard=d1&range=30m$/)).toBeInTheDocument();
  });

  describe("編集モード", () => {
    // センサー棚は、広い画面（1600px 以上）でだけ最初から開く。テストは広い画面として動かす
    const originalWidth = window.innerWidth;
    beforeEach(() => {
      Object.defineProperty(window, "innerWidth", { value: 1700, configurable: true });
    });
    afterEach(() => {
      Object.defineProperty(window, "innerWidth", { value: originalWidth, configurable: true });
    });

    it("「直す」で部品とセンサーの札が棚に出る。「一覧」で窓が開き、「見る」で片付く", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await screen.findByRole("heading", { name: "工場A" });
      expect(screen.queryByRole("group", { name: "部品" })).not.toBeInTheDocument();

      await startEditing(user);

      expect(screen.getByRole("group", { name: "部品" })).toBeInTheDocument();
      expect(await sensorChip("乾燥炉 温度")).toBeInTheDocument();
      expect(screen.queryByRole("complementary", { name: "センサー棚" })).not.toBeInTheDocument();
      await openShelf(user);
      await user.click(screen.getByRole("button", { name: "センサー棚を閉じる" }));
      expect(screen.queryByRole("complementary", { name: "センサー棚" })).not.toBeInTheDocument();

      await user.click(screen.getByRole("radio", { name: "見る" }));
      expect(screen.queryByRole("group", { name: "部品" })).not.toBeInTheDocument();
    });

    it("名前を変えて入力欄を離れると、updateDashboard で保存する（保存ボタンは無い）", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
      vi.mocked(api.updateDashboard).mockResolvedValue({ ...emptyDashboard, name: "工場A更新" });

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);

      const nameInput = screen.getByRole("textbox", { name: "名前" });
      await user.clear(nameInput);
      await user.type(nameInput, "工場A更新");
      await user.tab();

      await waitFor(() =>
        expect(api.updateDashboard).toHaveBeenCalledWith("d1", expect.objectContaining({ name: "工場A更新" })),
      );
      expect(screen.queryByRole("button", { name: "保存" })).not.toBeInTheDocument();
    });

    it("名前を空にして離れても保存しない（名前は必須）", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);

      await user.clear(screen.getByRole("textbox", { name: "名前" }));
      await user.tab();

      expect(api.updateDashboard).not.toHaveBeenCalled();
      expect(screen.getByRole("textbox", { name: "名前" })).toHaveValue("工場A");
    });

    it("名前を空にして離れると、理由を出して元の名前に戻す", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);
      await user.clear(screen.getByRole("textbox", { name: "名前" }));
      await user.tab();

      expect(screen.getByRole("alert")).toHaveTextContent("名前は空にできません");
    });

    it("名前の保存中は、入力した名前を表示し続ける（古い名前に一瞬戻らない）", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
      vi.mocked(api.updateDashboard).mockReturnValue(new Promise(() => {}));

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);
      const input = screen.getByRole("textbox", { name: "名前" });
      await user.clear(input);
      await user.type(input, "新しい名前");
      await user.tab();

      await waitFor(() => expect(api.updateDashboard).toHaveBeenCalled());
      expect(screen.getByRole("textbox", { name: "名前" })).toHaveValue("新しい名前");
    });

    it("ダッシュボードの削除は、確認のあとで deleteDashboard を呼ぶ", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
      vi.mocked(api.deleteDashboard).mockResolvedValue(undefined);

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);

      await user.click(screen.getByRole("button", { name: "このダッシュボードを削除" }));
      expect(api.deleteDashboard).not.toHaveBeenCalled();
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "削除" }));

      await waitFor(() => expect(api.deleteDashboard).toHaveBeenCalledWith("d1"));
    });

    it("削除したあと、ダッシュボードの一覧を取り直し終えてから、選びを外す（古い一覧のまま、消したものを開き直さない）", async () => {
      const user = userEvent.setup();
      const other = { ...emptyDashboard, id: "d2", name: "工場B" };
      const noop = () => {};
      let finishRefetch: (value: DashboardDetail[]) => void = noop;
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
      // 削除の前は、2 つの一覧を返す。削除の後の取り直しだけ、終わりを止めておく
      let deleted = false;
      vi.mocked(api.fetchDashboards).mockImplementation(() =>
        deleted ? new Promise((resolve) => { finishRefetch = resolve; }) : Promise.resolve([emptyDashboard, other]),
      );
      vi.mocked(api.deleteDashboard).mockImplementation(async () => {
        deleted = true;
      });
      useUiStore.setState({ selectedDashboardId: "d1" });

      // 一覧を読んでいる画面（左のメニュー）が出ていて、取り直しが走る状態にする
      renderWithQueryClient(
        <>
          <DashboardNavList />
          <DashboardView dashboardId="d1" />
        </>,
      );
      await startEditing(user);
      await user.click(screen.getByRole("button", { name: "このダッシュボードを削除" }));
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "削除" }));
      await waitFor(() => expect(api.deleteDashboard).toHaveBeenCalledWith("d1"));

      // 取り直しが終わるまでは、まだ外さない
      await waitFor(() => expect(finishRefetch).not.toBe(noop));
      expect(useUiStore.getState().selectedDashboardId).toBe("d1");

      await act(async () => finishRefetch([other]));
      await waitFor(() => expect(useUiStore.getState().selectedDashboardId).toBeNull());
    });

    it("計測値のセンサーの「＋」で、グラフを新しく作る", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
      vi.mocked(api.addWidget).mockResolvedValue(makeWidget({ id: "w9", type: "SensorGraph", sensorId: "s1" }));

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);
      await openShelf(user);
      await user.click(await screen.findByRole("button", { name: "乾燥炉 温度を追加" }));

      await waitFor(() =>
        expect(api.addWidget).toHaveBeenCalledWith(
          "d1",
          expect.objectContaining({ type: "SensorGraph", sensorId: "s1", gridColumn: 1, gridRow: 1 }),
        ),
      );
    });

    it("生産数のセンサーは生産管理、稼働のセンサーは稼働ステータスになる", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
      vi.mocked(api.addWidget).mockResolvedValue(makeWidget({ id: "w9" }));

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);
      await openShelf(user);
      await user.click(await screen.findByRole("button", { name: "ライン1 生産数を追加" }));
      await user.click(await screen.findByRole("button", { name: "ライン1 稼働を追加" }));

      await waitFor(() => expect(api.addWidget).toHaveBeenCalledTimes(2));
      const types = vi.mocked(api.addWidget).mock.calls.map((c) => c[1].type);
      expect(types).toEqual(["ProductionPlan", "ProductionStatus"]);
    });

    it("センサー棚で置き方を選ぶと、その種類で新しく作る（計測値はゲージ・数値も、生産数はグラフも選べる）", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
      vi.mocked(api.addWidget).mockResolvedValue(makeWidget({ id: "w9" }));

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);
      await openShelf(user);
      await user.click(await screen.findByRole("button", { name: "乾燥炉 温度をゲージとして追加" }));
      await user.click(await screen.findByRole("button", { name: "乾燥炉 温度を数値として追加" }));
      await user.click(await screen.findByRole("button", { name: "ライン1 生産数をグラフとして追加" }));

      await waitFor(() => expect(api.addWidget).toHaveBeenCalledTimes(3));
      const calls = vi.mocked(api.addWidget).mock.calls.map((c) => [c[1].type, c[1].sensorId]);
      expect(calls).toEqual([
        ["Gauge", "s1"],
        ["StatValue", "s1"],
        ["SensorGraph", expect.any(String)],
      ]);
    });

    it("センサーを検索と種類で絞り込める", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);
      const shelf = await openShelf(user);
      await within(shelf).findByText("乾燥炉 温度");

      await user.click(within(shelf).getByRole("button", { name: "生産数" }));
      expect(within(shelf).queryByText("乾燥炉 温度")).not.toBeInTheDocument();
      expect(within(shelf).getByText("ライン1 生産数")).toBeInTheDocument();

      await user.click(within(shelf).getByRole("button", { name: "すべて" }));
      await user.type(screen.getByRole("searchbox", { name: "センサーを検索" }), "稼働");
      expect(within(shelf).queryByText("乾燥炉 温度")).not.toBeInTheDocument();
      // 検索に当たった文字は強調（<mark>）で分かれるので、強調込みの表示テキスト（textContent）で探す
      expect(within(shelf).getByText((_, element) => element?.getAttribute("title") === "ライン1 稼働" && element.textContent === "ライン1 稼働")).toBeInTheDocument();
      expect(document.querySelector("mark")?.textContent).toBe("稼働");
    });

    it("部品の札を押して選び、画面を押すと置ける", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
      vi.mocked(api.addWidget).mockResolvedValue(makeWidget({ id: "w9", type: "ProductionPlan" }));
      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);

      await user.click(screen.getByRole("button", { name: "生産管理" }));
      const surface = screen.getByTestId("drop-surface");
      pointAt(surface);
      await user.click(surface);

      await waitFor(() =>
        expect(api.addWidget).toHaveBeenCalledWith(
          "d1",
          expect.objectContaining({ type: "ProductionPlan", gridWidth: 6, gridHeight: 9, config: {} }),
        ),
      );
    });


    it("部品を選ぶと下の棚が数字の札になり、変更はすぐ updateWidget で保存される。余白を押すと部品の札に戻る", async () => {
      const user = userEvent.setup();
      const widget = makeWidget({ id: "w1", type: "SensorGraph", sensorId: "s1", config: { graphType: "line" } });
      vi.mocked(api.fetchDashboard).mockResolvedValue({ ...emptyDashboard, widgets: [widget] });
      vi.mocked(api.updateWidget).mockResolvedValue(widget);
      vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({ bucketSeconds: 60, buckets: [] });
      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);
      expect(screen.queryByRole("group", { name: "数字" })).not.toBeInTheDocument();

      await user.click(await screen.findByRole("group", { name: "グラフ" }));
      fireEvent.keyDown(within(screen.getByRole("group", { name: "数字" })).getByRole("spinbutton", { name: "形" }), { key: "ArrowUp" });

      await waitFor(() =>
        expect(api.updateWidget).toHaveBeenCalledWith("w1", expect.objectContaining({ config: expect.objectContaining({ graphType: "area" }) })),
      );
      await user.click(screen.getByTestId("drop-surface"));
      expect(screen.queryByRole("group", { name: "数字" })).not.toBeInTheDocument();
      expect(screen.getByRole("group", { name: "部品" })).toBeInTheDocument();
    });

    it("削除したあと、Ctrl+Z で作り直せる（元に戻す）", async () => {
      const user = userEvent.setup();
      const widget = makeWidget({ id: "w1", type: "AlarmAlert", config: { foo: 1 } as Widget["config"] });
      // 削除したあとの取り直しでは、ウィジェットが無い状態を返す
      vi.mocked(api.fetchDashboard)
        .mockResolvedValueOnce({ ...emptyDashboard, widgets: [widget] })
        .mockResolvedValue(emptyDashboard);
      vi.mocked(api.deleteWidget).mockResolvedValue(undefined);
      vi.mocked(api.addWidget).mockResolvedValue(widget);

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);
      await user.click(await screen.findByLabelText("ウィジェットを削除"));
      await waitFor(() => expect(api.deleteWidget).toHaveBeenCalledWith("w1"));
      expect(await screen.findAllByRole("button", { name: "元に戻す" })).toHaveLength(2); // 上部のボタンと、通知のボタン

      await user.keyboard("{Control>}z{/Control}");

      await waitFor(() =>
        expect(api.addWidget).toHaveBeenCalledWith("d1", expect.objectContaining({ type: "AlarmAlert", config: { foo: 1 } })),
      );
    });

    it("履歴が空のとき、「元に戻す」は押せない", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);

      expect(screen.getByRole("button", { name: "元に戻す" })).toBeDisabled();
    });

    describe("閲覧と編集で、画面の構造（位置・大きさに関わる部分）が変わらない", () => {
      /** ウィジェットの枠と、格子を包む枠の「寸法に関わる」class を取り出す（編集専用の飾りは含めない） */
      function layoutSignature(container: HTMLElement) {
        const grid = container.querySelector(".layout") as HTMLElement;
        const card = container.querySelector("[data-widget-id]") as HTMLElement;
        const sizing = (el: HTMLElement) =>
          el.className
            .split(/\s+/)
            // 選択の強調（色の変更と outline）・つかむ手の形は、寸法に影響しない
            .filter((c) => !/^(widget-drag-handle|cursor-|touch-|active:|border-(blue|gray)-|outline)/.test(c))
            .sort()
            .join(" ");
        return {
          surface: sizing(grid.parentElement as HTMLElement),
          card: sizing(card),
          // カード直下の子（中身の包み）の数。編集で見出しの帯などが増えていないこと（飾りは absolute の 1 つだけ）
          cardChildren: Array.from(card.children).filter((c) => !(c as HTMLElement).className.includes("absolute")).length,
          gridChildren: grid.children.length,
        };
      }

      it("格子を包む枠・ウィジェットの枠・中身の包みが、編集の前後で同じ。一覧の窓は画面に固定して重ねる", async () => {
        const user = userEvent.setup();
        const widget = makeWidget({ id: "w1", type: "AlarmAlert", gridWidth: 6, gridHeight: 5 });
        vi.mocked(api.fetchDashboard).mockResolvedValue({ ...emptyDashboard, widgets: [widget] });

        const { container } = renderWithQueryClient(<DashboardView dashboardId="d1" />);
        await screen.findByRole("group", { name: "アラーム一覧" });
        const before = layoutSignature(container);

        await startEditing(user);
        await openShelf(user);
        const after = layoutSignature(container);

        expect(after).toEqual(before);
        // 一覧の窓は、流れの中に置かず（キャンバスの幅を縮めない）、画面に固定して重ねる
        expect(screen.getByRole("complementary", { name: "センサー棚" }).className).toContain("fixed");
        // 編集用の飾り（複製・削除・つかむ目印）は、カードの中で absolute に重ねる
        const delButton = screen.getByRole("button", { name: "ウィジェットを削除" });
        expect(delButton.parentElement!.className).toContain("absolute");
      });

      it("編集中も、react-grid-layout の列数・余白・行の高さは閲覧と同じ（幅 768px 以上）", async () => {
        const user = userEvent.setup();
        const widget = makeWidget({ id: "w1", type: "AlarmAlert", gridColumn: 3, gridRow: 2, gridWidth: 6, gridHeight: 5 });
        vi.mocked(api.fetchDashboard).mockResolvedValue({ ...emptyDashboard, widgets: [widget] });

        renderWithQueryClient(<DashboardView dashboardId="d1" />);
        const cell = async () => (await screen.findByRole("group", { name: "アラーム一覧" })).parentElement!;
        const viewStyle = (await cell()).style.cssText;

        await startEditing(user);
        const editStyle = (await cell()).style.cssText;

        // transform（位置）と幅・高さが同じ
        expect(editStyle).toBe(viewStyle);
      });
    });

    it("画面に見えていないセンサー行は、データを取りに行かない", async () => {
      const user = userEvent.setup();
      // 何も画面に入らない IntersectionObserver
      class NeverVisible {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
      vi.stubGlobal("IntersectionObserver", NeverVisible);
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);
      await within(await openShelf(user)).findByText("乾燥炉 温度");

      expect(api.fetchSensorReadings).not.toHaveBeenCalled();
      expect(api.fetchSensorReadingsAggregate).not.toHaveBeenCalled();
      vi.unstubAllGlobals();
    });

    it("Delete で選択中のウィジェットを削除するが、Backspace では削除しない", async () => {
      const user = userEvent.setup();
      const widget = makeWidget({ id: "w1", type: "AlarmAlert" });
      vi.mocked(api.fetchDashboard).mockResolvedValue({ ...emptyDashboard, widgets: [widget] });
      vi.mocked(api.deleteWidget).mockResolvedValue(undefined);

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);
      await user.click(await screen.findByRole("group", { name: "アラーム一覧" }));

      await user.keyboard("{Backspace}");
      expect(api.deleteWidget).not.toHaveBeenCalled();
      await user.keyboard("{Delete}");
      await waitFor(() => expect(api.deleteWidget).toHaveBeenCalledWith("w1"));
    });


    it("棚の札にフォーカスがあっても Esc で選択を外せる。Delete では部品を消さない", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue({ ...emptyDashboard, widgets: [makeWidget({ id: "w1" })] });
      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);
      await user.click(await screen.findByRole("group", { name: "アラーム一覧" }));

      screen.getByRole("button", { name: "☰ 一覧" }).focus();
      await user.keyboard("{Delete}");
      expect(api.deleteWidget).not.toHaveBeenCalled();
      await user.keyboard("{Escape}");
      expect(useEditorStore.getState().selectedWidgetId).toBeNull();
    });

    it("空の画面には、下の棚から引き上げる案内を出す", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);

      expect(screen.getByText("下の棚から、部品やセンサーを引き上げてください")).toBeInTheDocument();
    });

    describe("センサー棚を動かせる", () => {
      const aside = () => screen.getByRole("complementary", { name: "センサー棚" });
      const handle = () => screen.getByTestId("shelf-handle");
      const leftOf = () => Number.parseInt(aside().style.left, 10);
      const topOf = () => Number.parseInt(aside().style.top, 10);

      async function openEditor() {
        const user = userEvent.setup();
        vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
        renderWithQueryClient(<DashboardView dashboardId="d1" />);
        await startEditing(user);
        await openShelf(user);
        return user;
      }

      beforeEach(() => {
        window.localStorage.clear();
        useEditorStore.getState().reset();
      });
      afterEach(() => window.localStorage.clear());

      /** jsdom の PointerEvent は座標を持たないので、座標つきのイベントを作って送る */
      function pointer(type: "pointerDown" | "pointerMove" | "pointerUp", x: number, y: number) {
        const event = createEvent[type](handle());
        Object.defineProperty(event, "clientX", { value: x });
        Object.defineProperty(event, "clientY", { value: y });
        fireEvent(handle(), event);
      }

      it("見出しにフォーカスして矢印キーで動く（Shift で大きく）。位置は保存される", async () => {
        const user = await openEditor();
        handle().focus();

        await user.keyboard("{ArrowRight}");
        const first = leftOf();
        await user.keyboard("{ArrowRight}");
        expect(leftOf() - first).toBe(16);
        await user.keyboard("{Shift>}{ArrowDown}{/Shift}");
        const y1 = topOf();
        await user.keyboard("{Shift>}{ArrowDown}{/Shift}");
        expect(topOf() - y1).toBe(64);

        expect(JSON.parse(window.localStorage.getItem("factoreye.sensorShelfPosition")!)).toEqual({ x: leftOf(), y: topOf() });
      });

      it("見出しをつかんで動かせる。動かし終えたときに保存する", async () => {
        await openEditor();
        pointer("pointerDown", 100, 100);
        pointer("pointerMove", 160, 130);
        expect(leftOf()).toBe(60);
        expect(topOf()).toBe(30);
        // 途中では保存しない
        expect(window.localStorage.getItem("factoreye.sensorShelfPosition")).toBeNull();
        pointer("pointerUp", 160, 130);
        expect(JSON.parse(window.localStorage.getItem("factoreye.sensorShelfPosition")!)).toEqual({ x: 60, y: 30 });
      });

      it("画面の外へは動かせない（見出しは常に画面内）", async () => {
        await openEditor();
        pointer("pointerDown", 100, 100);
        pointer("pointerMove", -5000, -5000);
        expect([leftOf(), topOf()]).toEqual([0, 0]);
        pointer("pointerMove", 90000, 90000);
        // 右は窓の幅が収まる位置（1700 − 272）、下は見出しが残る位置（高さ − 44）まで
        expect(leftOf()).toBe(window.innerWidth - 272);
        expect(topOf()).toBe(window.innerHeight - 44);
        pointer("pointerUp", 90000, 90000);
      });

      it("「もとの位置・大きさ」で既定の場所に戻り、保存も消える", async () => {
        const user = await openEditor();
        expect(screen.queryByRole("button", { name: /センサー棚の位置と大きさをもとに戻す/ })).not.toBeInTheDocument();
        handle().focus();
        await user.keyboard("{ArrowRight}");
        await user.click(screen.getByRole("button", { name: /センサー棚の位置と大きさをもとに戻す/ }));

        expect(aside().style.left).toBe("8px");
        expect(aside().style.bottom).not.toBe("");
        expect(window.localStorage.getItem("factoreye.sensorShelfPosition")).toBeNull();
        expect(screen.queryByRole("button", { name: /センサー棚の位置と大きさをもとに戻す/ })).not.toBeInTheDocument();
      });

      it("次に編集を始めたとき、保存した位置に出る", async () => {
        window.localStorage.setItem("factoreye.sensorShelfPosition", JSON.stringify({ x: 400, y: 220 }));
        await openEditor();
        expect([leftOf(), topOf()]).toEqual([400, 220]);
      });

      it("画面が小さくなって、棚が画面の外になったら、既定の場所に戻す", async () => {
        window.localStorage.setItem("factoreye.sensorShelfPosition", JSON.stringify({ x: 1400, y: 220 }));
        await openEditor();
        expect(leftOf()).toBe(1400);

        Object.defineProperty(window, "innerWidth", { value: 1000, configurable: true });
        act(() => {
          window.dispatchEvent(new Event("resize"));
        });

        await waitFor(() => expect(aside().style.left).toBe("8px"));
        expect(useEditorStore.getState().shelfPos).toBeNull();
        // 表示だけ既定に戻す。保存した位置は消さない（ズームや回転で一時的に画面が狭くなっただけかもしれない）
        expect(JSON.parse(window.localStorage.getItem("factoreye.sensorShelfPosition")!)).toEqual({ x: 1400, y: 220 });
      });

      it("画面が元の大きさに戻ったあとの編集では、保存した位置が復元される", async () => {
        window.localStorage.setItem("factoreye.sensorShelfPosition", JSON.stringify({ x: 1400, y: 220 }));
        const user = await openEditor();
        Object.defineProperty(window, "innerWidth", { value: 1000, configurable: true });
        act(() => {
          window.dispatchEvent(new Event("resize"));
        });
        await waitFor(() => expect(aside().style.left).toBe("8px"));

        Object.defineProperty(window, "innerWidth", { value: 1700, configurable: true });
        await user.click(screen.getByRole("radio", { name: "見る" }));
        await startEditing(user);
        await openShelf(user);

        expect(leftOf()).toBe(1400);
      });

      it("640px 未満に縮めたら、すぐに下寄せの固定に切り替わる", async () => {
        window.localStorage.setItem("factoreye.sensorShelfPosition", JSON.stringify({ x: 400, y: 220 }));
        await openEditor();
        expect(leftOf()).toBe(400);

        Object.defineProperty(window, "innerWidth", { value: 600, configurable: true });
        act(() => {
          window.dispatchEvent(new Event("resize"));
        });

        await waitFor(() => expect(aside().style.left).toBe("8px"));
        expect(aside().style.bottom).not.toBe("");
      });

      it("つかんだポインター以外（タッチの 2 本目の指）の動きは無視し、取り消し（pointercancel）でも保存する", async () => {
        await openEditor();
        const send = (type: "pointerDown" | "pointerMove" | "pointerCancel", id: number, x: number, y: number) => {
          const event = createEvent[type](handle());
          Object.defineProperty(event, "pointerId", { value: id });
          Object.defineProperty(event, "clientX", { value: x });
          Object.defineProperty(event, "clientY", { value: y });
          fireEvent(handle(), event);
        };
        // 既定の位置は、時間の操作の実測に依存する（環境で変わる）。動く前の値を読んで、変わらないことを比べる
        const before = [aside().style.left, aside().style.top];
        send("pointerDown", 1, 100, 100);
        send("pointerMove", 2, 400, 400); // 別の指
        expect([aside().style.left, aside().style.top]).toEqual(before); // 別の指では動かない（既定の位置のまま）
        send("pointerMove", 1, 130, 120);
        expect(leftOf()).toBe(30);
        send("pointerCancel", 2, 0, 0); // 別の指の取り消しでは終わらない
        expect(window.localStorage.getItem("factoreye.sensorShelfPosition")).toBeNull();
        send("pointerCancel", 1, 130, 120);
        expect(JSON.parse(window.localStorage.getItem("factoreye.sensorShelfPosition")!)).toEqual({ x: 30, y: 20 });
      });

      it("最初に動かしたとき、棚の高さが急に縮まない（既定の位置の高さ以下）", async () => {
        await openEditor();
        pointer("pointerDown", 100, 100);
        pointer("pointerMove", 100, 100);
        pointer("pointerUp", 100, 100);
        expect(Number.parseInt(aside().style.height, 10)).toBeLessThanOrEqual(window.innerHeight - 164);
        expect(Number.parseInt(aside().style.height, 10)).toBeGreaterThanOrEqual(window.innerHeight - 164 - 8);
      });

      it("localStorage が使えなくても、動かせる（保存されないだけ）", async () => {
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
          throw new Error("denied");
        });
        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
          throw new Error("denied");
        });
        const user = await openEditor();
        handle().focus();
        await user.keyboard("{ArrowRight}");
        expect(leftOf()).toBeGreaterThan(0);
      });

      it("札を運んでいる間は、一覧の窓を隠す", async () => {
        const user = await openEditor();
        handle().focus();
        await user.keyboard("{ArrowRight}");
        const chip = await within(screen.getByRole("region", { name: "下の棚" })).findByRole("button", { name: /^乾燥炉 温度/ });

        fireEvent.pointerDown(chip, { pointerId: 1, button: 0, clientX: 0, clientY: 0 });
        fireEvent.pointerMove(window, { pointerId: 1, clientX: 50, clientY: -50 });
        expect(aside().className).toContain("opacity-0");

        fireEvent.pointerUp(window, { pointerId: 1, clientX: 50, clientY: -50 });
        expect(aside().className).not.toContain("opacity-0");
      });

      it("狭い画面（640px 未満）では、保存した位置があっても動かさず、従来の下寄せのまま", async () => {
        Object.defineProperty(window, "innerWidth", { value: 600, configurable: true });
        window.localStorage.setItem("factoreye.sensorShelfPosition", JSON.stringify({ x: 100, y: 100 }));
        const user = userEvent.setup();
        vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
        renderWithQueryClient(<DashboardView dashboardId="d1" />);
        await startEditing(user);
        // 狭い画面では、棚は閉じて始まる。開く
        await openShelf(user);

        expect(aside().style.left).toBe("8px");
        expect(aside().style.bottom).not.toBe("");
        // つかんでも動かない
        pointer("pointerDown", 100, 100);
        pointer("pointerMove", 200, 200);
        expect(aside().style.left).toBe("8px");
      });
    });

    describe("センサー棚の大きさを変えられる", () => {
      const SHELF_SIZE_KEY = "factoreye.sensorShelfSize";
      const aside = () => screen.getByRole("complementary", { name: "センサー棚" });
      const px = (value: string) => Number.parseInt(value, 10);

      beforeEach(() => {
        window.localStorage.clear();
        useEditorStore.getState().reset();
      });
      afterEach(() => window.localStorage.clear());

      async function openEditor() {
        const user = userEvent.setup();
        vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
        renderWithQueryClient(<DashboardView dashboardId="d1" />);
        await startEditing(user);
        await openShelf(user);
        return user;
      }

      /** 座標つきのポインター操作を、つかみ部分に送る */
      function drag(testId: string, from: [number, number], to: [number, number]) {
        const target = screen.getByTestId(testId);
        const send = (type: "pointerDown" | "pointerMove" | "pointerUp", [x, y]: [number, number]) => {
          const event = createEvent[type](target);
          Object.defineProperty(event, "pointerId", { value: 1 });
          Object.defineProperty(event, "clientX", { value: x });
          Object.defineProperty(event, "clientY", { value: y });
          fireEvent(target, event);
        };
        send("pointerDown", from);
        send("pointerMove", to);
        return () => send("pointerUp", to);
      }

      it("右下をつかんで幅・高さを変えられる。途中は保存せず、離したときに位置と一緒に保存する", async () => {
        await openEditor();
        const release = drag("shelf-resize-corner", [100, 100], [260, 180]);
        // jsdom は実測値が 0 なので、最小（272 × 160）から始まる
        expect([px(aside().style.width), px(aside().style.height)]).toEqual([272 + 160, 160 + 80]);
        expect(window.localStorage.getItem(SHELF_SIZE_KEY)).toBeNull();

        release();
        expect(JSON.parse(window.localStorage.getItem(SHELF_SIZE_KEY)!)).toEqual({ width: 432, height: 240 });
        expect(window.localStorage.getItem("factoreye.sensorShelfPosition")).not.toBeNull();
      });

      it("右辺は幅だけ、下辺は高さだけを変える", async () => {
        await openEditor();
        drag("shelf-resize-right", [0, 0], [100, 300])();
        expect([px(aside().style.width), px(aside().style.height)]).toEqual([372, 160]);
        drag("shelf-resize-bottom", [0, 0], [500, 120])();
        expect([px(aside().style.width), px(aside().style.height)]).toEqual([372, 280]);
      });

      it("最小より小さくならず、最大は画面内に収まる範囲", async () => {
        await openEditor();
        drag("shelf-resize-corner", [500, 500], [0, 0])();
        expect([px(aside().style.width), px(aside().style.height)]).toEqual([272, 160]);

        drag("shelf-resize-corner", [0, 0], [99999, 99999])();
        const left = px(aside().style.left);
        const top = px(aside().style.top);
        expect(px(aside().style.width)).toBe(window.innerWidth - left - 8);
        expect(px(aside().style.height)).toBe(window.innerHeight - top - 8);
      });

      it("つかみ部分にフォーカスして矢印キーで変えられる（Shift で大きく）。右辺は左右、下辺は上下だけ", async () => {
        const user = await openEditor();
        screen.getByTestId("shelf-resize-corner").focus();
        await user.keyboard("{ArrowRight}");
        expect([px(aside().style.width), px(aside().style.height)]).toEqual([272 + 16, 160]);
        await user.keyboard("{Shift>}{ArrowDown}{/Shift}");
        expect(px(aside().style.height)).toBe(160 + 64);
        expect(JSON.parse(window.localStorage.getItem(SHELF_SIZE_KEY)!)).toEqual({ width: 288, height: 224 });

        screen.getByTestId("shelf-resize-right").focus();
        await user.keyboard("{ArrowDown}{ArrowRight}");
        expect([px(aside().style.width), px(aside().style.height)]).toEqual([288 + 16, 224]);
        screen.getByTestId("shelf-resize-bottom").focus();
        await user.keyboard("{ArrowRight}{ArrowUp}");
        expect([px(aside().style.width), px(aside().style.height)]).toEqual([304, 224 - 16]);
      });

      it("「もとの位置・大きさ」で、位置と一緒に大きさも既定に戻り、保存も消える", async () => {
        const user = await openEditor();
        drag("shelf-resize-corner", [0, 0], [100, 100])();
        expect(aside().style.width).not.toBe("");
        await user.click(screen.getByRole("button", { name: /センサー棚の位置と大きさをもとに戻す/ }));

        expect(aside().style.left).toBe("8px");
        expect(aside().style.width).toBe("");
        expect(window.localStorage.getItem(SHELF_SIZE_KEY)).toBeNull();
        expect(window.localStorage.getItem("factoreye.sensorShelfPosition")).toBeNull();
      });

      it("次に編集を始めたとき、保存した位置と大きさに出る。壊れた大きさは無視する", async () => {
        window.localStorage.setItem("factoreye.sensorShelfPosition", JSON.stringify({ x: 300, y: 100 }));
        window.localStorage.setItem(SHELF_SIZE_KEY, JSON.stringify({ width: 500, height: 400 }));
        await openEditor();
        expect([px(aside().style.width), px(aside().style.height)]).toEqual([500, 400]);

        cleanup();
        useEditorStore.getState().reset();
        window.localStorage.setItem(SHELF_SIZE_KEY, "{oops");
        await openEditor();
        expect(px(aside().style.width)).toBe(272); // 大きさは既定（位置は保存どおり）
        expect(px(aside().style.left)).toBe(300);
      });

      it("位置を復元できない窓（位置の保存が無い・画面の外）は、保存した大きさも使わない", async () => {
        window.localStorage.setItem(SHELF_SIZE_KEY, JSON.stringify({ width: 500, height: 400 }));
        await openEditor(); // 位置の保存が無い
        expect(aside().style.left).toBe("8px");
        expect(aside().style.width).toBe("");
        expect(useEditorStore.getState().shelfSize).toBeNull();

        cleanup();
        useEditorStore.getState().reset();
        window.localStorage.setItem("factoreye.sensorShelfPosition", JSON.stringify({ x: 5000, y: 100 })); // 画面の外
        await openEditor();
        expect(aside().style.width).toBe("");
        expect(useEditorStore.getState().shelfSize).toBeNull();
      });

      it("画面が小さくなって収まらないときは、収まる大きさに丸めて表示する（保存した値は残す）", async () => {
        window.localStorage.setItem("factoreye.sensorShelfPosition", JSON.stringify({ x: 100, y: 100 }));
        window.localStorage.setItem(SHELF_SIZE_KEY, JSON.stringify({ width: 1400, height: 400 }));
        await openEditor();
        expect(px(aside().style.width)).toBe(1400);

        Object.defineProperty(window, "innerWidth", { value: 1000, configurable: true });
        act(() => {
          window.dispatchEvent(new Event("resize"));
        });
        await waitFor(() => expect(px(aside().style.width)).toBe(1000 - 100 - 8));
        expect(JSON.parse(window.localStorage.getItem(SHELF_SIZE_KEY)!)).toEqual({ width: 1400, height: 400 });
      });

      it("640px 未満は下寄せの固定で、大きさのつかみ部分を出さない", async () => {
        Object.defineProperty(window, "innerWidth", { value: 600, configurable: true });
        const user = userEvent.setup();
        vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
        renderWithQueryClient(<DashboardView dashboardId="d1" />);
        await startEditing(user);
        await openShelf(user);

        expect(screen.queryByTestId("shelf-resize-corner")).not.toBeInTheDocument();
      });

    });


    it("確認ダイアログの表示中は、Ctrl+Z を画面の裏の元に戻すに効かせない", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);
      act(() => useEditorStore.getState().pushHistory([]));
      await user.click(screen.getByRole("button", { name: "このダッシュボードを削除" }));
      expect(screen.getByRole("dialog")).toBeInTheDocument();

      await user.keyboard("{Control>}z{/Control}");

      expect(useEditorStore.getState().history).toHaveLength(1);
    });

    it("日本語入力の変換を確定する Enter では、名前を保存しない（確定後の Enter で保存する）", async () => {
      const user = userEvent.setup();
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
      vi.mocked(api.updateDashboard).mockResolvedValue({ ...emptyDashboard, name: "あ" });

      renderWithQueryClient(<DashboardView dashboardId="d1" />);
      await startEditing(user);
      const input = screen.getByRole("textbox", { name: "名前" });
      fireEvent.change(input, { target: { value: "あ" } });

      fireEvent.keyDown(input, { key: "Enter", isComposing: true });
      fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
      expect(api.updateDashboard).not.toHaveBeenCalled();

      fireEvent.keyDown(input, { key: "Enter" });
      await waitFor(() => expect(api.updateDashboard).toHaveBeenCalledWith("d1", expect.objectContaining({ name: "あ" })));
    });

    it("新しく作った直後（直すモードで開く）は、見出しの名前の入力欄にフォーカスする", async () => {
      vi.mocked(api.fetchDashboard).mockResolvedValue(emptyDashboard);
      useUiStore.setState({ selectedDashboardId: "d1", openInEditMode: true });

      renderWithQueryClient(<DashboardView dashboardId="d1" />);

      const input = await screen.findByRole("textbox", { name: "名前" });
      await waitFor(() => expect(input).toHaveFocus());
      useUiStore.setState({ openInEditMode: false });
    });

    describe("札を引き上げて置く", () => {
      // jsdom には寸法が無いので、格子の幅を作る
      beforeEach(() => {
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1224);
        vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({ bucketSeconds: 60, buckets: [] });
      });

      async function edit(widgets: Widget[]) {
        const user = userEvent.setup();
        vi.mocked(api.fetchDashboard).mockResolvedValue({ ...emptyDashboard, widgets });
        renderWithQueryClient(<DashboardView dashboardId="d1" />);
        await startEditing(user);
        const surface = screen.getByTestId("drop-surface");
        setBox(surface, { width: 1224, height: 600 });
        return surface;
      }

      /** 札をつかんで over の上の (x, y) まで運ぶ（まだ離さない） */
      function carry(chip: Element, over: Element, x: number, y: number) {
        pointAt(over);
        fireEvent.pointerDown(chip, { pointerId: 1, button: 0, clientX: 0, clientY: 900 });
        fireEvent.pointerMove(window, { pointerId: 1, clientX: x, clientY: y });
      }
      const release = (x: number, y: number) => fireEvent.pointerUp(window, { pointerId: 1, clientX: x, clientY: y });

      it("空きにセンサーを置くと、置いた位置に部品を作る", async () => {
        vi.mocked(api.addWidget).mockResolvedValue(makeWidget({ id: "w9" }));
        const surface = await edit([makeWidget({ gridWidth: 4, gridHeight: 4 })]);

        // 右の列（x=800px あたり）・上から 3 行目（y≒120px）
        carry(await sensorChip("乾燥炉 温度"), surface, 800, 120);
        expect(screen.getByText("ここに置く")).toBeInTheDocument();
        release(800, 120);

        await waitFor(() => expect(api.addWidget).toHaveBeenCalled());
        const sent = vi.mocked(api.addWidget).mock.calls[0][1];
        expect(sent).toMatchObject({ type: "SensorGraph", sensorId: "s1", gridWidth: 6, gridHeight: 7 });
        // 左のアラーム一覧（1〜4 列）と重ならない
        expect(sent.gridColumn).toBeGreaterThanOrEqual(5);
      });

      it("グラフの上にセンサーを置くと、そのグラフに線を追加する", async () => {
        const graph = makeWidget({ id: "g1", type: "SensorGraph", sensorId: "s1", config: { graphType: "line" } });
        vi.mocked(api.updateWidget).mockResolvedValue(graph);
        await edit([graph]);
        const card = screen.getByRole("group", { name: "グラフ" });

        carry(await sensorChip("ライン1 生産数"), card, 100, 100);
        expect(screen.getByText("このグラフに追加（Shift で入れ替え）")).toBeInTheDocument();
        release(100, 100);

        await waitFor(() =>
          expect(api.updateWidget).toHaveBeenCalledWith(
            "g1",
            expect.objectContaining({ config: expect.objectContaining({ sensorIds: ["s1", "s2"] }) }),
          ),
        );
      });

      it("アラーム一覧の上にはセンサーを置けない（点線を出さず、理由を出す）", async () => {
        await edit([makeWidget()]);
        const card = screen.getByRole("group", { name: "アラーム一覧" });

        carry(await sensorChip("乾燥炉 温度"), card, 10, 10);
        expect(screen.queryByText("ここに置く")).not.toBeInTheDocument();
        release(10, 10);

        expect(api.addWidget).not.toHaveBeenCalled();
        expect(api.updateWidget).not.toHaveBeenCalled();
        expect(await screen.findByText("この部品には、センサーを置けません")).toBeInTheDocument();
      });

      it("「複製」の札を部品に重ねると、同じ部品が増える", async () => {
        vi.mocked(api.addWidget).mockResolvedValue(makeWidget({ id: "w9" }));
        await edit([makeWidget()]);

        drag(screen.getByRole("button", { name: "⧉ 複製" }), { to: [50, 50], over: screen.getByRole("group", { name: "アラーム一覧" }) });

        await waitFor(() => expect(api.addWidget).toHaveBeenCalledWith("d1", expect.objectContaining({ type: "AlarmAlert" })));
      });

      it("付ける札を重ねると付き、付いた札を選んで Delete すると外れる（部品は消えない）", async () => {
        const user = userEvent.setup();
        const graph = makeWidget({ id: "g1", type: "SensorGraph", sensorId: "s1", config: { graphType: "line" } });
        vi.mocked(api.updateWidget).mockResolvedValue(graph);
        await edit([graph]);
        const card = screen.getByRole("group", { name: "グラフ" });
        await user.click(card);
        const toggles = screen.getByRole("group", { name: "付ける札" });
        // 保存したあとの取り直しでは、点の付いた部品を返す
        vi.mocked(api.fetchDashboard).mockResolvedValue({ ...emptyDashboard, widgets: [{ ...graph, config: { ...graph.config, showPoints: true } }] });

        drag(within(toggles).getByRole("button", { name: "点" }), { to: [50, 50], over: card });
        await waitFor(() =>
          expect(api.updateWidget).toHaveBeenCalledWith("g1", expect.objectContaining({ config: expect.objectContaining({ showPoints: true }) })),
        );

        within(card).getByRole("button", { name: "点" }).focus();
        await user.keyboard("{Delete}");
        await waitFor(() => expect(vi.mocked(api.updateWidget).mock.calls.length).toBeGreaterThan(1));
        // 札が消えたあとに続けて Delete を押しても、部品は消えない
        await user.keyboard("{Delete}");
        expect(api.deleteWidget).not.toHaveBeenCalled();
      });
    });
  });
});
