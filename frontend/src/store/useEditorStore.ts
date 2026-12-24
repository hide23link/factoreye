/**
 * ダッシュボードの編集画面の状態。
 * 編集中か、選んでいるウィジェット、センサーの一覧（窓）、元に戻すための履歴、画面下の通知。
 * 運んでいる札は lib/grab/store が持つ。
 *
 * ウィジェットの枠・下の棚・一覧の窓・格子が、離れた場所から同じ状態を読み書きするため、zustand に置く。
 * ダッシュボードを離れたら reset() で空に戻す（別のダッシュボードの履歴で「元に戻す」が働かないように）。
 *
 * 【誰が使うか】DashboardView、WidgetCard、EditorShelf、DashboardTray、useWidgetActions。
 */
import { create } from "zustand";

import {
  loadWindowPosition,
  loadWindowSize,
  saveWindowPosition,
  saveWindowSize,
  type WindowPosition,
  type WindowSize,
} from "../lib/window-position";
import type { Widget } from "../types";

export interface EditorToast {
  id: number;
  message: string;
  /** 通知につける操作（例: 元に戻す） */
  action?: { label: string; run: () => void };
}

/** 元に戻す 1 回分: 操作の前のウィジェット一覧か、スマホで並べ替える前の順番 */
export type HistoryEntry = Widget[] | { phoneOrder: string[] };

/** 元に戻せる回数の上限 */
const HISTORY_LIMIT = 50;

interface EditorState {
  editing: boolean;
  selectedWidgetId: string | null;
  // センサーの一覧（下の棚の「一覧」で開く、動かせる窓）。キャンバスの上に重ねて出す
  shelfOpen: boolean;
  // 一覧の窓の位置。null は既定の場所（左上に固定）。保存は localStorage
  shelfPos: WindowPosition | null;
  // 一覧の窓の大きさ。null は既定。位置を持つ窓にだけある（位置を null に戻すと、大きさも null になる）。保存は localStorage
  shelfSize: WindowSize | null;
  // 見出しのダッシュボード名の入力欄に、フォーカスを移す（新しく作った直後に、名前をすぐ付けられるように）
  focusName: boolean;
  history: HistoryEntry[];
  toast: EditorToast | null;
  startEditing: (options?: { focusName?: boolean }) => void;
  clearFocusName: () => void;
  stopEditing: () => void;
  /** 部品を選ぶ（下の棚が、その部品の札と数字になる） */
  select: (id: string | null) => void;
  setShelfOpen: (open: boolean) => void;
  /** 一覧の窓の位置を変える。persist=false は移動の途中（保存は、動かし終えたときに 1 回） */
  setShelfPos: (pos: WindowPosition | null, options?: { persist?: boolean }) => void;
  setShelfSize: (size: WindowSize | null, options?: { persist?: boolean }) => void;
  /** 操作の直前の状態を記録する */
  pushHistory: (entry: HistoryEntry) => void;
  /** 一番新しい記録を取り出す（無ければ null） */
  popHistory: () => HistoryEntry | null;
  /** 指定した記録だけを捨てる（失敗した操作の記録を消す。その間に別の記録が積まれていても、巻き込まない） */
  discardHistory: (entry: HistoryEntry) => void;
  showToast: (message: string, action?: EditorToast["action"]) => void;
  clearToast: () => void;
  reset: () => void;
}

let nextToastId = 1;

/** 保存した窓の位置と大きさを読む。大きさは位置を持つ窓にだけあるので、位置を復元できなければ大きさも使わない */
function loadShelfBox(): { pos: WindowPosition | null; size: WindowSize | null } {
  if (typeof window === "undefined") return { pos: null, size: null };
  const pos = loadWindowPosition("shelf", window.innerWidth, window.innerHeight);
  return { pos, size: pos ? loadWindowSize("shelf") : null };
}

const CLOSED = { selectedWidgetId: null, shelfOpen: false, history: [], toast: null } as const;

export const useEditorStore = create<EditorState>((set, get) => ({
  editing: false,
  ...CLOSED,
  history: [],
  shelfPos: null,
  shelfSize: null,
  focusName: false,
  startEditing: (options) => {
    // 前回動かした一覧の窓の位置と大きさを復元する（保存が無い・いまの画面の外なら、既定の場所・大きさ）
    const shelfWindow = loadShelfBox();
    set({
      editing: true,
      selectedWidgetId: null,
      shelfOpen: false,
      shelfPos: shelfWindow.pos,
      shelfSize: shelfWindow.size,
      focusName: options?.focusName === true,
    });
  },
  clearFocusName: () => set({ focusName: false }),
  stopEditing: () => set({ editing: false, ...CLOSED, history: [] }),
  select: (id) => set(id === null ? { selectedWidgetId: null } : { selectedWidgetId: id, focusName: false }),
  setShelfOpen: (open) => set({ shelfOpen: open }),
  // 位置を null（既定の場所）に戻すときは、大きさも一緒に既定へ戻す
  setShelfPos: (pos, options) => {
    set(pos === null ? { shelfPos: null, shelfSize: null } : { shelfPos: pos });
    if (options?.persist === false) return;
    saveWindowPosition("shelf", pos);
    if (pos === null) saveWindowSize("shelf", null);
  },
  setShelfSize: (size, options) => {
    set({ shelfSize: size });
    if (options?.persist !== false) saveWindowSize("shelf", size);
  },
  pushHistory: (snapshot) => set((s) => ({ history: [...s.history, snapshot].slice(-HISTORY_LIMIT) })),
  popHistory: () => {
    const { history } = get();
    if (history.length === 0) return null;
    set({ history: history.slice(0, -1) });
    return history[history.length - 1];
  },
  discardHistory: (snapshot) => set((s) => ({ history: s.history.filter((h) => h !== snapshot) })),
  showToast: (message, action) => set({ toast: { id: nextToastId++, message, action } }),
  clearToast: () => set({ toast: null }),
  reset: () => set({ editing: false, ...CLOSED, history: [], shelfPos: null, shelfSize: null, focusName: false }),
}));
