/** 再発行（リフレッシュ）の失敗で、ログインを消す場合・消さない場合のテスト。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchSensors, restoreSession } from "./api";
import { getStoredRefreshToken, useAuthStore } from "../store/useAuthStore";
import type { MeResponse } from "../types";

const me = { userId: "u1", email: "a@example.com", workspaceId: "w1" } as MeResponse;

function response(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  };
}

/** パスごとに応答を決める fetch。refresh は呼ぶたびに refresh() の結果を返す。 */
function stubFetch(refresh: (sent: string) => unknown, meResponse = () => response(200, me)) {
  const sentTokens: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/auth/refresh")) {
        const sent = (JSON.parse(init?.body as string) as { refreshToken: string }).refreshToken;
        sentTokens.push(sent);
        return refresh(sent);
      }
      if (url.endsWith("/api/me")) return meResponse();
      const auth = (init?.headers as Record<string, string> | undefined)?.["Authorization"];
      return auth === "Bearer new-access" ? response(200, []) : response(401, {});
    }),
  );
  return sentTokens;
}

const rotated = () => response(200, { accessToken: "new-access", refreshToken: "rt-2" });

beforeEach(() => {
  localStorage.setItem("factoreye_rt", "rt-1");
  useAuthStore.setState({ accessToken: "old-access", me, impersonation: null, isInitializing: false });
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("使っている途中の再発行", () => {
  it.each([500, 502, 503, 429])("%i では、ログインを消さない", async (status) => {
    stubFetch(() => response(status, {}));
    await expect(fetchSensors()).rejects.toThrow(String(status));
    expect(getStoredRefreshToken()).toBe("rt-1");
    expect(useAuthStore.getState().accessToken).toBe("old-access");
  });

  it("通信エラーでは、ログインを消さない", async () => {
    stubFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    await expect(fetchSensors()).rejects.toThrow("Failed to fetch");
    expect(getStoredRefreshToken()).toBe("rt-1");
    expect(useAuthStore.getState().accessToken).toBe("old-access");
  });

  it("401（期限切れ・失効）では、ログインを消す", async () => {
    stubFetch(() => response(401, {}));
    await expect(fetchSensors()).rejects.toThrow();
    expect(getStoredRefreshToken()).toBeNull();
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it("別のタブが先に更新していた 401 では、新しいトークンでやり直す", async () => {
    const sent = stubFetch((token) => {
      if (token !== "rt-1") return rotated();
      localStorage.setItem("factoreye_rt", "rt-from-other-tab");
      return response(401, {});
    });
    await expect(fetchSensors()).resolves.toEqual([]);
    expect(sent).toEqual(["rt-1", "rt-from-other-tab"]);
    expect(getStoredRefreshToken()).toBe("rt-2");
  });

  it("Web Locks があれば、タブをまたいで 1 つずつ再発行する", async () => {
    const request = vi.fn((_name: string, task: () => Promise<boolean>) => task());
    vi.stubGlobal("navigator", { locks: { request } });
    stubFetch(rotated);
    await fetchSensors();
    expect(request).toHaveBeenCalledWith("factoreye-refresh", expect.any(Function));
  });
});

describe("ページを開いたときの復元", () => {
  beforeEach(() => {
    useAuthStore.setState({ accessToken: null, me: null, isInitializing: true });
  });

  it("成功すれば、ログインした状態になる", async () => {
    stubFetch(rotated);
    await expect(restoreSession()).resolves.toBe("restored");
    expect(useAuthStore.getState()).toMatchObject({ accessToken: "new-access", isInitializing: false });
  });

  it("サーバーの一時的な失敗では、ログインを消さない", async () => {
    stubFetch(() => response(503, {}));
    await expect(restoreSession()).resolves.toBe("unavailable");
    expect(getStoredRefreshToken()).toBe("rt-1");
  });

  it("再発行のあとの利用者の取得に失敗しても、新しいトークンは残る", async () => {
    stubFetch(rotated, () => response(500, {}));
    await expect(restoreSession()).resolves.toBe("unavailable");
    expect(getStoredRefreshToken()).toBe("rt-2");
    expect(useAuthStore.getState().isInitializing).toBe(true);
  });

  it("期限切れなら、ログアウトした状態になる", async () => {
    stubFetch(() => response(401, {}));
    await expect(restoreSession()).resolves.toBe("signed-out");
    expect(getStoredRefreshToken()).toBeNull();
    expect(useAuthStore.getState().isInitializing).toBe(false);
  });
});
