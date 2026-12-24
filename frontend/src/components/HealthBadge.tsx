import { useEffect } from "react";

import { useHealthStore } from "../store/useHealthStore";

/** バックエンドとの接続状態。つながっていれば「LIVE」、切れていれば赤で知らせる。10 秒ごとに確かめ直す。 */
export function HealthBadge() {
  const { health, error, check } = useHealthStore();

  useEffect(() => {
    // 表示の直後に1回確かめ、以後は10秒ごとに確かめる（画面を閉じたら止める）
    void check();
    const interval = setInterval(() => void check(), 10_000);
    return () => clearInterval(interval);
  }, [check]);

  const label = error ? "サーバー未接続" : health?.status === "ok" ? "LIVE" : "確認中";
  const color = error ? "var(--fe-red)" : health?.status === "ok" ? "var(--fe-ok)" : "var(--fe-mut)";

  return (
    <div className="flex items-center gap-1.5 font-num text-xs" style={{ color }} title={error ? "サーバーにつながっていません" : "サーバーにつながっています"}>
      <span className="h-2 w-2 rounded-full" style={{ background: color }} />
      {/* 狭い画面（スマホ）では、上の帯を 1 行に収めるため、文字を隠して点だけにする。切れたときは、文字も出す */}
      <span className={error ? "whitespace-nowrap font-bold" : "hidden sm:inline"}>{label}</span>
    </div>
  );
}
