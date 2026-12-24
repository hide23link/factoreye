import { useState } from "react";

import { ConfirmDialog } from "../ConfirmDialog";

/** 壊す操作の前に確かめる。ask(内容) で小窓を出し、confirm を画面に置く */
export function useAsk() {
  const [asking, setAsking] = useState<{ title: string; message: string; yes: string; run: () => void } | null>(null);
  const dialog = asking && (
    <ConfirmDialog
      title={asking.title}
      message={asking.message}
      confirmLabel={asking.yes}
      onConfirm={() => {
        setAsking(null);
        asking.run();
      }}
      onCancel={() => setAsking(null)}
    />
  );
  return { ask: setAsking, dialog };
}
