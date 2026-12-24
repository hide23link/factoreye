import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { drag, resetGrab } from "../../test/grab";
import { renderWithQueryClient, screen, waitFor, within } from "../../test/test-utils";
import type { Alarm, Sensor } from "../../types";
import { AlarmRecordsPanel } from "./AlarmRecordsPanel";

vi.mock("../../lib/api", () => ({
  fetchAlarms: vi.fn(),
  fetchSensors: vi.fn(),
  acknowledgeAlarm: vi.fn(),
}));

import * as api from "../../lib/api";

const sensor = { id: "s1", name: "圧力計A-1" } as Sensor;

const alarm: Alarm = {
  id: "a1",
  sensorId: "s1",
  triggeredAt: "2024-01-01T00:00:00.000Z",
  resolvedAt: null,
  acknowledgedAt: null,
  acknowledgedBy: null,
  value: 12.5,
  status: "active",
  thresholdBreached: "max",
  severity: "critical",
};

/** 「発生中」の列だけに、渡したアラームを返す */
function mockAlarms(active: Alarm[], total = active.length) {
  vi.mocked(api.fetchAlarms).mockImplementation(async (status) =>
    status === "active" ? { alarms: active, total } : { alarms: [], total: 0 },
  );
}

beforeEach(() => {
  vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
  vi.mocked(api.acknowledgeAlarm).mockResolvedValue({ ...alarm, status: "acknowledged" });
  mockAlarms([alarm]);
});

afterEach(() => {
  resetGrab();
  vi.clearAllMocks();
});

const column = (name: string) => screen.getByRole("region", { name });

describe("AlarmRecordsPanel", () => {
  it("状態ごとの 3 列に分けて出し、列ごとに 100 件まで取る", async () => {
    renderWithQueryClient(<AlarmRecordsPanel />);

    expect(await within(column("発生中")).findByText("圧力計A-1")).toBeInTheDocument();
    expect(within(column("発生中")).getByText(/上限超過/)).toBeInTheDocument();
    for (const status of ["active", "acknowledged", "resolved"]) expect(api.fetchAlarms).toHaveBeenCalledWith(status, 100);
  });

  it("「確認」ボタンで確認済みにする", async () => {
    renderWithQueryClient(<AlarmRecordsPanel />);

    await userEvent.click(await screen.findByRole("button", { name: "確認" }));

    await waitFor(() => expect(api.acknowledgeAlarm).toHaveBeenCalledWith("a1", "admin"));
  });

  it("札を横に払うと確認済みにする", async () => {
    renderWithQueryClient(<AlarmRecordsPanel />);

    drag(await screen.findByText("圧力計A-1"), { from: [200, 0], to: [80, 0] });

    await waitFor(() => expect(api.acknowledgeAlarm).toHaveBeenCalledWith("a1", "admin"));
  });

  it("帯をつかんで「確認済み」の列へ運ぶと確認済みにする", async () => {
    renderWithQueryClient(<AlarmRecordsPanel />);

    drag(await screen.findByRole("button", { name: "圧力計A-1のアラームをつかむ" }), { to: [100, 100], over: column("確認済み") });

    await waitFor(() => expect(api.acknowledgeAlarm).toHaveBeenCalledWith("a1", "admin"));
  });

  it("「解決済み」の列へは運べない", async () => {
    renderWithQueryClient(<AlarmRecordsPanel />);

    drag(await screen.findByRole("button", { name: "圧力計A-1のアラームをつかむ" }), { to: [100, 100], over: column("解決済み") });

    expect(api.acknowledgeAlarm).not.toHaveBeenCalled();
  });

  it("「すべて確認」で、発生中を全部確認する", async () => {
    mockAlarms([alarm, { ...alarm, id: "a2" }]);
    renderWithQueryClient(<AlarmRecordsPanel />);
    await screen.findAllByText("圧力計A-1");

    await userEvent.click(screen.getByRole("button", { name: "すべて確認" }));
    // 件数を出して確かめてから、実行する
    expect(api.acknowledgeAlarm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "2 件を確認する" }));

    await waitFor(() => expect(api.acknowledgeAlarm).toHaveBeenCalledTimes(2));
  });

  it("件数が上限を超えるとき、表示件数と全件数を案内する", async () => {
    mockAlarms([alarm], 250);
    renderWithQueryClient(<AlarmRecordsPanel />);

    expect(await screen.findByText(/新しい順に 1 件を表示/)).toHaveTextContent("全部で 250 件");
  });

  it("取得に失敗したとき、エラーと再試行を出す", async () => {
    vi.mocked(api.fetchAlarms).mockRejectedValue(new Error("boom"));
    renderWithQueryClient(<AlarmRecordsPanel />);

    expect((await screen.findAllByRole("button", { name: "再試行" })).length).toBeGreaterThan(0);
  });
});
