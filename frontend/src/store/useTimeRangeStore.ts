/**
 * ダッシュボードのグラフの表示時間範囲（Zustand）。
 *
 * - 範囲はダッシュボードに 1 つ。SensorGraph と MultiSensorComparison は、この範囲に従う
 * - 範囲は URL（?range=1h / ?from=…&to=…）に反映する。リンクで同じ表示を開ける
 * - 利用者が範囲を変える操作（グラフのドラッグ・ホイール・ダブルクリック・時刻の軸のドラッグ、上部の期間のボタン・＋ － ◀ ▶・今など）は、
 *   ブラウザの履歴に 1 つ積む（pushRange）。「戻る」で 1 つ前の範囲に戻れる（followBrowserBack が URL から範囲を読み直す）
 * - 範囲を書いた履歴には、どのダッシュボードのものかの印（history.state）を付ける。ダッシュボードを出て別の画面へ移った後に
 *   「戻る」を押すと、その印のダッシュボードへ帰る（画面の切り替えは URL を変えないので、印が無いと「戻る」が空振りするため）
 * - 範囲はダッシュボードの設定（サーバー側）には保存しないが、最後に見ていた「直近」の範囲は
 *   この端末の localStorage に残す（固定の期間は残さない）。次に開いたとき、URL に指定が無ければそれを使う
 *   （毎回「直近 1 時間」に戻ると不便、という利用者の要望のため）
 *
 * 【誰が使うか】DashboardView、TimeRangeControls、グラフ系の2つのウィジェット。
 */
import { create } from "zustand";

import type { GraphPeriod } from "../lib/graph-period";
import { DEFAULT_RANGE, fromSearchParams, toSearchParams, type TimeRange } from "../lib/timeRange";

// localStorage に保存するときの鍵の名前
const TIME_RANGE_KEY = "factoreye_time_range";

interface TimeRangeState {
  range: TimeRange;
  /**
   * 上の帯の操作で決めた期間（画面表示の操作バー・帯のドラッグ・「戻る」「進む」も同じ扱い）。
   * 「時間を他のグラフと同期しない」グラフは、この期間に合わせる（同期するグラフの操作につられて動かないように）。
   */
  barRange: TimeRange;
  /**
   * このダッシュボードを開いてから、全体の期間を操作した回数（上の帯の操作と、同期するグラフの操作）。
   * 1 以上の間、同期するグラフなどは、設定の「表示期間の既定」を使わず全体の期間に合わせる。開き直すと 0 に戻る。
   */
  globalOperations: number;
  /** 同じく、上の帯の操作だけの回数。同期しないグラフは、これが増えたら自分だけの期間を捨てる */
  barOperations: number;
  /** 今の barRange を決めた帯の操作の番号。履歴にも書き、「戻る」「進む」で帯の操作が変わったかを見分ける */
  barSeq: number;
  /** 同期しないグラフの「そのグラフだけの期間」（ウィジェット ID ごと）。画面の作り直し・表・CSV でも同じ期間を使う。key は決めたときの ownPeriodKey */
  ownPeriods: Record<string, { period: GraphPeriod; key: string }>;
  /** そのグラフだけの期間を覚える（null は消す） */
  setOwnPeriod: (widgetId: string, own: { period: GraphPeriod; key: string } | null) => void;
  /**
   * 「表示期間の既定」(rangeHours) を保存したウィジェット（ID ごと）。at・barAt = 保存したときの操作の回数、count = 保存した回数。
   * 保存した直後のウィジェットは、全体の期間を操作したあとでも、新しい既定を使う（次に全体を操作するまで）。
   */
  savedDefaults: Record<string, { at: number; barAt: number; count: number }>;
  /** 「表示期間の既定」を保存したことを覚える */
  noteDefaultSaved: (widgetId: string) => void;
  /**
   * 同期するグラフの操作（◀ ▶・期間の選択・ドラッグ・ホイール）で、全体の期間を変える。
   * how = "push" は履歴を 1 つ積む。"wheel" は回し始めだけ積み、続けて回している間は書き換える。
   */
  syncRange: (range: TimeRange, how: "push" | "wheel") => void;
  /** 範囲を変える。URL と localStorage も同じ内容に書き換える（URL の履歴は増やさない） */
  setRange: (range: TimeRange) => void;
  /** 範囲を変え、ブラウザの履歴に 1 つ積む（「戻る」で今の範囲に戻れる）。拡大・移動の操作で使う */
  pushRange: (range: TimeRange) => void;
}

function isValidTimeRange(value: unknown): value is TimeRange {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  if (v.mode === "relative") return typeof v.durationMs === "number" && v.durationMs > 0;
  if (v.mode === "absolute") {
    return typeof v.from === "number" && typeof v.to === "number" && v.to > v.from;
  }
  return false;
}

/** 最後に見ていた範囲を localStorage から読む。保存が無い・壊れている・使えない環境では null */
function readStoredRange(): TimeRange | null {
  try {
    const raw = localStorage.getItem(TIME_RANGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // 以前の版が保存した固定の期間は使わない（開くと過去の日時のままになるため）
    return isValidTimeRange(parsed) && parsed.mode === "relative" ? parsed : null;
  } catch {
    return null;
  }
}

/** 範囲を localStorage に保存する（使えない環境では無視） */
function writeStoredRange(range: TimeRange) {
  try {
    localStorage.setItem(TIME_RANGE_KEY, JSON.stringify(range));
  } catch {
    // noop
  }
}

// このタブで URL に書いた範囲（sessionStorage は、同じタブの再読み込みでは残り、新しいタブ・ホーム画面のショートカットでは空）
const SESSION_URL_KEY = "factoreye.timeRange.url";

/** URL のクエリのうち、範囲の部分だけを文字にする（比べるため） */
function rangeQueryOf(search: string): string {
  const params = new URLSearchParams(search);
  return ["range", "from", "to"].map((key) => `${key}=${params.get(key) ?? ""}`).join("&");
}

/** このタブで URL に書いた範囲として覚える（再読み込みのとき、固定の期間を使ってよいかの判定に使う） */
function rememberUrlRange(search: string) {
  try {
    sessionStorage.setItem(SESSION_URL_KEY, rangeQueryOf(search));
  } catch {
    // 覚えられなくても、URL の書き換えはできている
  }
}

/** 履歴の印の鍵。値は、その履歴を書いたダッシュボードの ID */
const DASHBOARD_MARK = "factoreyeDashboard";

// 今開いているダッシュボードの ID（開いていなければ null）。書く履歴の印に使う
let openDashboardId: string | null = null;

/** 書く履歴に付ける印と、帯の期間（ダッシュボードを開いていなければ印なし） */
function historyMark(): Record<string, unknown> | null {
  if (openDashboardId === null) return null;
  const { barRange, barSeq } = useTimeRangeStore.getState();
  return { [DASHBOARD_MARK]: openDashboardId, barRange, barSeq };
}

/** 履歴に書いた帯の期間を読む。無い・壊れているときは null */
function barOfHistory(state: unknown): { barRange: TimeRange; barSeq: number } | null {
  if (typeof state !== "object" || state === null) return null;
  const { barRange, barSeq } = state as Record<string, unknown>;
  return isValidTimeRange(barRange) && typeof barSeq === "number" ? { barRange, barSeq } : null;
}

// 帯の操作の番号。再読み込み前の履歴と重ならないように、時刻から始める
let lastBarSeq = Date.now();
const nextBarSeq = () => ++lastBarSeq;

/** 履歴の印から、ダッシュボードの ID を読む。印の無い履歴（ほかの画面・アプリの外）は null */
function dashboardOfMark(state: unknown): string | null {
  if (typeof state !== "object" || state === null) return null;
  const id = (state as Record<string, unknown>)[DASHBOARD_MARK];
  return typeof id === "string" ? id : null;
}

/**
 * 範囲の部分だけを、URL のクエリに書き換える（ほかのクエリは残す）。
 * history = "replace" は今の履歴を書き換え、"push" は履歴を 1 つ積む（「戻る」で前の範囲に戻れる）
 */
function writeUrl(range: TimeRange, history: "replace" | "push" = "replace") {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("range");
    url.searchParams.delete("from");
    url.searchParams.delete("to");
    toSearchParams(range).forEach((value, key) => url.searchParams.set(key, value));
    // 同じ範囲のまま（拡大の上限に当たったなど）は、履歴を積まない（「戻る」を押しても画面が変わらない履歴になるため）
    // 帯の期間が変わるときは、URL が同じでも積む（「戻る」で、帯の操作の前に帰れるように）
    const mark = historyMark();
    const barChanged = mark !== null && JSON.stringify(barOfHistory(window.history.state)?.barRange) !== JSON.stringify(mark.barRange);
    if (history === "push" && (url.toString() !== window.location.href || barChanged)) window.history.pushState(mark, "", url.toString());
    else window.history.replaceState(mark, "", url.toString());
    rememberUrlRange(url.search);
  } catch {
    // URL を書き換えられない環境（プレビューなど）では、画面の状態だけを使う
  }
}

/** URL から範囲の部分と印を消す（画面を離れるとき。今の履歴は、ダッシュボードではない画面のものになる） */
function clearUrl() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("range");
    url.searchParams.delete("from");
    url.searchParams.delete("to");
    window.history.replaceState(null, "", url.toString());
  } catch {
    // 上と同じく、書けなくても画面の動作には影響させない
  }
}

/** 今の範囲を、今の履歴の URL に書き直す（スマホの画面で、前の画面の履歴へ戻ったとき） */
export function writeRangeToUrl() {
  writeUrl(useTimeRangeStore.getState().range, "replace");
}

/** 範囲を画面の状態・URL・localStorage に書く（setRange と pushRange の共通） */
function applyRange(
  set: (update: (state: TimeRangeState) => Partial<TimeRangeState>) => void,
  range: TimeRange,
  history: "replace" | "push",
  fromBar = true,
) {
  // 別の操作が入ったら、次のホイールは新しい履歴にする（その操作の履歴を書き換えないように）
  lastWheelAt = 0;
  set((state) => ({
    range,
    globalOperations: state.globalOperations + 1,
    ...(fromBar ? { barRange: range, barSeq: nextBarSeq(), barOperations: state.barOperations + 1 } : {}),
  }));
  writeUrl(range, history);
  // 保存するのは「直近」の範囲だけ。固定の期間（開始〜終了の日時）を残すと、次に開いたとき
  // 過去の日時のままデータが無く、グラフが空になる
  if (range.mode === "relative") writeStoredRange(range);
}

// ホイールを続けて回したときは、履歴を 1 つにまとめる（1 目盛りごとに積むと、「戻る」を何回も押すことになるため）
const WHEEL_MERGE_MS = 800;
let lastWheelAt = 0;

export const useTimeRangeStore = create<TimeRangeState>()((set) => ({
  range: DEFAULT_RANGE,
  barRange: DEFAULT_RANGE,
  globalOperations: 0,
  barOperations: 0,
  savedDefaults: {},
  syncRange: (range, how) => {
    const now = Date.now();
    const merge = how === "wheel" && now - lastWheelAt <= WHEEL_MERGE_MS;
    applyRange(set, range, merge ? "replace" : "push", false);
    if (how === "wheel") lastWheelAt = now;
  },
  barSeq: 0,
  ownPeriods: {},
  setOwnPeriod: (widgetId, own) =>
    set((state) => {
      const ownPeriods = { ...state.ownPeriods };
      if (own) ownPeriods[widgetId] = own;
      else delete ownPeriods[widgetId];
      return { ownPeriods };
    }),
  noteDefaultSaved: (widgetId) =>
    set((state) => ({
      savedDefaults: {
        ...state.savedDefaults,
        [widgetId]: { at: state.globalOperations, barAt: state.barOperations, count: (state.savedDefaults[widgetId]?.count ?? 0) + 1 },
      },
    })),
  setRange: (range) => applyRange(set, range, "replace"),
  pushRange: (range) => applyRange(set, range, "push"),
}));

/** URL の範囲を読む（無ければ、この端末で最後に見ていた直近の範囲、それも無ければ既定） */
function rangeInUrl(): TimeRange {
  return fromSearchParams(window.location.search) ?? readStoredRange() ?? DEFAULT_RANGE;
}

/**
 * ブラウザの「戻る」「進む」で、履歴の範囲を画面に戻す。アプリの画面の一番外側（App）で、ずっと登録しておく。
 * - 開いているダッシュボードの履歴なら、URL の範囲を読み直す
 * - ダッシュボードの外（設定など）や、別のダッシュボードを見ているときに、ダッシュボードの履歴に戻ったら、
 *   openDashboard でそのダッシュボードを開く（範囲は、開くときに URL から読む）
 * - 印の無い履歴は、何もしない。ただしダッシュボードを見ているときは、今の範囲をその履歴に書き直す（「進む」で URL の範囲が消えないように）
 * 戻り値は、登録を外す関数。
 */
export function followBrowserBack(openDashboard: (dashboardId: string) => void): () => void {
  const onPopState = (event: PopStateEvent) => {
    const dashboardId = dashboardOfMark(event.state);
    if (dashboardId === null) {
      // ダッシュボードを見ているまま、印の無い履歴（出たときに積んだもの）へ「進む」で来たときは、今の範囲を書き直す（URL から範囲が消えないように）
      if (openDashboardId !== null) writeUrl(useTimeRangeStore.getState().range, "replace");
      return;
    }
    // このタブで書いた範囲なので、開くとき（initTimeRangeFromUrl）に固定の期間も使ってよい
    rememberUrlRange(window.location.search);
    if (dashboardId !== openDashboardId) {
      openDashboard(dashboardId);
      return;
    }
    lastWheelAt = 0;
    useTimeRangeStore.setState((state) => {
      const range = rangeInUrl();
      const bar = barOfHistory(event.state);
      // 帯の操作が同じ履歴どうし（同期するグラフの操作）なら、同期しないグラフは動かさない
      if (bar && bar.barSeq === state.barSeq) return { range, globalOperations: state.globalOperations + 1 };
      return {
        range,
        barRange: bar?.barRange ?? range,
        barSeq: bar?.barSeq ?? nextBarSeq(),
        globalOperations: state.globalOperations + 1,
        barOperations: state.barOperations + 1,
      };
    });
  };
  window.addEventListener("popstate", onPopState);
  return () => window.removeEventListener("popstate", onPopState);
}

// タブで別のダッシュボードへ移るとき、今の範囲（固定の期間も含む）と帯の期間を次の画面へ引き継ぐための控え
let carried: { range: TimeRange; barRange: TimeRange; barSeq: number } | null = null;

/**
 * タブ・左の一覧で、別のダッシュボードへ移る直前に呼ぶ: 今の範囲を、次に開くダッシュボードでもそのまま使う。
 * あわせて、ブラウザの履歴を 1 つ積む（「戻る」1 回で前のダッシュボードへ帰れるように。leaveDashboardInHistory）。
 * （移ると画面が作り直され、閉じる側の resetTimeRange が URL の範囲を消すため、ここで控えておく）
 * 控えは、次の画面を開いた後に消す。すぐに消さないのは、開発時の StrictMode が「開く→閉じる→開く」と 2 回開くため
 */
export function keepTimeRangeForNextDashboard() {
  const { range, barRange, barSeq } = useTimeRangeStore.getState();
  carried = { range, barRange, barSeq };
  // 今のダッシュボードの履歴を残し、次のダッシュボード用の履歴を 1 つ積む（「戻る」1 回で、出る直前の範囲の前のダッシュボードへ帰るため）
  leaveDashboardInHistory();
  setTimeout(() => {
    carried = null;
  }, 0);
}

/**
 * ダッシュボードを開くとき: タブから移ったときは、前の画面の範囲をそのまま使う。
 * それ以外は、URL に範囲があればそれを使う。
 * ただし固定の期間（開始〜終了）は、このタブで書いたもの（再読み込み）だけを使う。ホーム画面のショートカットや
 * 新しいタブで開いた URL に残っていた固定の期間は、古い日時のままグラフが空になるので使わず、URL からも消す。
 * 無ければ、この端末で最後に見ていた範囲（localStorage）を使う。どちらも無ければ既定（直近 1 時間）。
 * 決めた範囲は、今の履歴の URL に書く（例: ?range=6h）。dashboardId は開くダッシュボードで、その印も付ける（出た後の「戻る」で帰れるように）。
 */
export function initTimeRangeFromUrl(dashboardId: string | null = null) {
  openDashboardId = dashboardId;
  // 開き直したときは、操作の回数もグラフごとの期間も、最初から
  const fresh = { globalOperations: 0, barOperations: 0, savedDefaults: {}, ownPeriods: {} };
  if (carried) {
    useTimeRangeStore.setState({ ...carried, ...fresh });
    writeUrl(carried.range, "replace");
    if (carried.range.mode === "relative") writeStoredRange(carried.range);
    return;
  }
  let fromUrl: TimeRange | null = null;
  try {
    fromUrl = fromSearchParams(window.location.search);
    if (fromUrl?.mode === "absolute" && !writtenInThisTab()) {
      fromUrl = null;
      clearUrl();
    }
  } catch {
    fromUrl = null;
  }
  const range = fromUrl ?? readStoredRange() ?? DEFAULT_RANGE;
  // 再読み込み・「戻る」で帰ったときは、履歴に書いた帯の期間を使う（同期しないグラフが、同期グラフで動かした期間にならないように）
  const bar = dashboardOfMark(window.history.state) === dashboardId ? barOfHistory(window.history.state) : null;
  useTimeRangeStore.setState({ range, barRange: bar?.barRange ?? range, barSeq: bar?.barSeq ?? nextBarSeq(), ...fresh });
  // 開いたときの範囲も、今の履歴の URL に書く（印も付く）。書かないと、範囲を変えてから「戻る」で開いたときの履歴に戻ったとき、
  // URL に範囲が無く、変えた後の範囲（localStorage）を読んでしまう（例: 6 時間で開く → 24 時間 → 戻る で 24 時間のまま）
  writeUrl(range, "replace");
}

/** 今の URL の範囲が、このタブで書いたものか */
function writtenInThisTab(): boolean {
  try {
    return sessionStorage.getItem(SESSION_URL_KEY) === rangeQueryOf(window.location.search);
  } catch {
    return false;
  }
}

/**
 * ダッシュボードから、ほかの画面（設定・全体監視など）へ移る直前に呼ぶ: 範囲と印の無い履歴を 1 つ積む。
 * 今の履歴（出る直前の範囲と印）を残すので、ほかの画面で「戻る」を 1 回押すと、出る直前の範囲でダッシュボードへ帰る。
 * （ほかの画面は URL を変えず履歴も積まないので、積まないと「戻る」でアプリの外へ出たり、1 つ前の範囲へ帰ったりする）
 * 利用者がタブ・左の一覧でダッシュボードを切り替えるときも呼ぶ（keepTimeRangeForNextDashboard から。積んだ履歴は次のダッシュボードが書き換える）。
 * キオスクの自動切り替え・「戻る」で移るときは呼ばない（壁の画面で履歴が増え続ける・今の履歴は移った先のものであるため）。
 * ダッシュボードを開いていなければ、何もしない。
 */
export function leaveDashboardInHistory() {
  if (openDashboardId === null) return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("range");
    url.searchParams.delete("from");
    url.searchParams.delete("to");
    window.history.pushState(null, "", url.toString());
  } catch {
    // 履歴を触れない環境では、「戻る」でダッシュボードへ帰れないだけ
  }
}

/**
 * ダッシュボードを閉じるとき: 画面の状態は既定に戻し、URL の範囲と印も消す。
 * localStorage の値は消さない（次に開いたとき、そこから復元するため）。
 * ただし「戻る」で別のダッシュボードの履歴に移って閉じるときは、今の履歴（移った先のもの）を消さない
 * （次に開くダッシュボードが、その URL の範囲を読むため）。dashboardId は閉じるダッシュボード。
 */
export function resetTimeRange(dashboardId: string | null = null) {
  useTimeRangeStore.setState({ range: DEFAULT_RANGE, barRange: DEFAULT_RANGE, barSeq: 0, globalOperations: 0, barOperations: 0, savedDefaults: {}, ownPeriods: {} });
  if (openDashboardId === dashboardId) openDashboardId = null;
  const current = dashboardOfMark(window.history.state);
  if (current === null || current === dashboardId) clearUrl();
}

/**
 * このウィジェットは、固有の期間（rangeHours）ではなく全体の期間に合わせるか（期間を操作したあとで、その後に既定を保存していない）。
 * 同期しないグラフ（independentTime）は、上の帯の操作だけを数える。
 */
export function followsGlobal(
  state: Pick<TimeRangeState, "globalOperations" | "barOperations" | "savedDefaults">,
  widget: { id: string; config: { independentTime?: boolean } },
): boolean {
  const saved = state.savedDefaults[widget.id];
  if (widget.config.independentTime) return state.barOperations > 0 && saved?.barAt !== state.barOperations;
  return state.globalOperations > 0 && saved?.at !== state.globalOperations;
}

/** 同期しないグラフの「そのグラフだけの期間」を捨てる合図。上の帯を操作するか、既定を保存すると変わる */
export function ownPeriodKey(state: Pick<TimeRangeState, "barOperations" | "savedDefaults">, widgetId: string): string {
  return `${state.barOperations}/${state.savedDefaults[widgetId]?.count ?? 0}`;
}
