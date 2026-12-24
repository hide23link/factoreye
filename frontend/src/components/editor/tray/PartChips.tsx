/**
 * 新しい部品の札。画面へ引き上げて置く。キーボードや押すだけでも使えるように、選んで置く操作にも対応する。
 *
 * 【誰が使うか】下の棚の「部品」の行。
 */
import { WIDGET_KINDS } from "../../../lib/widget-catalog";
import { TRAY_KIND } from "../../../lib/tray-payload";
import { Chip } from "../../grab/Chip";
import { WidgetIcon } from "../WidgetIcon";

export function PartChips() {
  return (
    <>
      {WIDGET_KINDS.map((kind) => (
        <span key={kind.type} title={kind.description} className="inline-flex shrink-0">
          <Chip
            payload={{ kind: TRAY_KIND.part, id: kind.type, label: kind.label }}
            icon={
              <span aria-hidden="true" className="text-blue-600">
                <WidgetIcon type={kind.type} size={20} />
              </span>
            }
          />
        </span>
      ))}
    </>
  );
}
