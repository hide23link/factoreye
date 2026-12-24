import { useEffect } from "react";

import { useAuthStore } from "../store/useAuthStore";

/**
 * 管理者が利用者として閲覧中であることを示す。期限（短い）が過ぎたら、閲覧を終える。
 * 書き込みは記録されることも、ここで伝える。
 */
export function ImpersonationBanner() {
  const impersonation = useAuthStore((s) => s.impersonation);
  const clearAuth = useAuthStore((s) => s.clearAuth);

  // 期限が過ぎたら、操作がなくても閲覧を終える
  useEffect(() => {
    if (!impersonation) return;
    const check = () => {
      if (Date.now() >= impersonation.expiresAt) clearAuth();
    };
    const interval = setInterval(check, 15000);
    return () => clearInterval(interval);
  }, [impersonation, clearAuth]);

  if (!impersonation) return null;

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 bg-amber-100 px-4 py-2 text-sm text-amber-900"
    >
      <span>
        管理者として閲覧中: {impersonation.email}（{impersonation.workspaceName}）。
        {new Date(impersonation.expiresAt).toLocaleTimeString("ja-JP")} まで。書き込みは記録されます
      </span>
      <button
        type="button"
        onClick={() => {
          clearAuth();
          window.close();
        }}
        className="rounded border border-amber-400 px-2 py-0.5 hover:bg-amber-200"
      >
        閲覧を終える
      </button>
    </div>
  );
}
