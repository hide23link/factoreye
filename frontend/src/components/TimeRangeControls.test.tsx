import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fireEvent, renderWithQueryClient, screen } from "../test/test-utils";
import { DEFAULT_RANGE } from "../lib/timeRange";
import { useTimeRangeStore } from "../store/useTimeRangeStore";
import { TimeRangeControls } from "./TimeRangeControls";

vi.mock("../hooks/useNow", () => ({
  useNow: () => new Date("2024-01-01T01:00:00.000Z").getTime(),
}));

beforeEach(() => {
  // 操作の時点の現在時刻で計算するため、時計だけを固定する（01:00 UTC）
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2024-01-01T01:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  useTimeRangeStore.setState({ range: DEFAULT_RANGE });
});

describe("TimeRangeControls", () => {
  it("既定は「自動で更新」の直近 1 時間", () => {
    renderWithQueryClient(<TimeRangeControls />);

    expect(screen.getByTestId("time-range-label")).toHaveTextContent("自動で更新：直近 1 時間");
  });

  it("帯を左へ動かす（矢印キー）と、同じ幅のまま過去の固定期間になる", () => {
    renderWithQueryClient(<TimeRangeControls />);

    fireEvent.keyDown(screen.getByRole("slider", { name: "この幅" }), { key: "ArrowLeft" });

    const range = useTimeRangeStore.getState().range;
    expect(range.mode).toBe("absolute");
    if (range.mode !== "absolute") return;
    expect(range.to - range.from).toBe(60 * 60 * 1000);
    expect(range.to).toBeLessThan(Date.parse("2024-01-01T01:00:00.000Z"));
    expect(screen.getByTestId("time-range-label")).toHaveTextContent("固定");
  });

  it("今に戻るを押すと、直近モードに戻る（幅はそのまま）", async () => {
    const user = userEvent.setup();
    useTimeRangeStore.setState({
      range: {
        mode: "absolute",
        from: Date.parse("2023-12-31T20:00:00.000Z"),
        to: Date.parse("2023-12-31T21:00:00.000Z"),
      },
    });
    renderWithQueryClient(<TimeRangeControls />);

    await user.click(screen.getByRole("button", { name: "今に戻る" }));

    expect(useTimeRangeStore.getState().range).toEqual({ mode: "relative", durationMs: 60 * 60 * 1000 });
  });

  it("期間の札を矢印キーで変えると、次の幅の直近モードになる", () => {
    renderWithQueryClient(<TimeRangeControls />);

    fireEvent.keyDown(screen.getByRole("spinbutton", { name: "期間" }), { key: "ArrowUp" });

    const range = useTimeRangeStore.getState().range;
    expect(range.mode).toBe("relative");
    if (range.mode === "relative") expect(range.durationMs).toBeGreaterThan(60 * 60 * 1000);
  });

  it("開始のつまみを右へ動かすと、直近モードのまま幅が縮む（拡大）", () => {
    renderWithQueryClient(<TimeRangeControls />);

    fireEvent.keyDown(screen.getByRole("slider", { name: "始まり" }), { key: "ArrowRight" });

    expect(useTimeRangeStore.getState().range).toEqual({ mode: "relative", durationMs: 55 * 60 * 1000 });
  });

  it("「止める」で今の表示範囲を固定し、「動かす」で同じ幅の直近モードに戻る", async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<TimeRangeControls />);

    await user.click(screen.getByRole("radio", { name: "止める" }));

    // 現在（01:00 UTC）の直近 1 時間の範囲（00:00〜01:00 UTC）を、そのまま固定する
    expect(useTimeRangeStore.getState().range).toEqual({
      mode: "absolute",
      from: Date.parse("2024-01-01T00:00:00.000Z"),
      to: Date.parse("2024-01-01T01:00:00.000Z"),
    });

    await user.click(screen.getByRole("radio", { name: "動かす" }));

    expect(useTimeRangeStore.getState().range).toEqual({ mode: "relative", durationMs: 60 * 60 * 1000 });
  });

  it("日付の札で前の日にすると、同じ時刻のまま固定になる", () => {
    renderWithQueryClient(<TimeRangeControls />);

    fireEvent.keyDown(screen.getByRole("spinbutton", { name: "日付" }), { key: "ArrowUp" });

    expect(useTimeRangeStore.getState().range).toEqual({
      mode: "absolute",
      from: Date.parse("2023-12-31T00:00:00.000Z"),
      to: Date.parse("2023-12-31T01:00:00.000Z"),
    });
  });

  it("期間を指定: 開始だけ変えて適用しても、欄に見えている終了の値が使われ、エラーにならない", async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    renderWithQueryClient(<TimeRangeControls />);

    await user.click(screen.getByRole("button", { name: "期間を指定" }));
    const from = screen.getByLabelText("開始");
    // 欄に表示されている開始より 10 分前にする
    const shown = (from as HTMLInputElement).value;
    const earlier = new Date(new Date(shown).getTime() - 10 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    const text = `${earlier.getFullYear()}-${pad(earlier.getMonth() + 1)}-${pad(earlier.getDate())}T${pad(earlier.getHours())}:${pad(earlier.getMinutes())}`;
    fireEvent.change(from, { target: { value: text } });
    await user.click(screen.getByRole("button", { name: "適用" }));

    // 適用できたら、窓は閉じる
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(useTimeRangeStore.getState().range.mode).toBe("absolute");
  });

  it("期間の札・帯・止める／動かす・今に戻る は、どれもブラウザの履歴に積む（「戻る」で前の範囲に戻れる）", async () => {
    const user = userEvent.setup();
    // ほかの試験が URL に書いた範囲を消してから始める（同じ URL への変更は、履歴を積まないため）
    window.history.replaceState(null, "", "/");
    renderWithQueryClient(<TimeRangeControls />);
    const before = window.history.length;

    fireEvent.keyDown(screen.getByRole("spinbutton", { name: "期間" }), { key: "ArrowUp" });
    fireEvent.keyDown(screen.getByRole("slider", { name: "この幅" }), { key: "ArrowLeft" });
    await user.click(screen.getByRole("button", { name: "今に戻る" }));
    await user.click(screen.getByRole("radio", { name: "止める" }));
    expect(window.history.length).toBe(before + 4);
  });
});
