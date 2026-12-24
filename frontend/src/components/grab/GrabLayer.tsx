/**
 * 運んでいる札の影、下の赤い「片付け」、「選びました」の案内。アプリに 1 つだけ置く（main.tsx）。
 *
 * 【誰が使うか】main.tsx。中身は lib/grab/store.ts の状態で決まり、何もしていないときは何も描かない。
 */
import { createPortal } from "react-dom";

import { disarm, useGrabStore } from "../../lib/grab/store";

export function GrabLayer() {
  const drag = useGrabStore((state) => state.drag);
  const armed = useGrabStore((state) => state.armed);
  const notice = useGrabStore((state) => state.notice);
  const externalBin = useGrabStore((state) => state.externalBin);
  const refused = drag?.hit.type === "refused" ? drag.hit.reason : "";

  return createPortal(
    <>
      {(drag?.removable || externalBin) && (
        <div
          data-grab-bin
          className={`fixed inset-x-0 bottom-0 z-[60] flex h-24 items-center justify-center bg-red-600 text-lg font-bold text-white ${
            drag?.hit.type === "bin" ? "ring-4 ring-inset ring-gray-900" : ""
          }`}
        >
          ここで離すと、片付けます
        </div>
      )}
      {drag && (
        <div
          aria-hidden="true"
          className={`pointer-events-none fixed z-[70] max-w-[70vw] -translate-x-1/2 -translate-y-[70%] -rotate-2 rounded-xl border-2 bg-white px-4 py-2 font-bold shadow-lg ${
            refused ? "border-red-600" : "border-blue-600"
          }`}
          style={{ left: drag.point.x, top: drag.point.y }}
        >
          {drag.payload.label}
          {refused && <div className="text-sm text-red-600">⊘ {refused}</div>}
        </div>
      )}
      <div role="status" className="pointer-events-none fixed inset-x-0 top-2 z-[60] flex justify-center px-2">
        {(armed || notice) && (
          <div data-grab-keep className="pointer-events-auto flex items-center gap-3 rounded-xl border-2 border-blue-600 bg-white px-4 py-2 text-sm shadow-lg">
            <span>{notice || `「${armed?.label}」を選びました。置く所を押してください`}</span>
            <button
              type="button"
              className="rounded border border-gray-300 px-2 py-1"
              onClick={() => (armed ? disarm() : useGrabStore.setState({ notice: "" }))}
            >
              {armed ? "やめる" : "閉じる"}
            </button>
          </div>
        )}
      </div>
    </>,
    document.body,
  );
}
