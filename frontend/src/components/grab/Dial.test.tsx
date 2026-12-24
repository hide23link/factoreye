import { fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { betweenNeighbors, parseNumber, snap } from "../../lib/grab/numbers";
import { drag } from "../../test/grab";
import { render, screen } from "../../test/test-utils";
import { ChoiceDial, Dial, type DialProps } from "./Dial";

function Harness({ onChange, initial = 5, ...props }: Partial<DialProps> & { initial?: number | null }) {
  const [value, setValue] = useState<number | null>(initial);
  return (
    <Dial
      label="線の太さ"
      min={0}
      max={10}
      {...props}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

const dial = () => screen.getByRole("spinbutton", { name: "線の太さ" });

describe("Dial", () => {
  it("縦に動かすと値が変わり、離したときに 1 回だけ伝える", () => {
    const onChange = vi.fn();
    const onPreview = vi.fn();
    render(<Harness onChange={onChange} onPreview={onPreview} />);
    drag(dial(), { from: [0, 100], to: [0, 73] });
    expect(onPreview).toHaveBeenCalledWith(8);
    expect(onChange.mock.calls).toEqual([[8]]);
    expect(dial()).toHaveAttribute("aria-valuetext", "8");
  });

  it("動かしている途中の Escape は、元の値に戻す", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.pointerDown(dial(), { pointerId: 1, button: 0, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 1, clientY: 50 });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onChange).not.toHaveBeenCalled();
    expect(dial()).toHaveAttribute("aria-valuetext", "5");
  });

  it("矢印・Home・End・Delete で変えられる", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} step={0.5} allowEmpty emptyText="なし" />);
    dial().focus();
    await userEvent.keyboard("{ArrowUp}{ArrowDown}{End}{Home}{Delete}");
    expect(onChange.mock.calls).toEqual([[5.5], [5], [10], [0], [null]]);
    expect(dial()).toHaveAttribute("aria-valuetext", "なし");
  });

  it("押すと数字を入力でき、最小・最大に収める", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} unit="px" />);
    await userEvent.click(dial());
    const input = screen.getByRole("textbox", { name: "線の太さ（px）" });
    expect(input).toHaveValue("5");
    await userEvent.clear(input);
    await userEvent.type(input, "２５{Enter}");
    expect(onChange).toHaveBeenCalledWith(10);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("空欄（allowEmpty でないとき）と、数字でない入力は、値を変えない", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.click(dial());
    await userEvent.clear(screen.getByRole("textbox"));
    await userEvent.keyboard("{Enter}");
    await userEvent.click(dial());
    await userEvent.clear(screen.getByRole("textbox"));
    await userEvent.type(screen.getByRole("textbox"), "abc{Enter}");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("日本語の変換を確定する Enter では閉じない。Escape は取りやめ", async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await userEvent.click(dial());
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "7" } });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(input).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("▲▼ を押す", () => {
  const press = (dial: HTMLElement, at: "up" | "down") => {
    dial.getBoundingClientRect = () => ({ left: 0, right: 120, top: 0, bottom: 46, width: 120, height: 46, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(dial, { clientX: 110, clientY: at === "up" ? 10 : 36 });
  };
  it("▼ は前の選択肢に戻り、数字は 1 つ減る", () => {
    const onChoice = vi.fn();
    const onNumber = vi.fn();
    render(
      <>
        <ChoiceDial label="期間" options={[{ value: 1, label: "1" }, { value: 6, label: "6" }, { value: 24, label: "24" }]} value={6} onChange={onChoice} />
        <Dial label="太さ" value={2} onChange={onNumber} />
      </>,
    );
    press(screen.getByRole("spinbutton", { name: "期間" }), "down");
    press(screen.getByRole("spinbutton", { name: "期間" }), "up");
    press(screen.getByRole("spinbutton", { name: "太さ" }), "down");
    expect(onChoice.mock.calls).toEqual([[1], [24]]);
    expect(onNumber).toHaveBeenCalledWith(1);
  });
});

describe("ChoiceDial", () => {
  const options = [
    { value: "avg", label: "平均" },
    { value: "max", label: "最大" },
    { value: "min", label: "最小" },
  ];

  it("押すと次、矢印と縦の動きで選ぶ", async () => {
    const onChange = vi.fn();
    render(<ChoiceDial label="まとめ方" options={options} value="max" onChange={onChange} />);
    const choice = screen.getByRole("spinbutton", { name: "まとめ方" });
    await userEvent.click(choice);
    expect(onChange).toHaveBeenLastCalledWith("min");
    fireEvent.keyDown(choice, { key: "ArrowDown" });
    expect(onChange).toHaveBeenLastCalledWith("avg");
    drag(choice, { from: [0, 100], to: [0, 74] });
    expect(onChange).toHaveBeenLastCalledWith("min");
    expect(onChange).toHaveBeenCalledTimes(3);
  });
});

describe("numbers", () => {
  it("刻みにそろえ、隣の値を越えない範囲を出す", () => {
    expect(snap(0.149, 0.05)).toBe(0.15);
    expect(parseNumber(" ")).toBeNull();
    expect(parseNumber("x")).toBeUndefined();
    expect(betweenNeighbors([null, 10, 20, null], 2, 0, 100)).toEqual({ min: 10, max: 100 });
  });
});
