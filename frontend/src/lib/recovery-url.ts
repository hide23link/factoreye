/** ビルド時に決まる、復旧ツールの画面の URL（未設定なら空）。【誰が使うか】設定の「バックアップ」（PC とスマホ） */
export const RECOVERY_URL: string = (import.meta.env.VITE_RECOVERY_URL ?? "").trim();
