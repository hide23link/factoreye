import { describe, expect, it } from "vitest";

import { buildSettingsPatch, makeDraft } from "./graph-settings";
import type { Widget } from "../types";

const widget = (config: Widget["config"]) => ({ id: "w", type: "SensorGraph", sensorId: "a", config }) as Widget;

describe("縦軸を上下逆にする", () => {
  it("チェックすると保存し、外すと設定から消す", () => {
    const off = makeDraft(widget({}), []);
    expect(buildSettingsPatch(off, { ...off, yReverse: true }, {})).toEqual({ yReverse: true });
    const on = makeDraft(widget({ yReverse: true }), []);
    expect(buildSettingsPatch(on, { ...on, yReverse: false }, {})).toEqual({ yReverse: undefined });
  });
});
