/**
 * ラインの札（ラインの部品に重ねると、そのラインになる）。
 *
 * 【誰が使うか】下の棚で、ラインの部品を選んだとき。
 */
import { useLineConfig } from "../../../hooks/queries";
import { TRAY_KIND } from "../../../lib/tray-payload";
import { Chip } from "../../grab/Chip";

export function LineChips() {
  const { data } = useLineConfig();
  return (
    <>
      {(data?.definition.lines ?? []).map((line) => (
        <Chip key={line.id} payload={{ kind: TRAY_KIND.line, id: line.id, label: line.name }} sub="ライン" />
      ))}
    </>
  );
}
