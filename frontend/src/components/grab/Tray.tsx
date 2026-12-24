/**
 * 画面の下の「棚」。部品・札・数字を、横に流れる行に並べる。
 *
 * 【誰が使うか】各画面。使い方: <Tray><TrayRow title="部品"><Chip … /></TrayRow></Tray>
 * スマホでは、下のメニュー（高さ 3.5rem）に隠れないように、その上に止める。
 * 棚は、置き先の探索の「底」になる（棚の後ろにある置き先には置かない）。
 */
import { useEffect, useRef, type ReactNode } from "react";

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
  const row = useRef<HTMLDivElement>(null);
  // ふつうのマウスのホイール（縦だけ）でも、行を横に送れるようにする。端まで来たら、画面のスクロールに任せる
  useEffect(() => {
    const element = row.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (event.deltaX !== 0 || event.ctrlKey) return;
      const before = element.scrollLeft;
      element.scrollLeft += event.deltaY;
      if (element.scrollLeft !== before) event.preventDefault();
    };
    // React の onWheel は preventDefault が効かない（passive）ので、要素に直接付ける
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);
  return (
    <div ref={row} role="group" aria-label={title} className="flex min-w-0 items-center gap-2 overflow-x-auto px-3 py-1 [@media(max-height:820px)]:py-0.5">
      <span className="w-12 shrink-0 text-xs font-bold text-gray-500">{title}</span>
      {children}
    </div>
  );
}
