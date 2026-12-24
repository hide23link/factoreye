/**
 * 設定の項目の一覧。パソコンは左のメニューに縦に、スマホは設定画面の上に横の列で出す。
 *
 * 【誰が使うか】App.tsx の SideRail（layout="rail"）と SettingsPage.tsx（layout="strip"）。
 * 【引数（props）】layout=並べ方、isActive=設定画面を見ているか（見ていないときは印を付けない）。
 */
import { useEffect, useRef } from "react";

import { settingsGroups } from "../lib/settings-menu";
import { openSettings, useSettingsTabStore } from "../store/useSettingsTabStore";

const IS_MULTI_TENANT = import.meta.env.VITE_AUTH_MODE === "multi_tenant";

const ON_CLASS = "bg-gray-100 font-bold text-gray-900 shadow-[inset_2px_0_0_rgb(var(--blue-600))]";
const OFF_CLASS = "text-gray-500 hover:bg-gray-100 hover:text-gray-900";

export function SettingsMenu({ layout, isActive = true }: { layout: "rail" | "strip"; isActive?: boolean }) {
  const tab = useSettingsTabStore((state) => state.tab);
  const currentRef = useRef<HTMLButtonElement>(null);
  const isStrip = layout === "strip";

  // スマホの横の列は、選んでいる項目が見える位置まで送る
  useEffect(() => {
    if (isStrip) currentRef.current?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [isStrip, tab]);

  return (
    <div className={isStrip ? "flex items-center gap-1 overflow-x-auto pb-1" : "ml-3 flex flex-col"}>
      {settingsGroups(IS_MULTI_TENANT).map((group) => (
        <div key={group.title} role="group" aria-label={group.title} className={isStrip ? "flex shrink-0 items-center gap-1" : "flex flex-col"}>
          <span className={`px-2.5 text-[11px] font-bold tracking-wider text-gray-500 ${isStrip ? "shrink-0" : "mt-2"}`}>{group.title}</span>
          {group.items.map((item) => {
            const current = isActive && item.value === tab;
            return (
              <button
                key={item.value}
                ref={current ? currentRef : undefined}
                type="button"
                onClick={() => openSettings(item.value)}
                aria-current={current ? "page" : undefined}
                className={`rounded px-2.5 text-left text-[13px] ${isStrip ? "min-h-11 shrink-0 whitespace-nowrap border border-gray-200 text-sm" : "py-1"} ${current ? ON_CLASS : OFF_CLASS}`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
