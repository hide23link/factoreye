/**
 * つかめる札。棚・部品の中の「付いている札」に使う。
 *
 * 【誰が使うか】棚（Tray）と、札を付ける画面すべて。
 * 【引数（props）】useGrabSource の引数（payload・onTap・onRemove・onDragOut・onMove・disabled・touchAction）と、
 * sub=小さい補足、icon=左の絵、attached=置き先に付いている札（指ではどの向きにも引ける。棚の札は横のスクロールを残す）、itemId=並べ替えの番号（insertIndexAt 用）。
 */
import type { ReactNode } from "react";

import { useGrabSource, type GrabSourceOptions } from "../../lib/grab/use-grab-source";

export function Chip({
  sub,
  icon,
  attached = false,
  itemId,
  touchAction = attached ? "none" : "pan-x",
  ...source
}: GrabSourceOptions & { sub?: ReactNode; icon?: ReactNode; attached?: boolean; itemId?: string }) {
  const grab = useGrabSource({ ...source, touchAction });
  return (
    <div
      {...grab.props}
      data-grab-item={itemId}
      className={`inline-flex min-h-[2.625rem] max-w-full shrink-0 cursor-grab items-center gap-2 whitespace-nowrap rounded-xl px-3 text-sm font-semibold ${
        attached ? "border-2 border-blue-600 bg-blue-50" : "border border-gray-300 bg-white"
      } ${grab.isArmed ? "outline outline-4 outline-blue-600" : ""} ${grab.isDragging ? "opacity-40" : ""} ${
        source.disabled ? "cursor-default opacity-50" : ""
      }`}
    >
      {icon}
      <span className="truncate">{source.payload.label}</span>
      {sub && <span className="text-xs font-normal text-gray-500">{sub}</span>}
    </div>
  );
}
