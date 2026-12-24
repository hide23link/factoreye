import { afterEach, describe, expect, it, vi } from "vitest";

import { fireEvent, renderWithQueryClient, screen, within } from "../../test/test-utils";
import { newLine } from "../../lib/line-definition";
import { useLineDialogStore } from "../../store/useLineDialogStore";
import { useLineSelectStore } from "../../store/useLineSelectStore";
import type { Sensor, Widget } from "../../types";
import { LineFlowWidget } from "./LineFlowWidget";
import { LineListWidget } from "./LineListWidget";

vi.mock("../../lib/api", () => ({
  fetchSensors: vi.fn(),
  fetchLatestReadings: vi.fn(),
  fetchSensorReadingsDownsampled: vi.fn(),
  fetchLineConfig: vi.fn(),
}));

import * as api from "../../lib/api";

const widget = (id: string, type: string) => ({ id, type, dashboardId: "d", config: {} }) as unknown as Widget;

function setup() {
  const lines = ["包装", "組立"].map((name) => {
    const line = newLine(name);
    line.stages[0].stations[0].countSensorId = name;
    return line;
  });
  vi.mocked(api.fetchLineConfig).mockResolvedValue({ definition: { lines, shifts: [{ name: "終日", start: "00:00", end: "00:00", breaks: [] }] }, revision: 1 });
  vi.mocked(api.fetchSensors).mockResolvedValue(lines.map((l) => ({ id: l.name, name: l.name, deviceId: null })) as Sensor[]);
  vi.mocked(api.fetchLatestReadings).mockResolvedValue({ readings: lines.map((l) => ({ sensorId: l.name, value: 1, recordedAt: new Date().toISOString() })), total: 2 } as Awaited<ReturnType<typeof api.fetchLatestReadings>>);
  vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({ bucketSeconds: 5, buckets: [] });
  renderWithQueryClient(
    <>
      <LineListWidget widget={widget("list", "LineList")} />
      <div data-testid="flow">
        <LineFlowWidget widget={widget("flow", "LineFlow")} />
      </div>
    </>,
  );
}

describe("ライン一覧", () => {
  afterEach(() => useLineSelectStore.setState({ picked: {}, lists: {} }));

  it("行を押すと、ラインを決めていない部品がそのラインになる", async () => {
    setup();
    const flow = within(screen.getByTestId("flow"));
    expect(await flow.findByRole("combobox", { name: "表示するライン" })).toHaveDisplayValue("包装（選択中）");

    fireEvent.click(screen.getByRole("button", { name: "組立" }));

    expect(flow.getByRole("combobox", { name: "表示するライン" })).toHaveDisplayValue("組立（選択中）");
    expect(screen.getByRole("button", { name: "組立" })).toHaveAttribute("aria-pressed", "true");
  });

  it("一覧の ⚙ は、選んでいるラインの設定を開く", async () => {
    setup();
    const row = await screen.findByRole("button", { name: "組立" });
    fireEvent.click(row);

    fireEvent.click(screen.getAllByRole("button", { name: "ラインの設定" })[0]);

    const picked = useLineSelectStore.getState().picked.d;
    expect(picked).toBeDefined();
    expect(useLineDialogStore.getState().target?.lineId).toBe(picked);
  });
});
