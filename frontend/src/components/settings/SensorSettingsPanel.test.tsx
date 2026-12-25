import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { act, renderWithQueryClient, screen, waitFor, within } from "../../test/test-utils";
import { ApiError } from "../../lib/errors";
import type { Sensor } from "../../types";
import { useCursorTimeStore } from "../../store/useCursorTimeStore";
import { useUiStore } from "../../store/useUiStore";
import { resetGrab } from "../../test/grab";
import { SensorSettingsPanel } from "./SensorSettingsPanel";

vi.mock("../../lib/api", () => ({
  fetchSensors: vi.fn(),
  createSensor: vi.fn(),
  updateSensor: vi.fn(),
  deleteSensor: vi.fn(),
  fetchSensorReadings: vi.fn(),
  fetchLatestReadings: vi.fn(),
  fetchSensorReadingsDownsampled: vi.fn(),
  API_BASE_URL: "http://localhost:8000",
}));

import * as api from "../../lib/api";

const sensor: Sensor = {
  id: "s1",
  name: "圧力計A-1",
  ingestKey: "sensor-abc",
  unit: "MPa",
  thresholdMinWarning: null,
  thresholdMinCritical: null,
  thresholdMaxWarning: null,
  thresholdMaxCritical: 10,
  thresholdDeadBand: 0,
  enabled: true,
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
};

// 一覧の各行が 1 時間分の区間データを取る。既定は「データなし」
beforeEach(() => {
  vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({ bucketSeconds: 120, buckets: [] });
});

afterEach(() => {
  vi.restoreAllMocks();
  useCursorTimeStore.getState().reset();
  resetGrab();
  localStorage.clear();
});

const NO_READINGS = { readings: [], total: 0 };

const card = (name: string) => screen.getByRole("article", { name });
type User = ReturnType<typeof userEvent.setup>;

/** 「詳しく」を押して、詳しい表示を開く */
async function openDetail(user: User, name: string) {
  await user.click(await screen.findByRole("button", { name: `${name} を詳しく見る` }));
  return screen.getByRole("region", { name: `${name} の詳細` });
}

/** 棚の札を押して選び、置く所を押す */
async function place(user: User, chip: string | RegExp, target: HTMLElement) {
  await user.click(screen.getByRole("button", { name: chip }));
  await user.click(target);
}

/** 付いている札を押して、数字を入力する */
async function retype(user: User, name: string, chip: RegExp, value: string) {
  await user.click(within(card(name)).getByRole("button", { name: chip }));
  const input = screen.getByRole("textbox", { name: /故障|不感帯/ });
  await user.clear(input);
  await user.keyboard(`${value}{Enter}`);
}

/** 名前の札を押して、名前を入力し直す */
async function rename(user: User, name: string, next: string) {
  await user.click(await screen.findByRole("button", { name }));
  const input = screen.getByRole("textbox", { name: "センサーの名前" });
  await user.clear(input);
  if (next) await user.keyboard(next);
  await user.keyboard("{Enter}");
}

describe("SensorSettingsPanel", () => {
  it("センサーの札に、しきい値を付けて表示する。受信キーは詳しい表示にだけ出す", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    renderWithQueryClient(<SensorSettingsPanel />);

    expect(await screen.findByRole("button", { name: "重故障の上限 10" })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "重故障の上限" })).toHaveAttribute("aria-valuenow", "10");
    expect(screen.queryByText("sensor-abc")).not.toBeInTheDocument();
  });

  const fresh = (id: string, value: number) => ({ sensorId: id, value, recordedAt: new Date(Date.now() - 10_000).toISOString() });

  it("直近 1 時間の区間データから、最低 — 最高を出す。まだ受信が無いセンサーの今の値は「---」（データも取りに行かない）", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor, { ...sensor, id: "s9", name: "未使用センサー", ingestKey: "k9" }]);
    vi.mocked(api.fetchLatestReadings).mockResolvedValue({ readings: [fresh("s1", 5)], total: 1 });
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({
      bucketSeconds: 120,
      buckets: [
        { start: "2026-11-18T00:00:00Z", avg: 5, min: 4, max: 6, count: 3 },
        { start: "2026-11-18T00:02:00Z", avg: 7, min: 6, max: 9, count: 3 },
      ],
    });
    renderWithQueryClient(<SensorSettingsPanel />);

    expect(await screen.findByText("4 — 9")).toBeInTheDocument();
    const row = card("未使用センサー");
    expect(within(row).getByText("---")).toBeInTheDocument();
    expect(within(row).getByText(/○ 未受信/)).toBeInTheDocument();
    // 取りに行ったのは、受信のある s1 だけ
    const asked = vi.mocked(api.fetchSensorReadingsDownsampled).mock.calls.map((call) => call[0]);
    expect(new Set(asked)).toEqual(new Set(["s1"]));
  });

  it("休止センサーは、データを取りに行かず、今の値は灰色（橙にしない）", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor, { ...sensor, id: "s8", name: "休止センサー", ingestKey: "k8", enabled: false }]);
    vi.mocked(api.fetchLatestReadings).mockResolvedValue({ readings: [fresh("s1", 5), fresh("s8", 6)], total: 2 });
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({ bucketSeconds: 120, buckets: [] });
    renderWithQueryClient(<SensorSettingsPanel />);

    const row = await screen.findByRole("article", { name: "休止センサー" });
    await waitFor(() => expect(api.fetchSensorReadingsDownsampled).toHaveBeenCalled());
    const asked = vi.mocked(api.fetchSensorReadingsDownsampled).mock.calls.map((call) => call[0]);
    expect(asked).toContain("s1");
    expect(asked).not.toContain("s8");
    expect(within(row).getByText("6")).toHaveStyle({ color: "var(--fe-mut)" });
    expect(within(row).getByText(/— 無効/)).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "休み中（無効）" })).toBeInTheDocument();
  });

  it("直近 1 時間の折れ線は、区間の時刻に置き、受信が途切れた所は線を切って空ける", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.fetchLatestReadings).mockResolvedValue({ readings: [fresh("s1", 5)], total: 1 });
    const t = (minutes: number) => new Date(Math.floor(Date.now() / 60_000) * 60_000 - minutes * 60_000).toISOString();
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({
      bucketSeconds: 120,
      buckets: [
        { start: t(50), avg: 1, min: 1, max: 1, count: 1 },
        { start: t(48), avg: 2, min: 2, max: 2, count: 1 },
        { start: t(10), avg: 3, min: 3, max: 3, count: 1 },
        { start: t(8), avg: 1, min: 1, max: 1, count: 1 },
      ],
    });
    renderWithQueryClient(<SensorSettingsPanel />);

    const row = await screen.findByRole("article", { name: "圧力計A-1" });
    await waitFor(() => expect(row.querySelectorAll("polyline")).toHaveLength(2));
  });

  it("行は一度に 50 件まで。「もっと見る」で 50 件ずつ増やす。検索を変えると 50 件に戻る", async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 120 }, (_, i) => ({ ...sensor, id: `m${i}`, name: `センサー${String(i).padStart(3, "0")}`, ingestKey: `key-${i}`, thresholdMaxCritical: null }));
    vi.mocked(api.fetchSensors).mockResolvedValue(many);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByRole("article", { name: "センサー000" });
    expect(screen.getAllByRole("article")).toHaveLength(50);
    await user.click(screen.getByRole("button", { name: "もっと見る（残り 70 件）" }));
    expect(screen.getAllByRole("article")).toHaveLength(100);
    await user.click(screen.getByRole("button", { name: "もっと見る（残り 20 件）" }));
    expect(screen.getAllByRole("article")).toHaveLength(120);
    expect(screen.queryByRole("button", { name: /もっと見る/ })).not.toBeInTheDocument();

    await user.type(screen.getByRole("searchbox", { name: "センサーを絞り込む" }), "センサー");
    expect(screen.getAllByRole("article")).toHaveLength(50);
  }, 30_000);

  it("詳細のグラフで動かしたカーソルは、詳細を閉じたとき・別のセンサーに切り替えたときに「今」へ戻る（ダッシュボードに古い時刻を持ち越さない）", async () => {
    const other: Sensor = { ...sensor, id: "s2", name: "温度計B", ingestKey: "sensor-b" };
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor, other]);
    vi.mocked(api.fetchLatestReadings).mockResolvedValue(NO_READINGS);
    const user = userEvent.setup();
    renderWithQueryClient(<SensorSettingsPanel />);

    await openDetail(user, "圧力計A-1");
    act(() => useCursorTimeStore.getState().setTime(123456));

    // 別のセンサーを選ぶと、詳細が作り直されて、今に戻る
    await openDetail(user, "温度計B");
    expect(useCursorTimeStore.getState().time).toBeNull();

    // 閉じたときも、今に戻る
    act(() => useCursorTimeStore.getState().setTime(654321));
    await user.click(screen.getByRole("button", { name: "温度計B を詳しく見る" }));
    expect(useCursorTimeStore.getState().time).toBeNull();
  });

  it("「＋センサーを追加」を押すと、追加のフォームが開く（センサーがあるときは、最初は閉じている）", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText("圧力計A-1");
    expect(screen.queryByLabelText("Ingest Key")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "＋センサーを追加" }));
    expect(screen.getByLabelText("Ingest Key")).toBeInTheDocument();
  });

  it("「つなぎ方」を押すと、セットアップガイドの画面へ移る", async () => {
    const user = userEvent.setup();
    useUiStore.setState({ view: "settings" });
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText("圧力計A-1");
    await user.click(screen.getByRole("button", { name: "つなぎ方" }));
    expect(useUiStore.getState().view).toBe("wizard");
  });

  it("センサーが0件の場合は案内文を表示する", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    renderWithQueryClient(<SensorSettingsPanel />);

    expect(await screen.findByText(/まだセンサーが登録されていません/)).toBeInTheDocument();
  });

  it("フォームに入力して追加するとcreateSensorが呼ばれる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.createSensor).mockResolvedValue(sensor);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText(/まだセンサーが登録されていません/);
    await user.type(screen.getByLabelText("名前"), "圧力計A-1");
    await user.click(screen.getByRole("button", { name: "追加" }));

    await waitFor(() =>
      expect(api.createSensor).toHaveBeenCalledWith(
        expect.objectContaining({ name: "圧力計A-1", unit: "°C" }),
      ),
    );
  });

  it("棚の「新しい生産数」の札を置くと、単位が「個」の追加の入力になる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.fetchSensorReadings).mockResolvedValue(NO_READINGS);
    vi.mocked(api.createSensor).mockResolvedValue({ ...sensor, name: "ライン1", unit: "個" });
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText(/まだセンサーが登録されていません/);
    await place(user, /^新しい生産数/, screen.getByRole("group", { name: "センサーの一覧" }));

    await user.type(screen.getByLabelText("名前"), "ライン1");
    await user.click(screen.getByRole("button", { name: "追加" }));
    await waitFor(() => expect(api.createSensor).toHaveBeenCalledWith(expect.objectContaining({ name: "ライン1", unit: "個" })));
  });

  it("登録に成功すると「つなぎ方」の案内が出て、データが届くまで待つ表示になる。閉じられる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.fetchSensorReadings).mockResolvedValue(NO_READINGS);
    vi.mocked(api.createSensor).mockResolvedValue(sensor);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText(/まだセンサーが登録されていません/);
    await user.type(screen.getByLabelText("名前"), "圧力計A-1");
    await user.click(screen.getByRole("button", { name: "追加" }));

    const guide = await screen.findByRole("region", { name: "センサーのつなぎ方" });
    expect(within(guide).getByText(/圧力計A-1」を登録しました/)).toBeInTheDocument();
    expect(within(guide).getByText("sensor-abc")).toBeInTheDocument();
    expect(await within(guide).findByText(/データが届くのを待っています/)).toBeInTheDocument();
    // 送信コードの例に、登録したセンサーの Ingest Key が入っている
    expect(guide.querySelector("pre")?.textContent).toContain('"ingestKey": "sensor-abc"');

    await user.click(within(guide).getByRole("button", { name: "閉じる" }));
    expect(screen.queryByRole("region", { name: "センサーのつなぎ方" })).not.toBeInTheDocument();
  });

  it("最初のデータが届くと、案内が「届きました」に変わる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.fetchSensorReadings).mockResolvedValue({
      readings: [{ sensorId: "s1", value: 25.3, recordedAt: "2024-01-01T00:00:00.000Z" }],
      total: 1,
    });
    vi.mocked(api.createSensor).mockResolvedValue(sensor);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText(/まだセンサーが登録されていません/);
    await user.type(screen.getByLabelText("名前"), "圧力計A-1");
    await user.click(screen.getByRole("button", { name: "追加" }));

    expect(await screen.findByText(/最初のデータが届きました（25.3 MPa）/)).toBeInTheDocument();
  });

  async function registerSensor(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.type(screen.getByLabelText("名前"), name);
    await user.click(screen.getByRole("button", { name: "追加" }));
  }

  it("登録に失敗したときは、つなぎ方の案内を出さない", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.createSensor).mockRejectedValue(new Error("boom"));
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText(/まだセンサーが登録されていません/);
    await registerSensor(user, "圧力計A-1");
    await waitFor(() => expect(api.createSensor).toHaveBeenCalled());
    expect(screen.queryByRole("region", { name: "センサーのつなぎ方" })).not.toBeInTheDocument();
  });

  it("続けて登録すると、案内は新しいセンサーのものに切り替わる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.fetchSensorReadings).mockResolvedValue(NO_READINGS);
    vi.mocked(api.createSensor)
      .mockResolvedValueOnce(sensor)
      .mockResolvedValueOnce({ ...sensor, id: "s2", name: "流量計B", ingestKey: "sensor-xyz" });
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText(/まだセンサーが登録されていません/);
    await registerSensor(user, "圧力計A-1");
    expect(await screen.findByText(/圧力計A-1」を登録しました/)).toBeInTheDocument();
    await registerSensor(user, "流量計B");

    const guide = await screen.findByRole("region", { name: "センサーのつなぎ方" });
    expect(within(guide).getByText(/流量計B」を登録しました/)).toBeInTheDocument();
    expect(within(guide).getByText("sensor-xyz")).toBeInTheDocument();
  });

  it("案内のコードの例は、タブで切り替えられる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.fetchSensorReadings).mockResolvedValue(NO_READINGS);
    vi.mocked(api.createSensor).mockResolvedValue(sensor);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText(/まだセンサーが登録されていません/);
    await registerSensor(user, "圧力計A-1");
    const guide = await screen.findByRole("region", { name: "センサーのつなぎ方" });
    expect(guide.querySelector("pre")?.textContent).toContain("curl");
    await user.click(within(guide).getByRole("button", { name: "Python (Raspberry Pi)" }));
    expect(guide.querySelector("pre")?.textContent).toContain("FactorEyeClient");
    expect(guide.querySelector("pre")?.textContent).toContain('"sensor-abc"');
  });

  it("コピーに失敗したら、そう伝える。成功したら「コピーしました」", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.fetchSensorReadings).mockResolvedValue(NO_READINGS);
    vi.mocked(api.createSensor).mockResolvedValue(sensor);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText(/まだセンサーが登録されていません/);
    await registerSensor(user, "圧力計A-1");
    const guide = await screen.findByRole("region", { name: "センサーのつなぎ方" });

    const writeText = vi.fn().mockRejectedValueOnce(new Error("denied")).mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await user.click(within(guide).getByRole("button", { name: "📋 コピー" }));
    expect(await within(guide).findByRole("alert")).toHaveTextContent("コピーできませんでした");

    await user.click(within(guide).getByRole("button", { name: "📋 コピー" }));
    expect(await within(guide).findByRole("button", { name: "✔ コピーしました" })).toBeInTheDocument();
    expect(writeText).toHaveBeenLastCalledWith("sensor-abc");
  });

  it("案内を出しているセンサーを削除したら、案内も閉じる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.fetchSensorReadings).mockResolvedValue(NO_READINGS);
    vi.mocked(api.createSensor).mockResolvedValue(sensor);
    vi.mocked(api.deleteSensor).mockResolvedValue(undefined);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText("圧力計A-1");
    await user.click(screen.getByRole("button", { name: "＋センサーを追加" }));
    await registerSensor(user, "圧力計A-1");
    await screen.findByRole("region", { name: "センサーのつなぎ方" });

    const detail = await openDetail(user, "圧力計A-1");
    await user.click(within(detail).getByRole("button", { name: "このセンサーを削除" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "削除" }));

    await waitFor(() => expect(api.deleteSensor).toHaveBeenCalledWith("s1"));
    await waitFor(() => expect(screen.queryByRole("region", { name: "センサーのつなぎ方" })).not.toBeInTheDocument());
  });

  it("受信キーを直せる。使われているキーは理由を出し、書き直しの途中のまま残す", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    renderWithQueryClient(<SensorSettingsPanel />);
    const me = userEvent.setup();
    await me.click(await screen.findByRole("button", { name: /を詳しく見る/ }));
    await me.click(screen.getByRole("button", { name: "受信キーを直す" }));
    expect(screen.getByText(/書き直すまで、このセンサーは受信できません/)).toBeInTheDocument();
    const box = screen.getByRole("textbox", { name: "新しい受信キー" });
    await me.clear(box);
    await me.click(screen.getByRole("button", { name: "受信キーを保存" }));
    expect(await screen.findByText("受信キーを入力してください。")).toBeInTheDocument();
    expect(api.updateSensor).not.toHaveBeenCalled();

    await me.type(box, "boiler-1");
    vi.mocked(api.updateSensor).mockRejectedValueOnce(Object.assign(new Error("used"), { status: 409 }));
    await me.click(screen.getByRole("button", { name: "受信キーを保存" }));
    expect(await screen.findByText(/すでにほかのセンサーが使っています/)).toBeInTheDocument();
    expect(box).toHaveValue("boiler-1");

    vi.mocked(api.updateSensor).mockResolvedValueOnce({ ...sensor, ingestKey: "boiler-1" });
    await me.click(screen.getByRole("button", { name: "受信キーを保存" }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "新しい受信キー" })).toBeNull());
    expect(api.updateSensor).toHaveBeenLastCalledWith("s1", { ingestKey: "boiler-1" });
  });

  it("単位が未設定でも、しきい値の大小が合っていなくても、受信キーは直せる", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([{ ...sensor, unit: "", thresholdMaxWarning: 90, thresholdMaxCritical: 10 }]);
    vi.mocked(api.updateSensor).mockResolvedValueOnce(sensor);
    renderWithQueryClient(<SensorSettingsPanel />);
    const me = userEvent.setup();
    await me.click(await screen.findByRole("button", { name: /を詳しく見る/ }));
    await me.click(screen.getByRole("button", { name: "受信キーを直す" }));
    await me.type(screen.getByRole("textbox", { name: "新しい受信キー" }), "-2");
    await me.click(screen.getByRole("button", { name: "受信キーを保存" }));
    await waitFor(() => expect(api.updateSensor).toHaveBeenCalledWith("s1", { ingestKey: "sensor-abc-2" }));
  });

  it("受信キーで絞り込んだまま重複で失敗しても、理由と書きかけが残る", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    let fail: (error: Error) => void = () => {};
    vi.mocked(api.updateSensor).mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    renderWithQueryClient(<SensorSettingsPanel />);
    const me = userEvent.setup();
    await me.click(await screen.findByRole("button", { name: /を詳しく見る/ }));
    await me.type(screen.getByRole("searchbox"), "sensor-abc");
    await me.click(screen.getByRole("button", { name: "受信キーを直す" }));
    const box = screen.getByRole("textbox", { name: "新しい受信キー" });
    await me.clear(box);
    await me.type(box, "used");
    await me.click(screen.getByRole("button", { name: "受信キーを保存" }));
    fail(Object.assign(new Error("used"), { status: 409 }));
    expect(await screen.findByText(/すでにほかのセンサーが使っています/)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "新しい受信キー" })).toHaveValue("used");
  });

  it("詳しい表示に、しきい値の帯の説明と受信キー・つなぎ方を出す（しきい値が無ければ「しきい値なし」）", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor, { ...sensor, id: "s2", name: "流量", ingestKey: "k2", thresholdMaxCritical: null }]);
    renderWithQueryClient(<SensorSettingsPanel />);

    const detail = await openDetail(user, "圧力計A-1");
    expect(within(detail).getByRole("img", { name: /しきい値: .*重故障/ })).toBeInTheDocument();
    expect(within(detail).getByText("sensor-abc")).toBeInTheDocument();
    expect(detail.querySelector("pre")?.textContent).toContain("sensor-abc");
    const other = await openDetail(user, "流量");
    expect(within(other).getByText("しきい値なし")).toBeInTheDocument();
  });

  it("Free Tier 上限（402）に達すると上限の案内を表示する", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.createSensor).mockRejectedValue(
      new Error('POST /api/sensors failed: 402 {"detail":"free tier limit reached (10 sensors)"}'),
    );
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText(/まだセンサーが登録されていません/);
    await user.type(screen.getByLabelText("名前"), "圧力計A-1");
    await user.click(screen.getByRole("button", { name: "追加" }));

    expect(await screen.findByText(/センサー上限（10個）に達しました/)).toBeInTheDocument();
  });

  it("「休ませる」の札を置くと無効にし、「休み中」の札を外すと有効に戻す", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.updateSensor).mockResolvedValue(sensor);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByRole("article", { name: "圧力計A-1" });
    await place(user, "休ませる", card("圧力計A-1"));
    expect(api.updateSensor).toHaveBeenLastCalledWith("s1", { enabled: false });
  });

  it("削除は、名前の札で Delete を押しても、確認の「削除」を押した場合だけ deleteSensor を呼ぶ", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.deleteSensor).mockResolvedValue(undefined);
    renderWithQueryClient(<SensorSettingsPanel />);

    (await screen.findByRole("button", { name: "圧力計A-1" })).focus();
    await user.keyboard("{Delete}");
    expect(api.deleteSensor).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveTextContent("元に戻せません");

    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "キャンセル" }));
    expect(api.deleteSensor).not.toHaveBeenCalled();

    const detail = await openDetail(user, "圧力計A-1");
    await user.click(within(detail).getByRole("button", { name: "このセンサーを削除" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "削除" }));
    expect(api.deleteSensor).toHaveBeenCalledWith("s1");
  });

  it("未入力のまま追加を押すと、理由を表示する（黙って何も起きない状態にしない）", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText(/まだセンサーが登録されていません/);
    await user.click(screen.getByRole("button", { name: "追加" }));

    expect(screen.getByRole("alert")).toHaveTextContent("名前を入力してください");
    expect(api.createSensor).not.toHaveBeenCalled();
  });

  it("名前を空にすると理由を出して保存しない。入れ直すと、名前だけを保存する", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.updateSensor).mockResolvedValue(sensor);
    renderWithQueryClient(<SensorSettingsPanel />);

    await rename(user, "圧力計A-1", "");
    expect(screen.getByRole("alert")).toHaveTextContent("名前を入力してください");
    expect(api.updateSensor).not.toHaveBeenCalled();

    await rename(user, "圧力計A-1", "圧力計B");
    await waitFor(() => expect(api.updateSensor).toHaveBeenCalledWith("s1", { name: "圧力計B" }));
  });

  it("しきい値の札に、大小が逆の数字を入れると保存せず、理由を出す", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([{ ...sensor, thresholdMaxWarning: 8 }]);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByRole("article", { name: "圧力計A-1" });
    await retype(user, "圧力計A-1", /^軽故障の上限/, "20"); // 重故障の上限は 10

    expect(screen.getByRole("alert")).toHaveTextContent("しきい値の大小");
    expect(api.updateSensor).not.toHaveBeenCalled();
  });

  it("保存の失敗（409・500）は日本語で出し、画面の値を元に戻す", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.updateSensor).mockRejectedValue(new ApiError(500, "PUT /api/sensors/s1 failed: 500 Traceback"));
    renderWithQueryClient(<SensorSettingsPanel />);

    await rename(user, "圧力計A-1", "圧力計B");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("センサーの保存に失敗しました");
    expect(alert).not.toHaveTextContent("Traceback");
    expect(await screen.findByRole("article", { name: "圧力計A-1" })).toBeInTheDocument();
  });

  it("作成フォームの単位は、プルダウンで候補をすべて選べる（°C 以外も選べる）", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.createSensor).mockResolvedValue(sensor);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText(/まだセンサーが登録されていません/);
    const select = screen.getByRole("combobox", { name: "単位" });
    expect(within(select).getAllByRole("option").length).toBeGreaterThan(20);
    await user.type(screen.getByLabelText("名前"), "圧力計A-1");
    await user.selectOptions(select, "MPa");
    await user.click(screen.getByRole("button", { name: "追加" }));

    await waitFor(() => expect(api.createSensor).toHaveBeenCalledWith(expect.objectContaining({ unit: "MPa" })));
  });

  it("単位の札を置くと単位を変える。「その他の単位」は、置いた先で文字を入力する", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.updateSensor).mockResolvedValue(sensor);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByRole("article", { name: "圧力計A-1" });
    await place(user, /^kPa/, card("圧力計A-1"));
    await waitFor(() => expect(api.updateSensor).toHaveBeenLastCalledWith("s1", { unit: "kPa" }));

    await place(user, "その他の単位", card("圧力計A-1"));
    const input = screen.getByRole("textbox", { name: "単位" });
    await user.clear(input);
    await user.keyboard(" psi {Enter}");
    await waitFor(() => expect(api.updateSensor).toHaveBeenLastCalledWith("s1", { unit: "psi" }));
  });

  it("名前・単位の前後の空白は、送る前に取り除く", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([]);
    vi.mocked(api.createSensor).mockResolvedValue(sensor);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByText(/まだセンサーが登録されていません/);
    await user.type(screen.getByLabelText("名前"), "  圧力計A-1  ");
    await user.selectOptions(screen.getByRole("combobox", { name: "単位" }), "その他（自由入力）");
    await user.type(screen.getByRole("textbox", { name: "単位（自由入力）" }), " psi ");
    await user.click(screen.getByRole("button", { name: "追加" }));

    await waitFor(() => expect(api.createSensor).toHaveBeenCalledWith(expect.objectContaining({ name: "圧力計A-1", unit: "psi" })));
  });

  it("「上限」「下限」の札を置くと足りないしきい値だけが付き、札を外すと消える", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.updateSensor).mockResolvedValue(sensor);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByRole("article", { name: "圧力計A-1" });
    await place(user, "上限", card("圧力計A-1"));
    // 重故障の上限 10 はそのまま。軽故障は、それを越えない値で付く
    await waitFor(() => expect(api.updateSensor).toHaveBeenLastCalledWith("s1", { thresholdMaxWarning: 10 }));

    within(card("圧力計A-1")).getByRole("button", { name: "重故障の上限 10" }).focus();
    // 保存したあとの取り直しでは、外れた状態を返す
    vi.mocked(api.fetchSensors).mockResolvedValue([{ ...sensor, thresholdMaxCritical: null }]);
    await user.keyboard("{Delete}");
    await waitFor(() => expect(api.updateSensor).toHaveBeenLastCalledWith("s1", { thresholdMaxCritical: null }));

    // 外した札は、その場で戻せる
    await user.click(within(card("圧力計A-1")).getByRole("button", { name: "元に戻す" }));
    await waitFor(() => expect(api.updateSensor).toHaveBeenLastCalledWith("s1", { thresholdMaxCritical: 10 }));
  });

  it("つまみは矢印キーで動き、隣のつまみを越えない", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([{ ...sensor, thresholdMaxWarning: 10 }]);
    vi.mocked(api.updateSensor).mockResolvedValue(sensor);
    renderWithQueryClient(<SensorSettingsPanel />);

    (await screen.findByRole("slider", { name: "軽故障の上限" })).focus();
    await user.keyboard("{ArrowRight}");
    expect(api.updateSensor).not.toHaveBeenCalled();
    await user.keyboard("{ArrowLeft}");
    await waitFor(() => expect(api.updateSensor).toHaveBeenCalledWith("s1", { thresholdMaxWarning: 9.9 }));
  });

  it("「不感帯」の札を置くと付き、札を押して数字を直せる", async () => {
    const user = userEvent.setup();
    vi.mocked(api.fetchSensors).mockResolvedValue([{ ...sensor, thresholdDeadBand: 0.5 }]);
    vi.mocked(api.updateSensor).mockResolvedValue(sensor);
    renderWithQueryClient(<SensorSettingsPanel />);

    await screen.findByRole("article", { name: "圧力計A-1" });
    await retype(user, "圧力計A-1", /^不感帯/, "1.5");
    await waitFor(() => expect(api.updateSensor).toHaveBeenLastCalledWith("s1", { thresholdDeadBand: 1.5 }));
  });

  describe("検索・絞り込み・機器ごとのグループ・詳細", () => {
    const device = { deviceId: "d1", deviceName: "env-youshitsu" };
    const co2: Sensor = { ...sensor, id: "s2", name: "洋室 CO2", ingestKey: "mk-co2", unit: "ppm", thresholdMaxCritical: 1000, ...device };
    const temp: Sensor = { ...sensor, id: "s3", name: "洋室 温度", ingestKey: "mk-temp", unit: "℃", thresholdMaxCritical: null, ...device };
    const alone: Sensor = { ...sensor, id: "s4", name: "単独センサー", ingestKey: "mk-alone", thresholdMaxCritical: null };
    const fresh = (id: string, value: number) => ({ sensorId: id, value, recordedAt: new Date(Date.now() - 10_000).toISOString() });

    function setup() {
      vi.mocked(api.fetchSensors).mockResolvedValue([co2, temp, alone]);
      // 洋室 CO2 は受信中（しきい値の外）、洋室 温度 は 1 時間前で止まっている、単独は未受信
      vi.mocked(api.fetchLatestReadings).mockResolvedValue({
        readings: [fresh("s2", 1050), { sensorId: "s3", value: 21, recordedAt: new Date(Date.now() - 3_600_000).toISOString() }],
        total: 2,
      });
      vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({ bucketSeconds: 60, buckets: [] });
    }

    it("機器ごとの見出しを出し、名前の下に今の値と受信の状態を出す", async () => {
      setup();
      renderWithQueryClient(<SensorSettingsPanel />);

      expect(await screen.findByRole("heading", { name: /env-youshitsu/ })).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: /機器なし/ })).toBeInTheDocument();
      // 状態の列: 洋室 CO2 は受信中でしきい値の外、洋室 温度 は 1 時間前で受信なし、単独は未受信
      const rowOf = card;
      expect(await within(rowOf("洋室 CO2")).findByText(/しきい値の外/)).toBeInTheDocument();
      expect(within(rowOf("洋室 温度")).getByText(/受信なし/)).toBeInTheDocument();
      expect(within(rowOf("単独センサー")).getByText(/未受信/)).toBeInTheDocument();
      // 今の値。受信が止まっているセンサーは「---」（最後の値は出さない）
      expect(within(rowOf("洋室 CO2")).getByText("1050")).toBeInTheDocument();
      expect(within(rowOf("洋室 温度")).getByText("---")).toBeInTheDocument();
    });

    it("絞り込みに「しきい値の外」がある。受信中で今の値がしきい値の外のものだけ出す", async () => {
      const user = userEvent.setup();
      setup();
      renderWithQueryClient(<SensorSettingsPanel />);
      await screen.findByRole("article", { name: "洋室 CO2" });

      await user.click(await screen.findByRole("radio", { name: "しきい値の外 1" }));
      expect(card("洋室 CO2")).toBeInTheDocument();
      expect(screen.queryByRole("article", { name: "洋室 温度" })).not.toBeInTheDocument();
      expect(screen.queryByRole("radio", { name: /しきい値あり/ })).not.toBeInTheDocument();
    });

    it("機器が 4 つ以上あると、最初の 3 機器だけ開き、「ほかの N 機器を開く」で残りを出す", async () => {
      const user = userEvent.setup();
      const many = ["a", "b", "c", "d", "e"].map((x) => ({ ...sensor, id: `m-${x}`, name: `セ-${x}`, ingestKey: `k-${x}`, deviceId: `dev-${x}`, deviceName: `env-${x}` }));
      vi.mocked(api.fetchSensors).mockResolvedValue(many);
      renderWithQueryClient(<SensorSettingsPanel />);

      expect(await screen.findByRole("article", { name: "セ-a" })).toBeInTheDocument();
      expect(card("セ-c")).toBeInTheDocument();
      expect(screen.queryByRole("article", { name: "セ-d" })).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "ほかの 2 機器を開く" }));
      expect(card("セ-e")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /ほかの/ })).not.toBeInTheDocument();
    });

    it("絞り込みのボタンは件数つき。押すと、条件に合うものだけにする", async () => {
      const user = userEvent.setup();
      setup();
      renderWithQueryClient(<SensorSettingsPanel />);
      await screen.findByRole("article", { name: "洋室 CO2" });

      await user.click(await screen.findByRole("radio", { name: "受信中 1" }));

      expect(card("洋室 CO2")).toBeInTheDocument();
      expect(screen.queryByRole("article", { name: "洋室 温度" })).not.toBeInTheDocument();
      expect(screen.queryByRole("article", { name: "単独センサー" })).not.toBeInTheDocument();
      // 止まっている = 受信が古い + まだ無い
      expect(screen.getByRole("radio", { name: "止まっている 2" })).toBeInTheDocument();
    });

    it("検索の文字で絞る。合うものが無ければ案内を出す", async () => {
      const user = userEvent.setup();
      setup();
      renderWithQueryClient(<SensorSettingsPanel />);
      await screen.findByRole("article", { name: "洋室 CO2" });

      await user.type(screen.getByRole("searchbox", { name: "センサーを絞り込む" }), "co2");
      expect(card("洋室 CO2")).toBeInTheDocument();
      expect(screen.queryByRole("article", { name: "洋室 温度" })).not.toBeInTheDocument();

      await user.clear(screen.getByRole("searchbox", { name: "センサーを絞り込む" }));
      await user.type(screen.getByRole("searchbox", { name: "センサーを絞り込む" }), "存在しない");
      expect(screen.getByText("該当するセンサーはありません。")).toBeInTheDocument();
    });

    it("種類の切り替えと、棚の語で絞り込める。語は足せる", async () => {
      const user = userEvent.setup();
      setup();
      renderWithQueryClient(<SensorSettingsPanel />);
      await screen.findByRole("article", { name: "洋室 CO2" });

      await user.click(screen.getByRole("radio", { name: "生産数" }));
      expect(screen.getByText("該当するセンサーはありません。")).toBeInTheDocument();
      await user.click(screen.getByRole("radio", { name: "全種類" }));

      await user.click(screen.getByRole("button", { name: "＋ 語を足す" }));
      await user.type(screen.getByRole("textbox", { name: "よく使う語" }), "温度{Enter}");
      await user.click(screen.getByRole("button", { name: "温度" }));
      expect(screen.getByRole("article", { name: "洋室 温度" })).toBeInTheDocument();
      expect(screen.queryByRole("article", { name: "洋室 CO2" })).not.toBeInTheDocument();
    });
  });
});
