/**
 * 「置き先」の一覧と、指の下の置き先を探す処理。
 *
 * 流れ: useDropTarget が registerTarget で登録し、要素に data-drop-id を付ける。
 * 指の下の要素から外側へたどり、札を受け取る最初の置き先を返す。棚（data-grab-tray）より後ろは見ない。
 *
 * 【誰が使うか】lib/grab の hook と store。insertIndexAt は、並べ替えをする画面も使う。
 */
import type { Point } from "./pointer";

/** 運ぶ札の中身。kind で置き先が受け取るかを決める（例: {kind: "sensor", id: "s1", label: "炉の温度"}） */
export interface Payload {
  kind: string;
  id: string;
  label: string;
}

/** 置いた場所。point は指の位置、rect は置き先の枠（配置図などで、枠内の位置を出す） */
export interface DropInfo {
  point: Point;
  rect: DOMRect;
}

/** true=置ける、false=関係ない、文字列=置けない（その理由を見せる） */
export type Verdict = boolean | string;

export interface DropTarget {
  accepts: (payload: Payload) => Verdict;
  onDrop: (payload: Payload, info: DropInfo) => void;
}

export type Hit =
  | { type: "target"; id: string; element: Element }
  | { type: "refused"; id: string; reason: string }
  | { type: "bin" }
  | { type: "tray" }
  | { type: "none" };

const targets = new Map<string, DropTarget>();

export function registerTarget(id: string, target: DropTarget): () => void {
  targets.set(id, target);
  return () => void targets.delete(id);
}

export function findTarget(elements: Element[], payload: Payload): Hit {
  let refused: Hit | null = null;
  for (const element of elements) {
    if (element.closest("[data-grab-bin]")) return { type: "bin" };
    for (let node = element.closest("[data-drop-id]"); node; node = node.parentElement?.closest("[data-drop-id]") ?? null) {
      const id = node.getAttribute("data-drop-id") ?? "";
      const verdict = targets.get(id)?.accepts(payload) ?? false;
      if (verdict === true) return { type: "target", id, element: node };
      if (typeof verdict === "string") refused ??= { type: "refused", id, reason: verdict };
    }
    if (element.closest("[data-grab-tray]")) return refused ?? { type: "tray" };
    // 小窓（data-grab-floor）の後ろの画面には置かない
    if (element.closest("[data-grab-floor]")) return refused ?? { type: "none" };
  }
  return refused ?? { type: "none" };
}

/** 指の位置にある要素（上から順）。jsdom には無いので、テストは差し替える */
export function elementsAt(point: Point): Element[] {
  return document.elementsFromPoint?.(point.x, point.y) ?? [];
}

export function dropOn(id: string, element: Element, payload: Payload, point: Point): void {
  targets.get(id)?.onDrop(payload, { point, rect: element.getBoundingClientRect() });
}

/**
 * 並びの中の、何番目に入れるか。container の直接の子のうち data-grab-item を持つものを数える。
 * movingId（data-grab-item の値）は、運んでいる本人なので数えない。
 */
export function insertIndexAt(container: Element, point: Point, movingId?: string): number {
  const items = Array.from(container.querySelectorAll(":scope > [data-grab-item]")).filter(
    (item) => item.getAttribute("data-grab-item") !== movingId,
  );
  const index = items.findIndex((item) => {
    const box = item.getBoundingClientRect();
    return point.y < box.top || (point.y < box.bottom && point.x < box.left + box.width / 2);
  });
  return index === -1 ? items.length : index;
}
