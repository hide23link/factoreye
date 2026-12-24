/**
 * 壁掛け表示の間、まだ確認していない警報の数と、サーバーにつながらないことを、画面の右下に重ねて知らせる。
 * 上の帯が隠れるので、画面に置いていないセンサーの警報に気づけないため。何も無ければ出さない。
 *
 * 【誰が使うか】DashboardView が、画面表示モード中に出す。引数（props）はない。
 */
import { useHealthStore } from "../store/useHealthStore";
import { HealthBadge } from "./HealthBadge";
import { useActiveAlarmCounts } from "./phone/useActiveAlarmCounts";

export function KioskAlert() {
  const { critical, warning } = useActiveAlarmCounts();
  const disconnected = useHealthStore((s) => s.error !== null);
  const quiet = critical + warning === 0 && !disconnected;
  return (
    // 出していない間も接続を確かめ続けるため、消さずに隠す
    <div
      role="status"
      className={quiet ? "hidden" : "pointer-events-none fixed bottom-2 right-2 z-40 flex items-center gap-3 rounded-lg border-2 bg-white px-3 py-1.5 text-base font-bold shadow-lg"}
      style={{ borderColor: critical > 0 || disconnected ? "var(--fe-red)" : "var(--fe-amb)" }}
    >
      {critical > 0 && <span style={{ color: "var(--fe-red)" }}>▲ 警報 {critical}</span>}
      {warning > 0 && <span style={{ color: "var(--fe-amb)" }}>● 注意 {warning}</span>}
      <span className={disconnected ? "" : "hidden"}>
        <HealthBadge />
      </span>
    </div>
  );
}
