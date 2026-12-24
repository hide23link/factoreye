import { fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { useSwipe } from "../../lib/grab/use-swipe";
import { drag, setBox } from "../../test/grab";
import { render, screen } from "../../test/test-utils";
import { PullConfirm } from "./PullConfirm";
import { Rail, type RailProps } from "./Rail";
import { SlideSwitch } from "./SlideSwitch";

/** 帯の目盛り 0〜100 を、横 0〜100px にする */
function setupRail(props: Partial<RailProps>) {
  render(<Rail label="しきい値" min={0} max={100} step={1} {...props} />);
  setBox(screen.getByRole("group").firstElementChild!, { width: 100, height: 74 });
}

describe("Rail", () => {
  it("つまみを横に動かすと、隣を越えずに値が決まる", () => {
    const onChange = vi.fn();
    setupRail({ knobs: [{ id: "hi1", label: "注意", value: 50, max: 80, onChange }] });
    drag(screen.getByRole("slider", { name: "注意" }), { from: [50, 30], to: [95, 30] });
    expect(onChange.mock.calls).toEqual([[80]]);
  });

  it("矢印キーで 1 目盛り、押すと数字入力", async () => {
    const onChange = vi.fn();
    setupRail({ knobs: [{ id: "hi1", label: "注意", value: 50, onChange }] });
    const knob = screen.getByRole("slider", { name: "注意" });
    knob.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenLastCalledWith(51);
    drag(knob, { from: [50, 30], to: [50, 30] });
    await userEvent.clear(screen.getByRole("textbox", { name: "注意" }));
    await userEvent.type(screen.getByRole("textbox", { name: "注意" }), "150.5{Enter}");
    expect(onChange).toHaveBeenLastCalledWith(150.5);
  });

  it("近いつまみは下の段に置く。動かせる帯の両端のつまみ（期間など）は、近くても同じ段", () => {
    const near = [
      { id: "from", label: "始まり", value: 96, onChange: vi.fn() },
      { id: "to", label: "終わり", value: 100, onChange: vi.fn() },
    ];
    const isLowered = () => screen.getByRole("slider", { name: "終わり" }).className.includes("top-[3.25rem]");
    const { rerender } = render(<Rail label="しきい値" min={0} max={100} step={1} knobs={near} />);
    expect(isLowered()).toBe(true);
    rerender(<Rail label="期間" min={0} max={100} step={1} knobs={near} bars={[{ id: "span", label: "この幅", from: 96, to: 100, onChange: vi.fn() }]} />);
    expect(isLowered()).toBe(false);
  });

  it("帯は幅を保って動き、上下へ大きく引くと外れる", () => {
    const onChange = vi.fn();
    const onRemove = vi.fn();
    setupRail({ bars: [{ id: "break", label: "休憩", from: 40, to: 50, onChange, onRemove }] });
    const bar = screen.getByRole("slider", { name: "休憩" });
    drag(bar, { from: [45, 30], to: [65, 30] });
    expect(onChange).toHaveBeenLastCalledWith(60, 70);
    drag(bar, { from: [45, 30], to: [45, 200] });
    expect(onRemove).toHaveBeenCalledOnce();
    fireEvent.keyDown(bar, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith(39, 49);
  });

  it("指で触れている間は、画面がスクロールしない", () => {
    setupRail({ knobs: [{ id: "hi1", label: "注意", value: 50, onChange: () => {} }] });
    const touch = new Event("touchstart", { cancelable: true });
    screen.getByRole("slider", { name: "注意" }).dispatchEvent(touch);
    expect(touch.defaultPrevented).toBe(true);
  });
});

describe("SlideSwitch", () => {
  const options = [
    { value: "view", label: "見る" },
    { value: "edit", label: "直す" },
    { value: "kiosk", label: "壁掛け" },
  ];

  it("押す・矢印・なぞる、で選べる", async () => {
    const onChange = vi.fn();
    render(<SlideSwitch label="表示" options={options} value="view" onChange={onChange} />);
    await userEvent.click(screen.getByRole("radio", { name: "直す" }));
    expect(onChange).toHaveBeenLastCalledWith("edit");
    screen.getByRole("radio", { name: "見る" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenCalledTimes(2);
    setBox(screen.getByRole("radiogroup"), { width: 300 });
    drag(screen.getByRole("radio", { name: "見る" }), { from: [20, 0], to: [280, 0] });
    expect(onChange).toHaveBeenLastCalledWith("kiosk");
  });
});

describe("PullConfirm", () => {
  function setup() {
    const onConfirm = vi.fn();
    render(<PullConfirm label="右へ引いて保存" onConfirm={onConfirm} />);
    const button = screen.getByRole("button", { name: /右へ引いて保存/ });
    setBox(button, { width: 248 });
    return { onConfirm, button, knob: screen.getByTestId("pull-knob") };
  }

  it("右端まで引くと実行し、途中では実行しない", () => {
    const { onConfirm, knob } = setup();
    drag(knob, { from: [24, 0], to: [150, 0] });
    expect(onConfirm).not.toHaveBeenCalled();
    drag(knob, { from: [24, 0], to: [240, 0] });
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("マウスで押しただけでは実行せず、キーボードの Enter で実行する", async () => {
    const { onConfirm, button } = setup();
    await userEvent.click(button);
    expect(onConfirm).not.toHaveBeenCalled();
    button.focus();
    await userEvent.keyboard("{Enter}");
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});

describe("useSwipe", () => {
  function Card({ onLeft, onRight }: { onLeft: () => void; onRight: () => void }) {
    const swipe = useSwipe({ onLeft, onRight });
    return (
      <div {...swipe} role="group" aria-label="部品">
        <button type="button">中のボタン</button>
        本文
      </div>
    );
  }

  it("横に払うと呼ぶ。縦の動きと、中のボタンからの動きは無視する", () => {
    const onLeft = vi.fn();
    const onRight = vi.fn();
    render(<Card onLeft={onLeft} onRight={onRight} />);
    const card = screen.getByRole("group");
    drag(card, { from: [200, 0], to: [100, 10] });
    drag(card, { from: [0, 0], to: [60, 200] });
    drag(screen.getByRole("button"), { from: [0, 0], to: [100, 0] });
    fireEvent.keyDown(card, { key: "ArrowRight" });
    expect(onLeft).toHaveBeenCalledOnce();
    expect(onRight).toHaveBeenCalledOnce();
  });
});
