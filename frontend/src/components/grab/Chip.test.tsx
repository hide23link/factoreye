import { act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { insertIndexAt, type DropInfo, type Payload } from "../../lib/grab/targets";
import { useDropTarget } from "../../lib/grab/use-drop-target";
import { useGrabSource } from "../../lib/grab/use-grab-source";
import { drag, pointAt, resetGrab, setBox } from "../../test/grab";
import { render, screen } from "../../test/test-utils";
import { Chip } from "./Chip";
import { GrabLayer } from "./GrabLayer";
import { Tray, TrayRow } from "./Tray";

const sensor: Payload = { kind: "sensor", id: "s1", label: "炉の温度" };

function Target({ name, onDrop, refuse }: { name: string; onDrop: (payload: Payload, info: DropInfo) => void; refuse?: string }) {
  const drop = useDropTarget({ accepts: (payload) => payload.kind === "sensor" && (refuse ?? true), onDrop });
  return (
    <div {...drop.props} data-testid={name} data-state={drop.state}>
      {name}
    </div>
  );
}

function setup(chip: Partial<Parameters<typeof Chip>[0]> = {}, refuse?: string) {
  const onDrop = vi.fn();
  render(
    <>
      <Target name="部品" onDrop={onDrop} refuse={refuse} />
      <Tray>
        <TrayRow title="センサー">
          <Chip payload={sensor} {...chip} />
        </TrayRow>
      </Tray>
      <GrabLayer />
    </>,
  );
  return { onDrop, chip: screen.getByRole("button", { name: "炉の温度" }), target: screen.getByTestId("部品") };
}

/** 押して、動かしたまま（離さない） */
function lift(element: Element, to: { x: number; y: number }, from = { x: 0, y: 0 }) {
  fireEvent.pointerDown(element, { pointerId: 1, button: 0, clientX: from.x, clientY: from.y });
  fireEvent.pointerMove(window, { pointerId: 1, clientX: to.x, clientY: to.y });
}

afterEach(() => {
  act(resetGrab);
  vi.useRealTimers();
});

describe("Chip を運ぶ", () => {
  it("置き先へ運ぶと置ける。運んでいる間は強調し、札の影を出す", () => {
    const { onDrop, chip, target } = setup();
    pointAt(target);
    lift(chip, { x: 50, y: 60 });
    expect(target).toHaveAttribute("data-state", "over");
    expect(screen.getAllByText("炉の温度")).toHaveLength(2);

    fireEvent.pointerUp(window, { pointerId: 1, clientX: 50, clientY: 60 });
    expect(onDrop).toHaveBeenCalledWith(sensor, expect.objectContaining({ point: { x: 50, y: 60 } }));
    expect(target).toHaveAttribute("data-state", "idle");
    expect(screen.getAllByText("炉の温度")).toHaveLength(1);
  });

  it("Escape で中止すると、置かれない", () => {
    const { onDrop, chip, target } = setup();
    pointAt(target);
    lift(chip, { x: 50, y: 60 });
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 50, clientY: 60 });
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("置けない置き先では理由を出し、置かない", () => {
    const { onDrop, chip, target } = setup({}, "この部品には付けられません");
    pointAt(target);
    lift(chip, { x: 50, y: 60 });
    expect(target).toHaveAttribute("data-state", "refused");
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 50, clientY: 60 });
    expect(onDrop).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("この部品には付けられません");
  });

  it("下の片付けで離すと onRemove", () => {
    const onRemove = vi.fn();
    const onDragOut = vi.fn();
    const { chip } = setup({ onRemove, onDragOut });
    pointAt(null);
    lift(chip, { x: 50, y: 60 });
    pointAt(screen.getByText("ここで離すと、片付けます"));
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 50, clientY: 700 });
    expect(onRemove).toHaveBeenCalledOnce();
    expect(onDragOut).not.toHaveBeenCalled();
  });

  it("何も無い所で離すと onDragOut。棚の上なら何もしない", () => {
    const onDragOut = vi.fn();
    const { chip } = setup({ onDragOut });
    drag(chip, { to: [50, 60], over: chip });
    expect(onDragOut).not.toHaveBeenCalled();
    drag(chip, { to: [50, 60] });
    expect(onDragOut).toHaveBeenCalledOnce();
  });

  it("少し動いただけなら、押したことになる", async () => {
    const onTap = vi.fn();
    const { chip } = setup({ onTap });
    drag(chip, { to: [3, 3] });
    await userEvent.click(chip);
    expect(onTap).toHaveBeenCalled();
  });

  it("端に少し留まると、自動でスクロールする", () => {
    vi.useFakeTimers();
    const { chip } = setup();
    const page = document.documentElement;
    Object.defineProperty(document, "scrollingElement", { value: page, configurable: true });
    pointAt(null);
    lift(chip, { x: 100, y: 5 }, { x: 0, y: 200 });
    page.scrollTop = 500;
    act(() => void vi.advanceTimersByTime(200));
    expect(page.scrollTop).toBe(500);
    act(() => void vi.advanceTimersByTime(400));
    expect(page.scrollTop).toBeLessThan(500);
    fireEvent.pointerCancel(window, { pointerId: 1 });
  });
});

describe("Chip を押して選ぶ → 押して置く", () => {
  beforeEach(() => pointAt(null));

  it("札を押してから置き先を押すと置ける", async () => {
    const { onDrop, chip, target } = setup();
    await userEvent.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("status")).toHaveTextContent("「炉の温度」を選びました");
    expect(target).toHaveAttribute("data-state", "can");

    await userEvent.click(target);
    expect(onDrop).toHaveBeenCalledOnce();
    expect(chip).not.toHaveAttribute("aria-pressed");
  });

  it("キーボードだけで置ける", async () => {
    const { onDrop, chip, target } = setup();
    chip.focus();
    await userEvent.keyboard(" ");
    expect(target).toHaveAttribute("tabindex", "0");
    act(() => target.focus());
    await userEvent.keyboard("{Enter}");
    expect(onDrop).toHaveBeenCalledOnce();
  });

  it("Escape や別の所を押すと、やめる", async () => {
    const { chip } = setup();
    await userEvent.click(chip);
    await userEvent.keyboard("{Escape}");
    expect(chip).not.toHaveAttribute("aria-pressed");
    await userEvent.click(chip);
    await userEvent.click(document.body);
    expect(chip).not.toHaveAttribute("aria-pressed");
  });
});

describe("キーボードの片付けと並べ替え・入れ子", () => {
  it("Delete で onRemove、矢印で onMove", async () => {
    const onRemove = vi.fn();
    const onMove = vi.fn();
    const { chip } = setup({ onRemove, onMove });
    chip.focus();
    await userEvent.keyboard("{Delete}{ArrowLeft}{ArrowRight}");
    expect(onRemove).toHaveBeenCalledOnce();
    expect(onMove.mock.calls).toEqual([[-1], [1]]);
  });

  it("札の中の札を動かしたり押したりすると、内側だけが反応する", async () => {
    const outerTap = vi.fn();
    const dropped = vi.fn();
    function Card() {
      const grab = useGrabSource({ payload: { kind: "card", id: "c1", label: "部品の帯" }, onTap: outerTap });
      return (
        <div {...grab.props}>
          <Chip payload={sensor} />
        </div>
      );
    }
    render(
      <>
        <Target name="先" onDrop={dropped} />
        <Card />
      </>,
    );
    const inner = screen.getByText("炉の温度").parentElement!;
    drag(inner, { to: [40, 40], over: screen.getByTestId("先") });
    expect(dropped).toHaveBeenCalledWith(sensor, expect.anything());
    await userEvent.click(inner);
    expect(outerTap).not.toHaveBeenCalled();
  });

  it("insertIndexAt は、指の位置の前にある並びの数を返す（運んでいる本人は数えない）", () => {
    const list = document.createElement("div");
    for (const [index, id] of ["a", "b", "c"].entries()) {
      const item = list.appendChild(document.createElement("div"));
      item.setAttribute("data-grab-item", id);
      setBox(item, { left: index * 100, width: 100, height: 40 });
    }
    expect(insertIndexAt(list, { x: 10, y: 10 })).toBe(0);
    expect(insertIndexAt(list, { x: 160, y: 10 })).toBe(2);
    expect(insertIndexAt(list, { x: 160, y: 10 }, "a")).toBe(1);
    expect(insertIndexAt(list, { x: 900, y: 10 })).toBe(3);
  });
});
