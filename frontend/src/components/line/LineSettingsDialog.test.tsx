import { fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useLineDialogStore } from "../../store/useLineDialogStore";
import { drag, resetGrab, setBox } from "../../test/grab";
import { renderWithQueryClient, screen, within } from "../../test/test-utils";
import type { Line, LineConfig, Sensor } from "../../types";
import { GrabLayer } from "../grab/GrabLayer";
import { LineSettingsDialog } from "./LineSettingsDialog";

vi.mock("../../lib/api", () => ({ fetchLineConfig: vi.fn(), saveLineConfig: vi.fn(), fetchSensors: vi.fn() }));

import * as api from "../../lib/api";

const sensor = (id: string, name: string, unit: string): Sensor => ({
  id,
  name,
  unit,
  ingestKey: id,
  thresholdMinWarning: null,
  thresholdMinCritical: null,
  thresholdMaxWarning: null,
  thresholdMaxCritical: null,
  thresholdDeadBand: 0,
  enabled: true,
  createdAt: "",
  updatedAt: "",
});

const station = (id: string, name: string) => ({ id, name, countSensorId: null, cycleSensorId: null, perSignal: 1, baseSeconds: null, items: [] });
const line: Line = {
  id: "l1",
  name: "包装",
  baseSeconds: 10,
  tolerancePercent: 10,
  stopSeconds: 30,
  offlineSeconds: 30,
  shiftTarget: null,
  outputStageId: null,
  stages: [
    { id: "g1", name: "投入", stations: [station("s1", "投入機")] },
    { id: "g2", name: "検査", stations: [station("s2", "検査機")] },
  ],
};
const config: LineConfig = { revision: 3, definition: { lines: [line], shifts: [{ name: "昼勤", start: "08:00", end: "17:00", breaks: [{ start: "12:00", end: "13:00" }] }] } };

beforeEach(() => {
  vi.mocked(api.fetchLineConfig).mockResolvedValue(config);
  vi.mocked(api.fetchSensors).mockResolvedValue([sensor("c", "生産数A", "個"), sensor("y", "間隔A", "秒"), sensor("t", "炉の温度", "℃")]);
  vi.mocked(api.saveLineConfig).mockImplementation(async (next) => ({ ...next, revision: next.revision + 1 }));
});

afterEach(() => {
  resetGrab();
  useLineDialogStore.getState().close();
  vi.restoreAllMocks();
});

async function setup() {
  renderWithQueryClient(
    <>
      <LineSettingsDialog target={{ lineId: "l1" }} />
      <GrabLayer />
    </>,
  );
  await screen.findByRole("button", { name: /^生産数A/ });
  return userEvent.setup();
}

type User = ReturnType<typeof userEvent.setup>;

/** 札を押して選び、置く所を押す */
async function place(user: User, chip: string | RegExp, target: HTMLElement) {
  await user.click(screen.getByRole("button", { name: chip }));
  await user.click(target);
}

const group = (name: string | RegExp) => screen.getByRole("group", { name });

/** 保存して、送った定義を返す */
function saved() {
  fireEvent.click(screen.getByRole("button", { name: "右へ引いて保存する" }));
  return vi.mocked(api.saveLineConfig).mock.lastCall![0];
}

describe("ラインの設定: 札で組み立てる", () => {
  it("センサーを号機へ置くと、生産数は個数、秒は間隔、ほかは項目に入る", async () => {
    const user = await setup();
    await place(user, /^生産数A/, group("号機 投入機"));
    await place(user, /^間隔A/, group("号機 投入機"));
    await place(user, /^炉の温度/, group("号機 投入機"));
    expect(saved().definition.lines[0].stages[0].stations[0]).toMatchObject({ countSensorId: "c", cycleSensorId: "y", items: [{ kind: "value", name: "炉の温度", sensorId: "t" }] });
  });

  it("置き場を指定して置ける。置いた札を Delete で外すと、なしに戻る", async () => {
    const user = await setup();
    const slot = within(group("号機 投入機")).getByRole("group", { name: "個数のセンサー" });
    await place(user, /^炉の温度/, slot);
    const placed = within(slot).getByRole("button", { name: /炉の温度/ });
    placed.focus();
    await user.keyboard("{Delete}");
    expect(slot).toHaveTextContent("センサーをここへ");
  });

  it("項目の札を置くと項目が増え、別の札を重ねると種類が変わる。名前は札を押して直す", async () => {
    const user = await setup();
    await place(user, "測定値（温度・圧力など）", group("号機 投入機"));
    await place(user, "異常コード（正常＝0）", group("項目 温度"));
    const item = group("項目 異常コード");
    await user.click(within(item).getByRole("button", { name: /^異常コード異常コード/ }));
    await user.clear(screen.getByRole("textbox", { name: "項目の名前" }));
    await user.keyboard("過負荷検知{Enter}");
    await user.click(screen.getByRole("button", { name: "コードの意味: 未入力" }));
    await user.type(screen.getByRole("textbox", { name: /コードの意味/ }), "1=過負荷{Enter}");
    expect(saved().definition.lines[0].stages[0].stations[0].items[0]).toMatchObject({ kind: "alarm", name: "過負荷検知", codes: "1=過負荷" });
  });

  it("工程は矢印キーで並べ替え、Delete で片付ける", async () => {
    const user = await setup();
    screen.getByRole("button", { name: /^検査工程 2/ }).focus();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getAllByRole("button", { name: /工程 \d$/ }).map((chip) => chip.textContent)).toEqual(["検査工程 1", "投入工程 2"]);
    screen.getByRole("button", { name: /^投入工程/ }).focus();
    await user.keyboard("{Delete}");
    expect(saved().definition.lines[0].stages.map((s) => s.id)).toEqual(["g2"]);
  });

  it("号機を足すと、ほかの工程へ移せる。工程の最後の 1 台は移せない", async () => {
    const user = await setup();
    await user.click(screen.getByRole("button", { name: "投入機" }));
    expect(screen.getByRole("textbox", { name: "号機の名前" })).toHaveValue("投入機");
    await user.keyboard("{Escape}");
    await place(user, "新しい号機", group("工程 1"));
    const moving = screen.getByRole("button", { name: "投入機" });
    moving.focus();
    await user.keyboard(" ");
    await user.click(group("工程 2"));
    expect(saved().definition.lines[0].stages.map((s) => s.stations.map((x) => x.name))).toEqual([["投入2号機"], ["検査機", "投入機"]]);
  });

  it("出口の札を運ぶと出口の工程が変わり、Delete で自動に戻る", async () => {
    const user = await setup();
    await place(user, "⚑ 出口の札", group("工程 1"));
    const flag = screen.getByRole("button", { name: "⚑ 出口" });
    expect(group("工程 1")).toContainElement(flag);
    flag.focus();
    await user.keyboard("{Delete}");
    expect(screen.getByRole("button", { name: "⚑ 出口（自動）" })).toBeInTheDocument();
  });

  it("ラインを複製でき、下の片付けへ運ぶと削除できる", async () => {
    const user = await setup();
    await place(user, "ラインを複製", group("ライン"));
    const copy = screen.getByRole("button", { name: /^包装 の複製/ });
    const bin = document.createElement("div");
    bin.setAttribute("data-grab-bin", "");
    document.body.append(bin);
    drag(copy, { to: [50, 50], over: bin });
    bin.remove();
    expect(screen.queryByRole("button", { name: /複製選択中|^包装 の複製/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^包装/ })).toBeInTheDocument();
  });

  it("窓の後ろの画面には置けない（工程の外で離した出口は、自動に戻る）", async () => {
    const user = await setup();
    await place(user, "⚑ 出口の札", group("工程 1"));
    const flag = screen.getByRole("button", { name: "⚑ 出口" });
    setBox(flag.parentElement!, { width: 10, height: 10 });
    drag(flag, { to: [300, 300], over: screen.getByRole("dialog") });
    expect(screen.getByRole("button", { name: "⚑ 出口（自動）" })).toBeInTheDocument();
  });

  it("基準と停止はつまみで、矢印キーでも動く。変更を捨てると保存した形に戻る", async () => {
    const user = await setup();
    screen.getByRole("slider", { name: "停止とみなす秒数" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("slider", { name: "停止とみなす秒数" })).toHaveAttribute("aria-valuenow", "31");
    fireEvent.click(screen.getByRole("button", { name: "右へ引いて変更を捨てる" }));
    expect(screen.getByRole("slider", { name: "停止とみなす秒数" })).toHaveAttribute("aria-valuenow", "30");
    expect(screen.queryByRole("button", { name: "右へ引いて保存する" })).not.toBeInTheDocument();
  });

  it("直の時間をずらすと休憩も一緒に動き、休憩と直を増やせる", async () => {
    const user = await setup();
    screen.getByRole("slider", { name: "昼勤" }).focus();
    await user.keyboard("{ArrowRight}");
    await place(user, "休憩", group("直1"));
    await place(user, "新しい直", screen.getByRole("region", { name: "勤務時間と休憩" }));
    const shifts = saved().definition.shifts;
    expect(shifts[0]).toMatchObject({ start: "08:05", end: "17:05", breaks: [{ start: "12:05", end: "13:05" }, { start: "12:30", end: "13:00" }] });
    expect(shifts).toHaveLength(2);
  });

  it("直の始まりは時刻を入力でき、前の日の時刻にすると翌日までの直になる", async () => {
    const user = await setup();
    await user.click(screen.getByRole("slider", { name: "開始" }));
    fireEvent.keyDown(screen.getByRole("slider", { name: "開始" }), { key: "Enter" });
    const input = screen.getByRole("textbox", { name: "開始" });
    await user.clear(input);
    await user.type(input, "22:00{Enter}");
    expect(saved().definition.shifts[0]).toMatchObject({ start: "22:00", end: "17:00" });
  });
});
