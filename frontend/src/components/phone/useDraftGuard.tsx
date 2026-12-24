import { useCallback, useRef, useState } from "react";

import { ConfirmDialog } from "../ConfirmDialog";
import { back, useLeaveGuard } from "./nav";

/**
 * 「保存する」まで送らない画面の「戻る」。直したまま戻ろうとしたら、捨ててよいか確かめる。
 *
 * 【誰が使うか】アラームを出す値・名前・通知・Webhook・ラインの登録。
 * 【引数】changed = 保存していない変更があるか。【戻り値】leave = 確かめずに戻る（保存できたあと）、dialog = 画面に置く確認。
 */
export function useDraftGuard(changed: boolean) {
  const leaving = useRef(false);
  const dirty = useRef(false);
  dirty.current = changed;
  const [asking, setAsking] = useState(false);
  useLeaveGuard(
    useCallback(() => {
      if (leaving.current || !dirty.current) return false;
      setAsking(true);
      return true;
    }, []),
  );
  const leave = () => {
    leaving.current = true;
    back();
  };
  const dialog = asking && <ConfirmDialog title="変更を破棄しますか" message="保存していない変更があります。" confirmLabel="破棄する" onConfirm={leave} onCancel={() => setAsking(false)} />;
  return { leave, dialog };
}
