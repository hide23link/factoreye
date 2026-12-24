import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import { useTextPopup } from "./TextPopup";

function Opener({ onDone }: { onDone: (text: string) => void }) {
  const { ask, popup } = useTextPopup();
  return (
    <>
      <button type="button" onClick={() => ask({ label: "名前", value: "旧", point: { x: 0, y: 0 }, onDone })}>開く</button>
      {popup}
    </>
  );
}

describe("TextPopup（StrictMode）", () => {
  it("焦点のあるボタンから開いても閉じず、Enter で確定してボタンに焦点が戻る", () => {
    const onDone = vi.fn();
    render(<StrictMode><Opener onDone={onDone} /></StrictMode>);
    const button = screen.getByRole("button", { name: "開く" });
    act(() => button.focus());
    fireEvent.click(button);
    const input = screen.getByRole("textbox", { name: "名前" });
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "新" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onDone).toHaveBeenCalledExactlyOnceWith("新");
    expect(button).toHaveFocus();
  });
});
