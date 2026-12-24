/**
 * スマホの画面の部品 1 つ。中身はダッシュボードと同じ部品（WidgetCard）。
 * onOpen があるときは、中身の操作を止めて、全体を 1 つのボタンにする（押すと、その部品の画面へ）。
 *
 * 【誰が使うか】HomeScreen と、部品の画面。
 * 【引数（props）】widget・dashboard = 部品と持ち主、name = ボタンの名前、highlight = 置いたばかりの印。
 */
import { useEffect, useRef } from "react";

import type { DashboardDetail, Widget } from "../../types";
import { WidgetCard } from "../WidgetCard";
import { isHalfWidth, tileHeight } from "./widget-info";

export function WidgetTile({
  widget,
  dashboard,
  name,
  onOpen,
  highlight,
  height = tileHeight(widget),
  wide = !isHalfWidth(widget.type),
}: {
  widget: Widget;
  dashboard: DashboardDetail;
  name: string;
  onOpen?: () => void;
  highlight?: boolean;
  height?: number | string;
  /** 2 列の格子で、横いっぱいにするか */
  wide?: boolean;
}) {
  const body = useRef<HTMLDivElement>(null);
  const tile = useRef<HTMLDivElement>(null);
  const covered = onOpen !== undefined;
  // 上のボタンで覆う間は、中のボタンに指もキーボードも届かないようにする
  useEffect(() => {
    body.current?.toggleAttribute("inert", covered);
  }, [covered]);
  useEffect(() => {
    if (highlight) tile.current?.scrollIntoView?.({ block: "center" });
  }, [highlight]);
  return (
    <div
      ref={tile}
      data-tile={widget.id}
      style={{ height }}
      className={`relative min-w-0 rounded-lg ${wide ? "col-span-2" : ""} ${highlight ? "outline outline-2 outline-blue-600" : ""}`}
    >
      <div ref={body} className="h-full">
        <WidgetCard widget={widget} dashboard={dashboard} plainGraph />
      </div>
      {onOpen && <button type="button" onClick={onOpen} aria-label={`${name}を開く`} className="absolute inset-0 rounded-lg" />}
    </div>
  );
}
