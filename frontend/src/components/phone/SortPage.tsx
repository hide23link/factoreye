/**
 * 部品の並び替え。⠿ を指で持って上下に動かすか、↑ ↓ を押す。
 * 順番は、ダッシュボードの layoutConfig.phoneOrder に保存する（PC の配置は変えない）。
 *
 * 【誰が使うか】PageView。
 */
import { useRef, useState, type PointerEvent } from "react";

import { widgetsInPhoneOrder } from "../../lib/narrow-layout";
import { useEditorStore } from "../../store/useEditorStore";
import { home } from "./nav";
import { Button, Loading, Say, Screen, Stack } from "./ui";
import { useBoard } from "./useBoard";
import { PHONE_KIND } from "./widget-kinds";
import { widgetName } from "./widget-info";

/** 画面の端まで引きずったら送る幅（px） */
const EDGE = 100;

export function SortPage() {
  const { dashboard, actions, sensors, lines } = useBoard();
  const listRef = useRef<HTMLUListElement>(null);
  // 指で持っている行: どこから、今どこへ、何 px 動かしたか
  const [drag, setDrag] = useState<{ from: number; to: number; dy: number; size: number; startY: number } | null>(null);
  const widgets = widgetsInPhoneOrder(dashboard?.widgets ?? [], dashboard?.layoutConfig);

  const move = async (from: number, to: number) => {
    if (!dashboard || from === to || to < 0 || to >= widgets.length) return;
    const before = widgets.map((w) => w.id);
    const ids = [...before];
    ids.splice(to, 0, ...ids.splice(from, 1));
    if (!(await actions.savePhoneOrder(ids, before))) return;
    useEditorStore.getState().showToast("順番を変えました", { label: "元に戻す", run: () => void actions.undo() });
  };

  const start = (event: PointerEvent<HTMLElement>, from: number) => {
    const row = listRef.current?.children[from] as HTMLElement | undefined;
    if (!row) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDrag({ from, to: from, dy: 0, size: row.offsetHeight + 8, startY: event.pageY });
  };
  const follow = (event: PointerEvent) => {
    if (!drag) return;
    const dy = event.pageY - drag.startY;
    const to = Math.max(0, Math.min(widgets.length - 1, drag.from + Math.round(dy / (drag.size || 1))));
    setDrag({ ...drag, dy, to });
    if (event.clientY > window.innerHeight - EDGE) window.scrollBy(0, 8);
    if (event.clientY < EDGE) window.scrollBy(0, -8);
  };
  const end = () => {
    if (drag) void move(drag.from, drag.to);
    setDrag(null);
  };

  /** 持っている行は指につき、間の行はよける */
  const shift = (index: number): number => {
    if (!drag) return 0;
    if (index === drag.from) return drag.dy;
    if (index > drag.from && index <= drag.to) return -drag.size;
    return index < drag.from && index >= drag.to ? drag.size : 0;
  };

  return (
    <Screen title="順番を並び替える">
      {!dashboard && <Loading />}
      <Say>⠿ を指で持って上下に動かすか、↑ ↓ を押してください。</Say>
      <ul ref={listRef}>
        {widgets.map((widget, index) => {
          const name = widgetName(widget, sensors, lines);
          return (
            <li
              key={widget.id}
              style={drag ? { transform: `translateY(${shift(index)}px)` } : undefined}
              className={`mb-2 flex items-center gap-1.5 rounded-[10px] border bg-white py-1 pr-1.5 ${drag?.from === index ? "relative z-10 border-2 border-blue-600 shadow-lg" : "border-gray-300"}`}
            >
              <span
                aria-hidden="true"
                data-sort-handle
                onPointerDown={(event) => start(event, index)}
                onPointerMove={follow}
                onPointerUp={end}
                onPointerCancel={() => setDrag(null)}
                className="flex h-[52px] w-12 flex-none cursor-grab touch-none select-none items-center justify-center text-2xl text-blue-600"
              >
                ⠿
              </span>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                {name}
                <small className="block text-xs text-gray-500">{PHONE_KIND[widget.type].label.split("（")[0]}</small>
              </span>
              <Button label={`${name}を上へ`} disabled={index === 0} onClick={() => void move(index, index - 1)}>
                ↑
              </Button>
              <Button label={`${name}を下へ`} disabled={index === widgets.length - 1} onClick={() => void move(index, index + 1)}>
                ↓
              </Button>
            </li>
          );
        })}
      </ul>
      <Stack>
        <Button tone="primary" onClick={home}>
          これでよい
        </Button>
      </Stack>
    </Screen>
  );
}
