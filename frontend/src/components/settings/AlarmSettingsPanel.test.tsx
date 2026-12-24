import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { drag, resetGrab } from "../../test/grab";
import { renderWithQueryClient, screen, waitFor, within } from "../../test/test-utils";
import type { Alarm, Sensor } from "../../types";
import { AlarmSettingsPanel } from "./AlarmSettingsPanel";

vi.mock("../../lib/api", () => ({
  fetchAlarms: vi.fn(),
  fetchSensors: vi.fn(),
  acknowledgeAlarm: vi.fn(),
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

const activeAlarm: Alarm = {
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

afterEach(() => {
  resetGrab();
  vi.restoreAllMocks();
});

/** 発生中の列にだけ 1 件ある */
function onlyActive(total = 1) {
  vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
  vi.mocked(api.fetchAlarms).mockImplementation(async (status) => (status === "active" ? { alarms: [activeAlarm], total } : { alarms: [], total: 0 }));
  vi.mocked(api.acknowledgeAlarm).mockResolvedValue({ ...activeAlarm, status: "acknowledged" });
  renderWithQueryClient(<AlarmSettingsPanel />);
}

const column = (name: string) => screen.getByRole("region", { name });

describe("AlarmSettingsPanel", () => {
  it("発生中・確認済み・解決済みの 3 列に分けて表示する", async () => {
    onlyActive();

    expect(await within(column("発生中")).findByRole("article", { name: "圧力計A-1" })).toHaveTextContent("上限超過");
    expect(await within(column("確認済み")).findByText(/該当するアラームはありません/)).toBeInTheDocument();
    for (const status of ["active", "acknowledged", "resolved"]) expect(api.fetchAlarms).toHaveBeenCalledWith(status, 100);
  });

  it("件数が上限を超えるとき、表示件数と全件数を案内する", async () => {
    onlyActive(250);

    expect(await screen.findByText(/新しい順に 1 件を表示/)).toBeInTheDocument();
    expect(screen.getByText(/全部で 250 件/)).toBeInTheDocument();
  });

  it("取得に失敗したとき、エラーと再試行を表示する", async () => {
    vi.mocked(api.fetchSensors).mockResolvedValue([sensor]);
    vi.mocked(api.fetchAlarms).mockRejectedValue(new Error("boom"));
    renderWithQueryClient(<AlarmSettingsPanel />);

    expect(await screen.findAllByText("アラームを取得できませんでした。")).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: "再試行" })).toHaveLength(3);
    expect(screen.queryByText("読み込み中...")).not.toBeInTheDocument();
  });

  it("確認ボタンでacknowledgeAlarmを呼ぶ", async () => {
    const user = userEvent.setup();
    onlyActive();

    await user.click(await screen.findByRole("button", { name: "確認" }));

    expect(api.acknowledgeAlarm).toHaveBeenCalledWith("a1", "admin");
  });

  it("札を「確認済み」の列へ運ぶと確認する。解決済みの列には置けない", async () => {
    onlyActive();
    const chip = await screen.findByRole("button", { name: "圧力計A-1" });

    drag(chip, { to: [40, 40], over: column("解決済み") });
    expect(api.acknowledgeAlarm).not.toHaveBeenCalled();
    drag(chip, { to: [40, 40], over: column("確認済み") });

    await waitFor(() => expect(api.acknowledgeAlarm).toHaveBeenCalledWith("a1", "admin"));
  });

  it("行を横に払うと確認する", async () => {
    onlyActive();

    drag(await screen.findByRole("article", { name: "圧力計A-1" }), { from: [200, 10], to: [80, 12] });

    await waitFor(() => expect(api.acknowledgeAlarm).toHaveBeenCalledWith("a1", "admin"));
  });

  it("「すべて確認」で、発生中をまとめて確認する", async () => {
    const user = userEvent.setup();
    onlyActive();
    await screen.findByRole("article", { name: "圧力計A-1" });

    await user.click(screen.getByRole("button", { name: "✓ すべて確認" }));

    await waitFor(() => expect(api.acknowledgeAlarm).toHaveBeenCalledWith("a1", "admin"));
  });
});
