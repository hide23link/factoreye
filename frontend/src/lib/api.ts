/**
 * バックエンド API との通信をまとめたモジュール。
 *
 * 画面は、ここの関数だけを呼ぶ（fetch を直接使わない）。
 * - request: 通常の呼び出し。JWT（ログイン）を自動で付け、401 なら一度だけ再発行して再試行する
 * - rawFetch: 認証もリトライもしない、素の呼び出し（再発行そのものに使う）
 * 応答が失敗（HTTP エラー）のときは、例外（Error）を投げる。呼び出し側（React Query 等）が受け止める。
 *
 * 【誰が使うか】各画面・ウィジェット（components/）と、hooks/queries.ts が呼ぶ。
 * バックエンドの URL は、backend/app/api/ の各ファイルの冒頭の「呼ばれ方」と対応している。
 */
import type {
  Alarm,
  AuthTokens,
  Dashboard,
  DashboardDetail,
  Device,
  DeviceCreated,
  KeptSession,
  LineConfig,
  MeResponse,
  MigrationImportResult,
  MigrationStatus,
  DisplaySettings,
  NotificationSettings,
  PasskeyBegin,
  PasskeyItem,
  Reading,
  ReceiptGaps,
  RuntimeSettings,
  ReadingAggregate,
  RegisterBegin,
  Sensor,
  WebhookEventType,
  WebhookSubscription,
  Widget,
  WidgetConfig,
  WidgetType,
} from "../types";
import { getStoredRefreshToken, useAuthStore } from "../store/useAuthStore";
import { createDownsampleBatcher, type DownsampleBatchResult, type DownsampleRequest } from "./downsample-batcher";
import { ApiError, errorStatus } from "./errors";
import { normalizeUnit, unitForServer } from "./units";

// バックエンドのアドレス。ビルド時に決まる（.env の VITE_API_URL。既定は localhost:8000）
export const API_BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8000";

// ── 内部: 生リクエスト（認証なし、リトライなし）────────────────
/** 認証もリトライもせず、JSON を送って受け取る。失敗（HTTP エラー）は例外にする。 */
async function rawFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    // headers は ...init より後に書く。先に書くと init.headers が全体を上書きして Content-Type が消える
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    const body = await response.text();
    throw new ApiError(response.status, `${init?.method ?? "GET"} ${path} failed: ${response.status} ${body}`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

// 401 時にリフレッシュトークンで再試行する（無限ループ防止のため1回のみ）
// 再発行の最中は、その Promise を共有する。同時に 401 になった要求は、1 回の再発行の結果をみんなで待つ
let _refreshPromise: Promise<boolean> | null = null;

// 再発行の応答を待つ上限。応答が無いまま、ほかのタブの再発行を待たせ続けないように
const REFRESH_TIMEOUT_MS = 30_000;

/**
 * タブをまたいで、1 つずつ実行する。同じリフレッシュトークンを 2 つのタブが同時に送ると、
 * 片方が 401 になるため。Web Locks が無いブラウザでは、そのまま実行する。
 */
function withRefreshLock<T>(task: () => Promise<T>): Promise<T> {
  if (typeof navigator === "undefined" || !navigator.locks) return task();
  return navigator.locks.request("factoreye-refresh", task) as Promise<T>;
}

/**
 * リフレッシュトークンで再発行する本体（二重に走らないよう attemptTokenRefresh から呼ぶ）。
 * ログインを消すのは、サーバーが「このトークンは使えない」（401）と答えたときだけ。
 * 5xx・通信エラーなどの一時的な失敗は、例外にして返し、ログインは残す（次の要求でやり直す）。
 */
async function doTokenRefresh(): Promise<boolean> {
  // 管理者が利用者として閲覧中は、再発行しない（期限が切れたら閲覧を終える。
  // 別の利用者のリフレッシュトークンで続けることにならないように）
  if (useAuthStore.getState().impersonation) {
    useAuthStore.getState().clearAuth();
    return false;
  }
  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) return false;
  try {
    await rotate(refreshToken);
    return true;
  } catch (error) {
    if (errorStatus(error) !== 401) throw error;
    // 別のタブが先に更新していた（保存されているトークンが変わった）なら、新しいほうでやり直す
    const latest = getStoredRefreshToken();
    if (latest && latest !== refreshToken) {
      await rotate(latest);
      return true;
    }
    useAuthStore.getState().clearAuth();
    return false;
  }
}

/** 再発行して、新しいトークンを保存する。 */
async function rotate(refreshToken: string): Promise<void> {
  const tokens = await rawFetch<AuthTokens>("/api/auth/refresh", {
    method: "POST",
    body: JSON.stringify({ refreshToken }),
    signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
  });
  useAuthStore.getState().updateTokens(tokens.accessToken, tokens.refreshToken);
}

/**
 * リフレッシュトークンで、アクセストークンを新しくする。
 * 成功なら true。期限切れ・失効なら、ログイン状態を消して false を返す（トークン無しも false）。
 * 一時的な失敗（5xx・通信エラーなど）は、ログイン状態を残して例外にする。
 * 再発行の最中に呼ばれたら、新しく始めずに、その結果を待って同じ結果を返す。
 */
function attemptTokenRefresh(): Promise<boolean> {
  if (_refreshPromise) return _refreshPromise;
  const promise = withRefreshLock(doTokenRefresh).finally(() => {
    _refreshPromise = null;
  });
  _refreshPromise = promise;
  return promise;
}

// ── 公開: JWT 自動注入 + 401 リトライ ─────────────────────────
/**
 * 通常の API 呼び出し。
 * - アクセストークンがあれば、Authorization ヘッダーに付ける
 * - 401 なら、トークンを再発行して、同じ要求を一度だけ再試行する
 * - 期限切れで再発行できなければ、「ログインし直してください」の例外にする
 */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const { accessToken } = useAuthStore.getState();

  const authHeaders: Record<string, string> = {};
  if (accessToken) authHeaders["Authorization"] = `Bearer ${accessToken}`;

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...authHeaders, ...init?.headers },
  });

  if (response.status === 401 && accessToken) {
    // 自分の要求を送ったあとに、別の要求がトークンを更新済みなら、再発行せずにそのトークンで再試行する
    const latestToken = useAuthStore.getState().accessToken;
    const refreshed = latestToken !== accessToken && latestToken !== null ? true : await attemptTokenRefresh();
    if (refreshed) {
      const newToken = useAuthStore.getState().accessToken!;
      const retryResponse = await fetch(`${API_BASE_URL}${path}`, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${newToken}`,
          ...init?.headers,
        },
      });
      if (!retryResponse.ok) {
        const body = await retryResponse.text();
        throw new ApiError(
          retryResponse.status,
          `${init?.method ?? "GET"} ${path} failed: ${retryResponse.status} ${body}`,
        );
      }
      if (retryResponse.status === 204) return undefined as T;
      return retryResponse.json() as Promise<T>;
    }
    throw new Error("Session expired. Please log in again.");
  }

  if (!response.ok) {
    const body = await response.text();
    throw new ApiError(response.status, `${init?.method ?? "GET"} ${path} failed: ${response.status} ${body}`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

// ── Auth API (Phase 0.5) ──────────────────────────────────────
// SaaS 版のログイン・登録・利用者の情報（self-hosted では使わない）

/** メールのリンクを依頼する（登録も、端末を失くしたときの再登録も、同じ入口。応答はどのアドレスも同じ）。 */
export const requestEmailLink = (email: string) =>
  rawFetch<{ status: string }>("/api/auth/email/request", {
    method: "POST",
    body: JSON.stringify({ email }),
  });

/** メールのログインリンクを依頼する（パスキーが使えない端末用。応答はどのアドレスも同じ）。 */
export const requestLoginLink = (email: string) =>
  rawFetch<{ status: string }>("/api/auth/email/login-request", {
    method: "POST",
    body: JSON.stringify({ email }),
  });

/** ログインリンクのトークンでログインする（パスキーの登録は求めない）。 */
export const loginWithLink = (token: string) =>
  rawFetch<AuthTokens>("/api/auth/email/login", { method: "POST", body: JSON.stringify({ token }) });

/** 登録・再登録のリンクのトークンから、端末に渡す登録のオプションを得る。 */
export const beginPasskeyRegistration = (token: string) =>
  rawFetch<RegisterBegin>("/api/auth/passkey/register/begin", {
    method: "POST",
    body: JSON.stringify({ token }),
  });

/** 端末の登録の応答を送る。成功すると、利用者を作って（または端末を足して）ログイン状態にする。 */
export const finishPasskeyRegistration = (data: {
  challengeId: string;
  credential: Record<string, unknown>;
  deviceName: string;
}) =>
  rawFetch<AuthTokens>("/api/auth/passkey/register/finish", {
    method: "POST",
    body: JSON.stringify(data),
  });

/** パスキーでのログインを始める（アドレスは聞かない）。 */
export const beginPasskeyLogin = () =>
  rawFetch<PasskeyBegin>("/api/auth/passkey/login/begin", { method: "POST" });

/** 端末の署名を送ってログインする。 */
export const finishPasskeyLogin = (data: {
  challengeId: string;
  credential: Record<string, unknown>;
}) =>
  rawFetch<AuthTokens>("/api/auth/passkey/login/finish", {
    method: "POST",
    body: JSON.stringify(data),
  });

// ── 端末（パスキー）の管理と、永久ログイン（ログイン中） ───────────

export const fetchPasskeys = () => request<PasskeyItem[]>("/api/passkeys");

export const beginAddPasskey = () =>
  request<PasskeyBegin>("/api/passkeys/register/begin", { method: "POST" });

export const finishAddPasskey = (data: {
  challengeId: string;
  credential: Record<string, unknown>;
  deviceName: string;
}) =>
  request<PasskeyItem>("/api/passkeys/register/finish", {
    method: "POST",
    body: JSON.stringify(data),
  });

export const renamePasskey = (id: string, name: string) =>
  request<PasskeyItem>(`/api/passkeys/${id}`, { method: "PATCH", body: JSON.stringify({ name }) });

export const deletePasskey = (id: string) =>
  request<void>(`/api/passkeys/${id}`, { method: "DELETE" });

export const fetchKeptSessions = () => request<KeptSession[]>("/api/sessions/kept");

/** この端末を、ログインしたままにする（キオスク用。今のリフレッシュトークンを期限なしにする）。 */
export const keepSignedIn = (refreshToken: string, deviceName: string) =>
  request<KeptSession>("/api/sessions/kept", {
    method: "POST",
    body: JSON.stringify({ refreshToken, deviceName }),
  });

export const endKeptSession = (id: string) =>
  request<void>(`/api/sessions/kept/${id}`, { method: "DELETE" });

export const refreshTokens = (refreshToken: string) =>
  rawFetch<AuthTokens>("/api/auth/refresh", {
    method: "POST",
    body: JSON.stringify({ refreshToken }),
  });

export const logoutUser = (refreshToken: string) =>
  rawFetch<void>("/api/auth/logout", {
    method: "POST",
    body: JSON.stringify({ refreshToken }),
  });

/**
 * ログアウト: 先にこの端末のログインを消し（待たせない）、サーバーのリフレッシュトークンも失効させる。
 * サーバーへの通知が失敗しても、この端末のログアウトは済んでいる。
 * 管理者が利用者として閲覧中は、利用者本人のトークンを失効させない。
 */
export function logout(): Promise<void> {
  const refreshToken = useAuthStore.getState().impersonation ? null : getStoredRefreshToken();
  useAuthStore.getState().clearAuth();
  if (!refreshToken) return Promise.resolve();
  return logoutUser(refreshToken).catch(() => {});
}

export const fetchMe = (accessToken: string) =>
  rawFetch<MeResponse>("/api/me", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

/**
 * ページを開いたときに、保存されているリフレッシュトークンでログインを復元する。
 * - "restored": ログインした状態になった
 * - "signed-out": 期限切れ・失効・トークン無し。ログイン画面を出す
 * - "unavailable": サーバーに届かないなどの一時的な失敗。ログインは残っているので、あとでやり直す
 */
export async function restoreSession(): Promise<"restored" | "signed-out" | "unavailable"> {
  try {
    if (!(await attemptTokenRefresh())) {
      useAuthStore.getState().setInitializing(false);
      return "signed-out";
    }
    const accessToken = useAuthStore.getState().accessToken!;
    const me = await fetchMe(accessToken);
    useAuthStore.getState().setAuth(accessToken, getStoredRefreshToken()!, me);
    return "restored";
  } catch (error) {
    const status = errorStatus(error);
    if (status === 401 || status === 403 || status === 404) {
      useAuthStore.getState().clearAuth();
      return "signed-out";
    }
    return "unavailable";
  }
}

// ── Health ────────────────────────────────────────────────────
// バックエンドの死活監視（画面の上部に接続状態を出すため）

export interface HealthResponse {
  status: "ok" | "degraded";
  timestamp: string;
  services: { database: "connected" | "disconnected" };
}

export const fetchHealth = () => request<HealthResponse>("/health", { signal: AbortSignal.timeout(8_000) });

// ── Sensors ───────────────────────────────────────────────────
// センサーの一覧・作成・更新・削除

/** センサーの一覧。単位が「-」（自動登録の仮の値）のものは、名前から単位を補う（lib/units.ts） */
export const fetchSensors = () =>
  request<Sensor[]>("/api/sensors").then((sensors) =>
    sensors.map((sensor) =>
      typeof sensor.unit === "string"
        ? { ...sensor, unit: normalizeUnit(sensor.unit, sensor.name ?? "", sensor.ingestKey ?? "") }
        : sensor,
    ),
  );

export const createSensor = (data: {
  name: string;
  ingestKey: string;
  unit: string;
  thresholdMinWarning?: number | null;
  thresholdMinCritical?: number | null;
  thresholdMaxWarning?: number | null;
  thresholdMaxCritical?: number | null;
  thresholdDeadBand?: number;
}) =>
  request<Sensor>("/api/sensors", { method: "POST", body: JSON.stringify({ ...data, unit: unitForServer(data.unit) }) });

export const updateSensor = (
  id: string,
  data: Partial<{
    name: string;
    ingestKey: string;
    unit: string;
    thresholdMinWarning: number | null;
    thresholdMinCritical: number | null;
    thresholdMaxWarning: number | null;
    thresholdMaxCritical: number | null;
    thresholdDeadBand: number;
    enabled: boolean;
  }>,
) =>
  request<Sensor>(`/api/sensors/${id}`, {
    method: "PUT",
    // 単位を空にした（画面では「単位なし」）ときは、サーバーが受け付ける仮の単位「-」で送る
    body: JSON.stringify(data.unit === undefined ? data : { ...data, unit: unitForServer(data.unit) }),
  });

export const deleteSensor = (id: string) =>
  request<void>(`/api/sensors/${id}`, { method: "DELETE" });

// ── Readings ──────────────────────────────────────────────────
// 測定値の履歴と集計（グラフ・累計に使う）

export const fetchSensorReadings = (
  sensorId: string,
  from?: string,
  limit = 500, // 既定はグラフ・スパークライン用。最新 1 件だけ要る呼び出しは 1 にする
  to?: string, // 期間の終わり（ISO）。省略は「今まで」
) => {
  const params = new URLSearchParams({ limit: String(limit) });
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  return request<{ readings: Reading[]; total: number }>(
    `/api/sensors/${sensorId}/readings?${params.toString()}`,
  );
};

// 時間/日単位の合計値（例: 直近1時間の生産数、本日累計）
export const fetchSensorReadingsAggregate = (sensorId: string, from: string, to?: string) => {
  const params = new URLSearchParams({ from });
  if (to) params.set("to", to);
  return request<ReadingAggregate>(
    `/api/sensors/${sensorId}/readings/aggregate?${params.toString()}`,
  );
};

// グラフ用の間引き（from〜to を buckets 区間に分け、区間ごとの最小・平均・最大・件数）
/** 全センサーの最新の測定値（1 件ずつ。受信の無いセンサーは含まない）。全体監視の画面が使う */
/** 全センサーの最新の測定値。before（ISO 時刻）を付けると、その時刻以前でいちばん新しい値（1 時間前の値など） */
export const fetchLatestReadings = (before?: string) =>
  request<{ readings: Reading[]; total: number }>(
    before === undefined ? "/api/sensors/latest" : `/api/sensors/latest?${new URLSearchParams({ before }).toString()}`,
  );

export interface DownsampledBucket {
  start: string;
  min: number;
  avg: number;
  max: number;
  count: number;
}

export interface DownsampledReadings {
  bucketSeconds: number;
  buckets: DownsampledBucket[];
}

/** 単体 API（GET）で、1 センサー分の間引きを取る */
const fetchDownsampledOne = ({ sensorId, from, to, buckets }: DownsampleRequest) => {
  const params = new URLSearchParams({ from, to, buckets: String(buckets) });
  return request<DownsampledReadings>(
    `/api/sensors/${sensorId}/readings/downsampled?${params.toString()}`,
  );
};

/** まとめ API（POST）で、複数センサー分の間引きを 1 回で取る。結果は items と同じ順 */
const fetchDownsampledMany = async (items: DownsampleRequest[]) => {
  const body = {
    items: items.map(({ sensorId, from, to, buckets }) => ({ sensorId, from, to, buckets })),
  };
  const response = await request<{ results: DownsampleBatchResult[] }>("/api/sensors/readings/downsampled", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return response.results;
};

// 呼び出し側は 1 センサーずつ呼ぶ。短い間に重なった呼び出しは、まとめ API 1 回になる（downsample-batcher.ts）
const fetchDownsampledBatched = createDownsampleBatcher({
  fetchOne: fetchDownsampledOne,
  fetchMany: fetchDownsampledMany,
});

/** 受信の途切れだけを読む（受信の帯の「間隔」判定用。受信の全件は読まないので、7 日・30 日でも軽い） */
export const fetchReceiptGaps = (sensorId: string, from: string, to: string, minGapSeconds: number) => {
  const params = new URLSearchParams({ from, to, min_gap_seconds: String(minGapSeconds) });
  return request<ReceiptGaps>(`/api/sensors/${sensorId}/readings/gaps?${params.toString()}`);
};

export const fetchSensorReadingsDownsampled = (
  sensorId: string,
  from: string,
  to: string,
  buckets: number,
) => fetchDownsampledBatched({ sensorId, from, to, buckets });

// ── Alarms ────────────────────────────────────────────────────
// アラームの一覧と、確認（既読）の操作

export const fetchAlarms = (status?: string, limit?: number) => {
  const query = new URLSearchParams();
  if (status) query.set("status", status);
  if (limit !== undefined) query.set("limit", String(limit));
  const params = query.toString() ? `?${query.toString()}` : "";
  return request<{ alarms: Alarm[]; total: number }>(`/api/alarms${params}`);
};

export const acknowledgeAlarm = (alarmId: string, acknowledgedBy: string) =>
  request<Alarm>(`/api/alarms/${alarmId}/ack`, {
    method: "PATCH",
    body: JSON.stringify({ acknowledgedBy }),
  });

// ── Dashboards ────────────────────────────────────────────────
// ダッシュボードの一覧・作成・更新・削除（削除は論理削除）

/**
 * 廃止した種類のウィジェットを、今の種類に読み替える。計器グラフ（TrendStack）は、ふつうのグラフにする（センサーの並びなどの設定はそのまま）。
 * しきい値の表示を保存していなければ「線」にする（計器グラフはしきい値の線をいつも出していたため。線が出るのはセンサー 1 つのとき）。
 * 読み込むたびに、ここで読み替える（種類はデータベースでは書き換えない）。
 */
function asCurrentWidget(widget: Widget): Widget {
  if ((widget.type as string) !== "TrendStack") return widget;
  const { thresholdMode, showThresholds } = widget.config;
  const unset = thresholdMode === undefined && showThresholds === undefined;
  return { ...widget, type: "SensorGraph", config: unset ? { ...widget.config, thresholdMode: "line" } : widget.config };
}

export const fetchDashboards = () => request<Dashboard[]>("/api/dashboards");

// id はリンクの URL から来ることがあるので、パスに入れるときはエンコードする（形は lib/graph-link.ts でも確かめている）
export const fetchDashboard = async (id: string): Promise<DashboardDetail> => {
  const dashboard = await request<DashboardDetail>(`/api/dashboards/${encodeURIComponent(id)}`);
  return { ...dashboard, widgets: dashboard.widgets.map(asCurrentWidget) };
};

export const createDashboard = (data: { name: string; description?: string }) =>
  request<DashboardDetail>("/api/dashboards", { method: "POST", body: JSON.stringify(data) });

export const updateDashboard = (id: string, data: { name?: string; description?: string; layoutConfig?: Record<string, unknown> }) =>
  request<DashboardDetail>(`/api/dashboards/${id}`, {
    method: "PUT",
    body: JSON.stringify(data),
  });

export const deleteDashboard = (id: string) =>
  request<void>(`/api/dashboards/${id}`, { method: "DELETE" });

// ── Lines ─────────────────────────────────────────────────────
// ラインの定義（直とラインの一覧）。まとめて読み、まとめて保存する

export const fetchLineConfig = () => request<LineConfig>("/api/lines");

/** revision は、編集を始めたときに読んだ値（別の画面が先に保存していたら 409） */
export const saveLineConfig = (config: LineConfig) =>
  request<LineConfig>("/api/lines", { method: "PUT", body: JSON.stringify(config) });

// ── Widgets ───────────────────────────────────────────────────
// ウィジェットの追加・更新・削除

export const addWidget = (
  dashboardId: string,
  data: {
    type: WidgetType;
    sensorId?: string | null;
    gridColumn: number;
    gridRow: number;
    gridWidth: number;
    gridHeight: number;
    config: WidgetConfig;
  },
) =>
  request<Widget>(`/api/dashboards/${dashboardId}/widgets`, {
    method: "POST",
    body: JSON.stringify(data),
  });

export const updateWidget = (
  widgetId: string,
  data: Partial<{
    sensorId: string | null;
    gridColumn: number;
    gridRow: number;
    gridWidth: number;
    gridHeight: number;
    config: WidgetConfig;
  }>,
) => request<Widget>(`/api/widgets/${widgetId}`, { method: "PUT", body: JSON.stringify(data) }).then(asCurrentWidget);

export const deleteWidget = (widgetId: string) =>
  request<void>(`/api/widgets/${widgetId}`, { method: "DELETE" });

// ── Notification Settings ─────────────────────────────────────
// Discord 通知の設定（送信先 URL、有効/無効、重故障の再通知）

export const fetchNotificationSettings = () =>
  request<NotificationSettings>("/api/settings/notifications");

export const updateNotificationSettings = (data: Partial<NotificationSettings>) =>
  request<NotificationSettings>("/api/settings/notifications", {
    method: "PUT",
    body: JSON.stringify(data),
  });

// 画面の明るさの、全員の初期値（自分で選んでいない端末は、この値で始まる）

export const fetchDisplaySettings = () => request<DisplaySettings>("/api/settings/display");

export const updateDisplaySettings = (data: DisplaySettings) =>
  request<DisplaySettings>("/api/settings/display", {
    method: "PUT",
    body: JSON.stringify(data),
  });

// ── Runtime Settings（配布版: 設定ファイル .env の表示・変更）──────
// backend/app/api/runtime_settings.py と対応。変更系は、解錠で受け取った許可証（token）を X-Settings-Token で送る

export const fetchRuntimeSettings = () => request<RuntimeSettings>("/api/settings/runtime");

/** 管理パスワードで解錠して、30 分有効の許可証を受け取る。 */
export const unlockRuntimeSettings = (password: string) =>
  request<{ token: string; expiresInSeconds: number }>("/api/settings/runtime/unlock", {
    method: "POST",
    body: JSON.stringify({ password }),
  });

/** .env の項目を書き換える。values のキーは .env の項目名（例: INGEST_AUTH）。保存後、バックエンドが再起動する。 */
export const saveRuntimeSettings = (values: Record<string, string>, token: string) =>
  request<{ restarting: boolean }>("/api/settings/runtime", {
    method: "PUT",
    headers: { "X-Settings-Token": token },
    body: JSON.stringify({ values }),
  });

export const changeRuntimePassword = (password: string, token: string) =>
  request<{ restarting: boolean }>("/api/settings/runtime/password", {
    method: "PUT",
    headers: { "X-Settings-Token": token },
    body: JSON.stringify({ password }),
  });

/** .env を直接編集したあとの反映（パスワード不要）。検査に通れば、バックエンドが再起動する。 */
export const reflectRuntimeSettings = () =>
  request<{ restarting: boolean }>("/api/settings/runtime/reflect", { method: "POST" });

/** 再起動の確認に使う間隔（ミリ秒）と、あきらめるまでの時間。 */
const RESTART_POLL_MS = 1000;
const RESTART_GIVE_UP_MS = 60_000;
// 停止を一度も見られなくても、この時間が過ぎたら「再起動は済んだ」とみなす（停止が短くて見逃した場合）
const RESTART_MIN_WAIT_MS = 5000;

/**
 * バックエンドの再起動が終わるのを待つ。true: 戻った / false: 時間内に戻らなかった。
 * 保存の応答の直後は、まだ旧プロセスが動いている（約 1 秒後に終了する）ので、
 * 「いったん応答が止まったあと戻る」か、一定時間が過ぎてから応答する、のどちらかで戻ったと判断する。
 */
export async function waitForBackendRestart(): Promise<boolean> {
  const startedAt = Date.now();
  let sawDown = false;
  while (Date.now() - startedAt < RESTART_GIVE_UP_MS) {
    await new Promise((resolve) => setTimeout(resolve, RESTART_POLL_MS));
    try {
      await fetchHealth();
      if (sawDown || Date.now() - startedAt >= RESTART_MIN_WAIT_MS) return true;
    } catch {
      sawDown = true;
    }
  }
  return false;
}

// ── Webhook Subscriptions（Phase 1: ノーコード連携）─────────────
// Webhook の購読（イベントを、外部サービスの URL へ送る設定）

export const fetchWebhookSubscriptions = () =>
  request<WebhookSubscription[]>("/api/settings/webhooks");

export const createWebhookSubscription = (data: { eventType: WebhookEventType; url: string }) =>
  request<WebhookSubscription>("/api/settings/webhooks", {
    method: "POST",
    body: JSON.stringify(data),
  });

export const updateWebhookSubscription = (
  id: string,
  data: Partial<{ url: string; enabled: boolean }>,
) =>
  request<WebhookSubscription>(`/api/settings/webhooks/${id}`, {
    method: "PUT",
    body: JSON.stringify(data),
  });

export const deleteWebhookSubscription = (id: string) =>
  request<void>(`/api/settings/webhooks/${id}`, { method: "DELETE" });

// ── Devices（OSS 版の機器ごとのキー。設定画面「機器」から使う）──────

export const fetchDevices = () => request<Device[]>("/api/devices");

/** 機器を作る。応答の key は、このときだけ読める（あとから表示する API は無い）。 */
export const createDevice = (data: { name: string; line?: string }) =>
  request<DeviceCreated>("/api/devices", { method: "POST", body: JSON.stringify(data) });

/** センサーを機器に所属させる。見つからなかった Ingest Key を missing で返す。 */
export const attachDeviceSensors = (id: string, ingestKeys: string[]) =>
  request<{ missing: string[] }>(`/api/devices/${id}/sensors`, {
    method: "POST",
    body: JSON.stringify({ ingestKeys }),
  });

export const revokeDevice = (id: string) =>
  request<Device>(`/api/devices/${id}/revoke`, { method: "POST" });

/** 失効済みの機器を削除する。所属していたセンサーと測定値は残る。有効な機器は 409。 */
export const deleteDevice = (id: string) =>
  request<void>(`/api/devices/${id}`, { method: "DELETE" });

// ── Migration（SaaS → OSS。設定画面「データ移行」から使う）──────

export const fetchMigrationStatus = () => request<MigrationStatus>("/api/settings/migration/status");

// SaaS: ログイン中のワークスペースを書き出す（gzip のバイナリなので request() を通さない）
/**
 * ログイン中のワークスペースを書き出す（SaaS 版）。
 * JSON ではなく gzip のバイナリなので、request を通さず fetch で直接受け取り、Blob として返す。
 */
export async function downloadWorkspaceExport(): Promise<Blob> {
  const { accessToken } = useAuthStore.getState();
  const response = await fetch(`${API_BASE_URL}/api/settings/migration/export`, {
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
  });
  if (!response.ok) throw new Error(await migrationErrorMessage(response, "書き出し"));
  return response.blob();
}

// self-hosted: 書き出したファイルを取り込む（dryRun のときは件数の確認だけ）
/**
 * 書き出しファイル（gzip）を取り込む（OSS 版）。
 * dryRun: true なら、件数の確認だけ（DB は変わらない）。false なら実際に取り込む。
 * withNotifications: true なら、通知設定も上書きして移す。
 */
export async function importWorkspaceFile(
  file: Blob,
  options: { dryRun: boolean; withNotifications: boolean },
): Promise<MigrationImportResult> {
  const params = new URLSearchParams({
    dry_run: String(options.dryRun),
    with_notifications: String(options.withNotifications),
  });
  const response = await fetch(`${API_BASE_URL}/api/settings/migration/import?${params}`, {
    method: "POST",
    headers: { "Content-Type": "application/gzip" },
    body: file,
  });
  if (!response.ok) throw new Error(await migrationErrorMessage(response, "取り込み"));
  return response.json() as Promise<MigrationImportResult>;
}

// サーバーの detail（日本語の理由）があれば、それをそのまま表示する
/**
 * 失敗した応答から、画面に出す文言を取り出す。
 * サーバーが detail（理由の文）を返していれば、それを使う。無ければ「〜に失敗しました（コード）」。
 */
async function migrationErrorMessage(response: Response, action: string): Promise<string> {
  const text = await response.text();
  try {
    const body = JSON.parse(text) as { detail?: unknown };
    if (typeof body.detail === "string") return body.detail;
  } catch {
    // JSON でなければ下の汎用メッセージにする
  }
  return `${action}に失敗しました（${response.status}）`;
}
