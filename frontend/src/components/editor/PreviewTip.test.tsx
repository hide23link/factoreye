import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { widgetPreview } from "../../lib/widget-preview";
import { PreviewTip } from "./PreviewTip";

const touchScreen = (value: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: value }));

describe("PreviewTip", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("マウスを合わせると見本の画像と説明が出て、離すと消える", async () => {
    touchScreen(false);
    render(
      <PreviewTip preview={widgetPreview("Gauge")}>
        <button type="button">ゲージ</button>
      </PreviewTip>,
    );
    fireEvent.mouseEnter(screen.getByRole("button").parentElement!);
    expect(await screen.findByRole("img", { name: "ゲージの見本", hidden: true })).toHaveAttribute("src", "/widget-previews/dark/Gauge.jpg");
    fireEvent.mouseLeave(screen.getByRole("button").parentElement!);
    expect(screen.queryByRole("img", { hidden: true })).not.toBeInTheDocument();
  });

  it("指で触る画面では、1 回目のタップは見本だけ。「追加」で実行する", () => {
    touchScreen(true);
    const onClick = vi.fn();
    const onConfirm = vi.fn();
    render(
      <PreviewTip preview={widgetPreview("Gauge")} onConfirm={onConfirm}>
        <button type="button" onClick={onClick}>ゲージ</button>
      </PreviewTip>,
    );
    fireEvent.click(screen.getByRole("button", { name: "ゲージ" }));
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "追加", hidden: true }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("指で触る画面では、同じボタンの 2 回目のタップでも実行する", () => {
    touchScreen(true);
    const onClick = vi.fn();
    render(
      <PreviewTip preview={widgetPreview("Gauge")} onConfirm={vi.fn()}>
        <button type="button" onClick={onClick}>ゲージ</button>
      </PreviewTip>,
    );
    const button = screen.getByRole("button", { name: "ゲージ" });
    fireEvent.mouseDown(button);
    fireEvent.click(button);
    fireEvent.mouseDown(button);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("Esc は見本だけを閉じて、下の画面には伝えない。マウスで押しても閉じる", async () => {
    touchScreen(false);
    const onKeyDown = vi.fn();
    render(
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- 下のダイアログの代わり
      <div onKeyDown={onKeyDown}>
        <PreviewTip preview={widgetPreview("Gauge")}>
          <button type="button">ゲージ</button>
        </PreviewTip>
      </div>,
    );
    const button = screen.getByRole("button", { name: "ゲージ" });
    fireEvent.mouseEnter(button.parentElement!);
    await screen.findByRole("tooltip", { hidden: true });
    fireEvent.keyDown(button, { key: "Escape" });
    expect(screen.queryByRole("tooltip", { hidden: true })).not.toBeInTheDocument();
    expect(onKeyDown).not.toHaveBeenCalled();
    fireEvent.mouseEnter(button.parentElement!);
    await screen.findByRole("tooltip", { hidden: true });
    fireEvent.mouseDown(button);
    expect(screen.queryByRole("tooltip", { hidden: true })).not.toBeInTheDocument();
  });
});
