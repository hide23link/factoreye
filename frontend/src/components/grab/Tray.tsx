/**
 * 画面の下の「棚」。部品・札・数字を、横に流れる行に並べる。
 *
 * 【誰が使うか】各画面。使い方: <Tray><TrayRow title="部品"><Chip … /></TrayRow></Tray>
 * スマホでは、下のメニュー（高さ 3.5rem）に隠れないように、その上に止める。
 * 棚は、置き先の探索の「底」になる（棚の後ろにある置き先には置かない）。
 */
import type { ReactNode } from "react";

export function Tray({ label = "棚", children }: { label?: string; children: ReactNode }) {
  return (
    <section
      aria-label={label}
      data-grab-tray
      className="sticky bottom-0 z-30 max-sm:bottom-14 grid grid-cols-1 gap-1 border-t border-gray-300 bg-gray-100 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5"
    >
      {children}
    </section>
  );
}

export function TrayRow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="flex min-w-0 items-center gap-2 overflow-x-auto px-3 py-1">
      <span className="w-12 shrink-0 text-xs font-bold text-gray-500">{title}</span>
      {children}
    </div>
  );
}
