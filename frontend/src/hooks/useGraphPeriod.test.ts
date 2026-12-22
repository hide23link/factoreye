import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";

import type { TimeRange } from "../lib/timeRange";
import { useGraphPeriod } from "./useGraphPeriod";

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2026, 11, 22, 10, 0, 0);
const GLOBAL: TimeRange = { mode: "relative", durationMs: HOUR };

const setup = () => renderHook(() => useGraphPeriod(GLOBAL, NOW, Infinity));

describe("useGraphPeriod（そのグラフだけの表示期間。保存しない）", () => {
  it("最初は、全体の期間（global）。そのグラフだけの期間は無く、右端は今（▶ は押せない）", () => {
    const { result } = setup();
    expect(result.current.period).toBeNull();
    expect(result.current.range).toBe(GLOBAL);
    expect(result.current.choice).toBe("global");
    expect(result.current.atLatest).toBe(true);
  });

  it("プルダウンで選ぶと、そのグラフだけの直近の期間になる。「全体に合わせる」で消える", () => {
    const { result } = setup();
    act(() => result.current.choose(String(12 * HOUR)));
    expect(result.current.range).toEqual({ mode: "relative", durationMs: 12 * HOUR });
    expect(result.current.choice).toBe(String(12 * HOUR));
    act(() => result.current.choose("global"));
    expect(result.current.period).toBeNull();
    expect(result.current.range).toBe(GLOBAL);
  });

  it("◀ で、その長さだけ過去へ（▶ が押せるようになる）。▶ で戻り、右端が今に届くと、直近に戻る", () => {
    const { result } = setup();
    act(() => result.current.choose(String(6 * HOUR)));
    act(() => result.current.shift(-1));
    expect(result.current.range).toEqual({ mode: "absolute", from: NOW - 12 * HOUR, to: NOW - 6 * HOUR });
    expect(result.current.atLatest).toBe(false);
    act(() => result.current.shift(1));
    expect(result.current.range).toEqual({ mode: "relative", durationMs: 6 * HOUR });
    expect(result.current.atLatest).toBe(true);
  });

  it("ドラッグで指定した範囲は、custom の期間になり、プルダウンは custom。短すぎる動きは無視する", () => {
    const { result } = setup();
    act(() => result.current.drag(NOW - 50 * MIN, NOW - 20 * MIN, HOUR));
    expect(result.current.choice).toBe("custom");
    expect(result.current.range).toEqual({ mode: "absolute", from: NOW - 50 * MIN, to: NOW - 20 * MIN });
    act(() => result.current.choose("global"));
    // 表示 1 時間の 1.2%（約 43 秒）に満たない動きは、期間を変えない
    act(() => result.current.drag(NOW - 30 * MIN, NOW - 30 * MIN + 20_000, HOUR));
    expect(result.current.period).toBeNull();
  });

  it("ホイールの拡大・縮小の結果も、そのグラフだけの期間（custom）にする", () => {
    const { result } = setup();
    act(() => result.current.setRange({ mode: "absolute", from: NOW - 3 * HOUR, to: NOW - HOUR }));
    expect(result.current.period).toEqual({ durationMs: 2 * HOUR, end: NOW - HOUR, custom: true });
  });

  it("「custom」を選び直しても何も起きない（「指定」の行は、選べないラベル）", () => {
    const { result } = setup();
    act(() => result.current.choose(String(HOUR)));
    act(() => result.current.choose("custom"));
    expect(result.current.period).toEqual({ durationMs: HOUR, end: null, custom: false });
  });
});
