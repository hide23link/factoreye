import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithQueryClient, screen, waitFor } from "../test/test-utils";
import type { DashboardDetail, Widget } from "../types";
import { useEditorStore } from "../store/useEditorStore";
import { useUiStore } from "../store/useUiStore";
import { WidgetCard } from "./WidgetCard";
import { useWidgetFrame } from "./widgets/WidgetFrameContext";

vi.mock("../lib/api", () => ({
  fetchSensors: vi.fn().mockResolvedValue([]),
  fetchSensorReadings: vi.fn(),
  fetchSensorReadingsDownsampled: vi.fn(),
  fetchLatestReadings: vi.fn(),
  fetchAlarms: vi.fn(),
  updateWidget: vi.fn(),
}));
// グラフ本体は、この試験では要らない。枠が渡す全画面の入口（WidgetFrameContext）を、ボタンにして見せる
vi.mock("./widgets/SensorGraphWidget", () => ({
  SensorGraphWidget: () => {
    const { onFullscreen, onPatchConfig } = useWidgetFrame();
    return (
      <div>
        グラフ本体
        {onFullscreen && <button onClick={onFullscreen}>帯の全画面</button>}
        {onPatchConfig && <button onClick={() => void onPatchConfig({ title: "新しい名前" })}>帯の設定の保存</button>}
      </div>
    );
  },
}));
vi.mock("./widgets/GaugeWidget", () => ({ GaugeWidget: () => <div>ゲージ本体</div> }));

import * as api from "../lib/api";

const dashboard: DashboardDetail = { id: "d1", name: "d", description: null, layoutConfig: {}, widgets: [], createdAt: "2024-01-01T00:00:00.000Z", updatedAt: "2024-01-01T00:00:00.000Z" };

function makeWidget(overrides: Partial<Widget> = {}): Widget {
  return {
    id: "w1",
    dashboardId: "d1",
    sensorId: "s1",
    type: "SensorGraph",
    gridColumn: 1,
    gridRow: 1,
    gridWidth: 6,
    gridHeight: 6,
    config: {},
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  useEditorStore.getState().reset();
  useUiStore.setState({ kiosk: false });
});
afterEach(() => vi.restoreAllMocks());

describe("WidgetCard と見出し帯（ふつうのグラフ・複数のグラフ）", () => {
  it("見出し帯を持つグラフでは、枠はタイトルの行を出さない（グラフ名は、中身の帯が出す）", async () => {
    renderWithQueryClient(<WidgetCard widget={makeWidget({ config: { title: "居間の温度" } })} dashboard={dashboard} />);
    await screen.findByText("グラフ本体");
    expect(screen.queryByTitle("居間の温度")).not.toBeInTheDocument();
    expect(screen.queryByText("居間の温度")).not.toBeInTheDocument();
  });

  it("帯を持たないウィジェット（ゲージ）は、今までどおり、枠がタイトルの行を出す", async () => {
    renderWithQueryClient(<WidgetCard widget={makeWidget({ type: "Gauge", config: { title: "圧力" } })} dashboard={dashboard} />);
    await screen.findByText("ゲージ本体");
    expect(screen.getByText("圧力")).toBeInTheDocument();
  });

  it("編集中は、タイトルを書き換えるボタンを、帯の上に重ねて出す（帯の大きさ・中身の位置を変えない）", async () => {
    useEditorStore.setState({ editing: true });
    renderWithQueryClient(<WidgetCard widget={makeWidget({ config: { title: "居間の温度" } })} dashboard={dashboard} />);
    const button = await screen.findByTitle("クリックしてタイトルを変える");
    expect(button.className).toContain("absolute");
    expect(button).toHaveTextContent("居間の温度");
  });

  it("帯の ⤢ は、枠の全画面を開く。全画面の中の同じグラフには、⤢ を出さない", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<WidgetCard widget={makeWidget()} dashboard={dashboard} />);
    await user.click(await screen.findByRole("button", { name: "帯の全画面" }));
    // 開いたあとは、枠の本体の代わりに「全画面で表示中」と出て、全画面の中のグラフ（入口なし）だけが残る
    await waitFor(() => expect(screen.getByText("全画面で表示中")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "帯の全画面" })).not.toBeInTheDocument();
  });

  it("設定を保存する入口（⚙ の設定ダイアログが使う）を、中のグラフに渡す。壁掛けの画面表示のあいだは渡さない", async () => {
    const { unmount } = renderWithQueryClient(<WidgetCard widget={makeWidget()} dashboard={dashboard} />);
    expect(await screen.findByRole("button", { name: "帯の設定の保存" })).toBeInTheDocument();
    unmount();

    useUiStore.setState({ kiosk: true });
    renderWithQueryClient(<WidgetCard widget={makeWidget()} dashboard={dashboard} />);
    await screen.findByText("グラフ本体");
    expect(screen.queryByRole("button", { name: "帯の設定の保存" })).not.toBeInTheDocument();
  });

  it("入口を通した保存は、このウィジェットの設定に、変えた項目だけを重ねて、サーバーへ送る", async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateWidget).mockImplementation(async (id, body) => ({ ...makeWidget({ id }), ...body }) as Widget);
    const saved = makeWidget({ config: { lineWidth: 3 } });
    // 保存は、ダッシュボードにあるウィジェットの最新の設定に重ねる（ダッシュボードに無いウィジェットは保存しない）
    renderWithQueryClient(<WidgetCard widget={saved} dashboard={{ ...dashboard, widgets: [saved] }} />);
    await user.click(await screen.findByRole("button", { name: "帯の設定の保存" }));
    await waitFor(() => expect(api.updateWidget).toHaveBeenCalled());
    expect(vi.mocked(api.updateWidget).mock.calls[0][0]).toBe("w1");
    expect(vi.mocked(api.updateWidget).mock.calls[0][1]).toMatchObject({ config: { lineWidth: 3, title: "新しい名前" } });
  });
});
