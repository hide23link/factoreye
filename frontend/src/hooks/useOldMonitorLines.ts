/**
 * 今の「ラインモニター」部品（全ダッシュボード）の設定を、ラインの定義にして返すフック。
 * ラインがまだ 1 本もないときに、設定の窓の初めの入力にする（保存するまで、サーバーには何も書かない）。
 *
 * 【誰が使うか】components/line/LineSettingsDialog.tsx。
 * 【引数】enabled = 読み替えが要るか。【戻り値】要らないときは []、読み込み中は null、失敗したら []。
 */
import { useQuery } from "@tanstack/react-query";

import { fetchDashboard, fetchDashboards } from "../lib/api";
import { linesFromMonitors } from "../lib/line-definition";
import type { Line } from "../types";
import { useSensors } from "./queries";

const fetchAllWidgets = async () => {
  const dashboards = await fetchDashboards();
  const details = await Promise.all(dashboards.map((d) => fetchDashboard(d.id)));
  return details.flatMap((d) => d.widgets);
};

export function useOldMonitorLines(enabled: boolean): Line[] | null {
  const { data: sensors, isError: noSensors } = useSensors();
  const { data: widgets, isError } = useQuery({ queryKey: ["old-line-monitors"], queryFn: fetchAllWidgets, enabled, staleTime: 0, gcTime: 0 });
  if (!enabled || isError || noSensors) return [];
  if (!widgets || !sensors) return null;
  return linesFromMonitors(widgets, (id) => sensors.find((s) => s.id === id)?.name);
}
