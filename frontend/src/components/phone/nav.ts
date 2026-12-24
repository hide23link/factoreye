/**
 * スマホの画面の「奥の画面」の積み重ね。下のメニューの 4 画面（useUiStore の view）の上に、押した順に積む。
 *
 * ブラウザの「戻る」と画面の「‹ 戻る」を同じにするため、1 枚積むごとに履歴も 1 つ積む（URL の末尾の #p2 が深さ）。
 * 深さは URL に持つので、期間の保存（useTimeRangeStore が URL を書き換える）をしても失われない。
 *
 * 【誰が使うか】components/phone の各画面（go・back・home）と PhoneApp（今の画面の表示）。
 */
import { useEffect } from "react";
import { flushSync } from "react-dom";
import { create } from "zustand";

import { writeRangeToUrl } from "../../store/useTimeRangeStore";
import type { Page } from "./pages";

export const usePhoneNav = create<{ stack: Page[] }>(() => ({ stack: [] }));

// 保存していない入力がある画面の「戻る」を止める（true を返すと戻らない。確認を出すのは呼ばれた側）
let leaveGuard: (() => boolean) | null = null;

const depthInUrl = () => Number(/^#p(\d+)$/.exec(window.location.hash)?.[1] ?? 0);

function urlOfDepth(depth: number): string {
  const url = new URL(window.location.href);
  url.hash = depth > 0 ? `p${depth}` : "";
  return url.toString();
}

/** 1 つ奥の画面を開く */
export function go(page: Page) {
  const stack = [...usePhoneNav.getState().stack, page];
  window.history.pushState(window.history.state, "", urlOfDepth(stack.length));
  usePhoneNav.setState({ stack });
  window.scrollTo?.(0, 0);
}

export function back() {
  window.history.back();
}

/** 下のメニューの画面まで、まとめて戻る */
export function home() {
  const depth = usePhoneNav.getState().stack.length;
  leaveGuard = null;
  if (depth > 0) window.history.go(-depth);
}

/** 端末の「戻る」は入力欄の外に指が触れないので、先に欄を離れさせて、入力中の値を保存（下書きに反映）する */
function commitActiveInput() {
  if (document.activeElement instanceof HTMLInputElement) flushSync(() => (document.activeElement as HTMLInputElement).blur());
}

function onPopState() {
  const { stack } = usePhoneNav.getState();
  const depth = depthInUrl();
  if (depth < stack.length) {
    commitActiveInput();
    if (leaveGuard?.()) window.history.pushState(window.history.state, "", urlOfDepth(stack.length));
    else {
      usePhoneNav.setState({ stack: stack.slice(0, depth) });
      // 戻った先の URL は前の期間のままなので、書き直す（再読み込みや画面の切り替えで、期間が戻らないように）
      writeRangeToUrl();
    }
    return;
  }
  // グラフの期間の履歴が間に挟まっていた・「進む」を押した: 画面は増やせないので、もう 1 つ戻る
  if (depth > 0) window.history.back();
}

/** 保存していない入力がある画面が、戻る前に確かめる。guard が true を返すと、画面はそのまま */
export function useLeaveGuard(guard: () => boolean) {
  useEffect(() => {
    leaveGuard = guard;
    return () => {
      leaveGuard = null;
    };
  }, [guard]);
}

/** PhoneApp が出ている間だけ、「戻る」を受け取る。開き直したときは、下のメニューの画面から */
export function usePhoneHistory() {
  useEffect(() => {
    usePhoneNav.setState({ stack: [] });
    if (depthInUrl() > 0) window.history.replaceState(window.history.state, "", urlOfDepth(0));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
}
