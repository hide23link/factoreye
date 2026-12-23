import { beforeEach, describe, expect, it, vi } from "vitest";

import { stripWindow } from "../../lib/target-strip";
import { useTimeRangeStore } from "../../store/useTimeRangeStore";
import { fireEvent, renderWithQueryClient, screen, waitFor } from "../../test/test-utils";
import type { Sensor, Widget } from "../../types";
import { TargetStripWidget } from "./TargetStripWidget";

vi.mock("../../lib/api", () => ({
  fetchSensors: vi.fn(),
  fetchSensorReadingsDownsampled: vi.fn(),
  fetchReceiptGaps: vi.fn(),
}));

// 現在時刻は 2024-01-01 12:07:30（ローカル）に固定する
vi.mock("../../hooks/useNow", () => ({ useNow: () => new Date(2024, 0, 1, 12, 7, 30).getTime() }));

import * as api from "../../lib/api";

const NOW = new Date(2024, 0, 1, 12, 7, 30).getTime();
const MIN = 60000;

function sensor(id: string, name: string): Sensor {
  return {
    id,
    name,
    ingestKey: name,
    unit: "",
    thresholdMinWarning: null,
    thresholdMinCritical: null,
    thresholdMaxWarning: null,
    thresholdMaxCritical: null,
    thresholdDeadBand: 0,
    enabled: true,
    createdAt: new Date(2023, 0, 1).toISOString(),
    updatedAt: "",
  };
}

function widget(config: Widget["config"], ids: string[] = ["s1"]): Widget {
  return {
    id: "w1",
    dashboardId: "d1",
    sensorId: ids[0] ?? null,
    type: "TargetStrip",
    gridColumn: 1,
    gridRow: 1,
    gridWidth: 8,
    gridHeight: 6,
    config: { ...config, sensorIds: ids },
    createdAt: "",
    updatedAt: "",
  };
}

// 表示範囲は、グラフと同じダッシュボードの時間範囲。ここでは直近 2 時間にする
const TWO_HOURS = 2 * 60 * MIN;
const W1 = stripWindow({ from: NOW - TWO_HOURS, to: NOW }, 1);
const W5 = stripWindow({ from: NOW - TWO_HOURS, to: NOW }, 5);
const bucket = (index: number, value: number, count = 1) => ({
  start: new Date(W1.from + index * MIN).toISOString(),
  min: value,
  avg: value,
  max: value,
  count,
});

beforeEach(() => {
  useTimeRangeStore.setState({ range: { mode: "relative", durationMs: TWO_HOURS }, globalOperations: 0 });
  vi.mocked(api.fetchSensors).mockResolvedValue([sensor("s1", "atom01-heartbeat"), sensor("s2", "atom02-heartbeat")]);
});

describe("TargetStripWidget", () => {
  it("センサーが無ければ設定を促す", () => {
    renderWithQueryClient(<TargetStripWidget widget={widget({}, [])} />);
    expect(screen.getByText(/センサーが設定されていません/)).toBeInTheDocument();
  });

  it("受信の確認: 値が来たマスは緑、欠けは赤、達成率と丸印が出る", async () => {
    // 最後の 6 マスより前は受信あり。最後から 2〜5 番目は欠け、最後（今）はまだ集計中
    const last = W1.bucketCount - 1;
    const present = Array.from({ length: last - 5 }, (_, i) => i);
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({
      bucketSeconds: 60,
      buckets: present.map((i) => bucket(i, 1)),
    });
    renderWithQueryClient(<TargetStripWidget widget={widget({})} />);

    const strip = await screen.findByRole("img", { name: /atom01-heartbeat: 表示期間/ });
    const cells = Array.from(strip.children);
    expect(cells).toHaveLength(W1.bucketCount);
    expect(cells[last - 6].className).toContain("bg-green-500");
    expect(cells[last - 3].className).toContain("bg-red-400");
    expect(cells[last].className).toContain("ring-gray-300"); // 今のマスは集計中
    // 末尾の完結したマスが未達（4 連続）→ 赤い丸印
    expect(screen.getByRole("img", { name: "未達が続いています" })).toBeInTheDocument();
  });

  it("マスにマウスを重ねると、そのマスの時刻・判定・内訳の札がすぐ出る（枠でマスを示す）。離すと消える", async () => {
    const last = W1.bucketCount - 1;
    const present = Array.from({ length: last - 5 }, (_, i) => i);
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({
      bucketSeconds: 60,
      buckets: present.map((i) => bucket(i, 1)),
    });
    renderWithQueryClient(<TargetStripWidget widget={widget({})} />);
    const strip = await screen.findByRole("img", { name: /atom01-heartbeat: 表示期間/ });
    // 帯とマスの位置を決める: マスは 1 つ 10px 幅で並ぶが、帯の枠は 300px だけ（マスが枠からはみ出す長い期間と同じ形）
    const rect = (left: number, width: number) => ({ left, top: 0, right: left + width, bottom: 20, width, height: 20, x: left, y: 0, toJSON: () => ({}) });
    strip.getBoundingClientRect = () => rect(0, 300);
    Array.from(strip.children).forEach((cell, i) => {
      cell.getBoundingClientRect = () => rect(i * 10, 9);
    });
    expect(screen.queryByTestId("strip-cell-label")).not.toBeInTheDocument();

    // 受信ありのマス（先頭）→ 達成
    fireEvent.pointerMove(strip, { clientX: 5, pointerType: "mouse" });
    expect(screen.getByTestId("strip-cell-label").textContent).toMatch(/^\d{2}:\d{2}〜\d{2}:\d{2}\u3000達成（1 \/ 1）$/);
    expect(strip.children[0].className).toContain("outline");

    // 欠けたマス（最後から 4 番目）→ 未達
    fireEvent.pointerMove(strip, { clientX: (last - 3) * 10 + 5, pointerType: "mouse" });
    expect(screen.getByTestId("strip-cell-label").textContent).toContain("未達（0 / 1）");

    // ブラウザ標準の遅い吹き出し（title）は使わない
    expect(strip.querySelector("[title]")).toBeNull();

    fireEvent.pointerLeave(strip, { pointerType: "mouse" });
    expect(screen.queryByTestId("strip-cell-label")).not.toBeInTheDocument();
  });

  it("複数センサーは 1 行ずつ出る", async () => {
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({ bucketSeconds: 60, buckets: [bucket(118, 1)] });
    renderWithQueryClient(<TargetStripWidget widget={widget({}, ["s1", "s2"])} />);
    await waitFor(() => expect(screen.getAllByRole("img", { name: /表示期間/ })).toHaveLength(2));
    expect(screen.getByText("atom02-heartbeat")).toBeInTheDocument();
  });

  it("生産の目標: 1 時間 120・5 分 → 1 マス 10 個以上で緑", async () => {
    // 5 分マス。最後の 1 つ前=10 個、2 つ前=9 個
    const last5 = W5.bucketCount - 1;
    const b5 = (index: number, sum: number) => ({
      start: new Date(W5.from + index * 5 * MIN).toISOString(),
      min: sum,
      avg: sum,
      max: sum,
      count: 1,
    });
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({
      bucketSeconds: 300,
      buckets: [b5(last5 - 1, 10), b5(last5 - 2, 9)],
    });
    renderWithQueryClient(
      <TargetStripWidget widget={widget({ stripBucketMinutes: 5, stripHourlyTarget: 120 })} />,
    );

    const strip = await screen.findByRole("img", { name: /atom01-heartbeat: 表示期間/ });
    const cells = Array.from(strip.children);
    expect(cells).toHaveLength(W5.bucketCount);
    expect(cells[last5 - 1].className).toContain("bg-green-500");
    expect(cells[last5 - 2].className).toContain("bg-red-400");
    expect(screen.getByText(/目標 10 以上で緑/)).toBeInTheDocument();
  });

  it("表示期間は、ダッシュボードの時間範囲に従う（変えるとマスの数が変わる）", async () => {
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({ bucketSeconds: 60, buckets: [] });
    useTimeRangeStore.setState({ range: { mode: "relative", durationMs: 30 * MIN } });
    renderWithQueryClient(<TargetStripWidget widget={widget({})} />);
    const strip = await screen.findByRole("img", { name: /atom01-heartbeat: 表示期間/ });
    const thirty = stripWindow({ from: NOW - 30 * MIN, to: NOW }, 1);
    expect(strip.children).toHaveLength(thirty.bucketCount);
    expect(thirty.bucketCount).toBeLessThan(W1.bucketCount);
  });

  it("グラフ個別の期間（rangeHours）があれば、それに従う", async () => {
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({ bucketSeconds: 60, buckets: [] });
    renderWithQueryClient(<TargetStripWidget widget={widget({ rangeHours: 1 })} />);
    const strip = await screen.findByRole("img", { name: /atom01-heartbeat: 表示期間/ });
    expect(strip.children).toHaveLength(stripWindow({ from: NOW - 60 * MIN, to: NOW }, 1).bucketCount);
  });

  it("受信の間隔: サーバーが返した途切れにかかるマスだけ赤（受信の全件は読まない）", async () => {
    // 60 秒おきに受信し、途中で 1 回抜ける（cutAt のあと 180 秒あく）
    const cutAt = W1.from + 60 * MIN + 10000;
    vi.mocked(api.fetchReceiptGaps).mockResolvedValue({
      gaps: [{ start: new Date(cutAt).toISOString(), end: new Date(cutAt + 180000).toISOString() }],
      lastAt: new Date(NOW - 20000).toISOString(),
      truncated: false,
    });
    vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({
      bucketSeconds: 60,
      buckets: Array.from({ length: W1.bucketCount }, (_, i) => bucket(i, 1)),
    });
    renderWithQueryClient(
      <TargetStripWidget widget={widget({ stripJudge: "interval", stripMaxGapSeconds: 90 })} />,
    );

    const strip = await screen.findByRole("img", { name: /atom01-heartbeat: 表示期間/ });
    const cells = Array.from(strip.children);
    expect(cells).toHaveLength(W1.bucketCount);
    // 途切れた時間 = 表示の始めから [61 分 40 秒, 63 分 10 秒)。61・62・63 分目の 3 マスにかかる
    const reds = cells.filter((c) => c.className.includes("bg-red-400"));
    expect(reds).toHaveLength(3);
    expect(cells.indexOf(reds[0])).toBe(61);
    expect(cells.filter((c) => c.className.includes("bg-green-500")).length).toBe(cells.length - reds.length);
    expect(screen.getByText(/前回の受信から 90 秒以内に次の受信があれば緑/)).toBeInTheDocument();
    // 途切れは表示の始めより少し前から、最大間隔の秒数で頼む
    const [sensorId, , , minGap] = vi.mocked(api.fetchReceiptGaps).mock.calls[0];
    expect(sensorId).toBe("s1");
    expect(minGap).toBe(90);
  });

  it("取得に失敗したら再試行を出す", async () => {
    vi.mocked(api.fetchSensorReadingsDownsampled).mockRejectedValue(new Error("network"));
    renderWithQueryClient(<TargetStripWidget widget={widget({})} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("測定値を取得できませんでした");
  });

  /** 帯とマスの位置を決める（マスは 10px 幅で 1px のすき間、帯は左端 0）。ドラッグの位置から時刻を求めるため */
  const placeStrip = (strip: HTMLElement) => {
    const rect = (left: number, width: number) => ({ left, top: 0, right: left + width, bottom: 20, width, height: 20, x: left, y: 0, toJSON: () => ({}) });
    strip.getBoundingClientRect = () => rect(0, W1.bucketCount * 10);
    Array.from(strip.children).forEach((cell, i) => {
      cell.getBoundingClientRect = () => rect(i * 10, 9);
    });
  };
  const mouseLeft = { pointerType: "mouse", button: 0, buttons: 1 };

  describe("帯のドラッグで期間を決める（ダッシュボード全体の期間になる）", () => {
    const setup = async (config: Widget["config"] = {}) => {
      vi.mocked(api.fetchSensorReadingsDownsampled).mockResolvedValue({ bucketSeconds: 60, buckets: [bucket(0, 1)] });
      renderWithQueryClient(<TargetStripWidget widget={widget(config)} />);
      const strip = await screen.findByRole("img", { name: /atom01-heartbeat: 表示期間/ });
      placeStrip(strip);
      return strip;
    };

    it("マウスで横にドラッグすると、押したマスの始めから離したマスの始めまでが、全体の期間になる（ドラッグ中は水色の帯）", async () => {
      const strip = await setup();
      fireEvent.pointerDown(strip, { clientX: 50, ...mouseLeft });
      fireEvent.pointerMove(strip, { clientX: 100, ...mouseLeft });
      expect(screen.getByTestId("strip-selection")).toHaveStyle({ left: "50px", width: "50px" });
      // まだ期間は変わらない
      expect(useTimeRangeStore.getState().range).toEqual({ mode: "relative", durationMs: TWO_HOURS });
      fireEvent.pointerUp(strip, { clientX: 150, ...mouseLeft });
      expect(useTimeRangeStore.getState().range).toEqual({
        mode: "absolute",
        from: W1.from + 5 * W1.bucketMs,
        to: W1.from + 15 * W1.bucketMs,
      });
      expect(screen.queryByTestId("strip-selection")).toBeNull();
    });

    it("右から左へドラッグしても、同じ範囲になる", async () => {
      const strip = await setup();
      fireEvent.pointerDown(strip, { clientX: 150, ...mouseLeft });
      fireEvent.pointerUp(strip, { clientX: 50, ...mouseLeft });
      expect(useTimeRangeStore.getState().range).toMatchObject({ mode: "absolute", from: W1.from + 5 * W1.bucketMs, to: W1.from + 15 * W1.bucketMs });
    });

    it("6px 未満の動き（クリック・手ぶれ）は、期間を変えない", async () => {
      const strip = await setup();
      fireEvent.pointerDown(strip, { clientX: 50, ...mouseLeft });
      fireEvent.pointerUp(strip, { clientX: 54, ...mouseLeft });
      expect(useTimeRangeStore.getState().range).toEqual({ mode: "relative", durationMs: TWO_HOURS });
    });

    it("指（タッチ）・マウスの右ボタンでは、期間を変えない", async () => {
      const strip = await setup();
      fireEvent.pointerDown(strip, { clientX: 50, pointerType: "touch", button: 0, buttons: 1 });
      fireEvent.pointerUp(strip, { clientX: 150, pointerType: "touch", button: 0, buttons: 1 });
      fireEvent.pointerDown(strip, { clientX: 50, pointerType: "mouse", button: 2, buttons: 2 });
      fireEvent.pointerUp(strip, { clientX: 150, pointerType: "mouse", button: 2, buttons: 2 });
      expect(useTimeRangeStore.getState().range).toEqual({ mode: "relative", durationMs: TWO_HOURS });
    });

    it("ドラッグは同期するグラフの操作と同じ扱い（同期しないグラフが合わせる帯の期間は変えない）", async () => {
      const barRange = useTimeRangeStore.getState().barRange;
      const strip = await setup();
      fireEvent.pointerDown(strip, { clientX: 50, ...mouseLeft });
      fireEvent.pointerMove(strip, { clientX: 100, ...mouseLeft });
      fireEvent.pointerUp(strip, { clientX: 150, ...mouseLeft });
      expect(useTimeRangeStore.getState().range.mode).toBe("absolute");
      expect(useTimeRangeStore.getState().barRange).toEqual(barRange);
    });

    it("ウィジェット固有の期間（rangeHours）があるときは、期間を変えない", async () => {
      const strip = await setup({ rangeHours: 1 });
      fireEvent.pointerDown(strip, { clientX: 50, ...mouseLeft });
      fireEvent.pointerMove(strip, { clientX: 100, ...mouseLeft });
      expect(screen.queryByTestId("strip-selection")).toBeNull();
      fireEvent.pointerUp(strip, { clientX: 150, ...mouseLeft });
      expect(useTimeRangeStore.getState().range).toEqual({ mode: "relative", durationMs: TWO_HOURS });
    });

    it("ボタンを離したことが届かなかったとき（buttons が 0）は、選択をやめる", async () => {
      const strip = await setup();
      fireEvent.pointerDown(strip, { clientX: 50, ...mouseLeft });
      fireEvent.pointerMove(strip, { clientX: 100, pointerType: "mouse", button: 0, buttons: 0 });
      expect(screen.queryByTestId("strip-selection")).toBeNull();
      fireEvent.pointerUp(strip, { clientX: 150, ...mouseLeft });
      expect(useTimeRangeStore.getState().range).toEqual({ mode: "relative", durationMs: TWO_HOURS });
    });
  });
});
