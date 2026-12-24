/**
 * 道具の札（複製・全画面・表・CSV・リンク・今すぐ更新・すべて確認）。部品に重ねて使う。
 * 部品を選ばなくても意味のある道具は、押すだけで動く（onTap）。
 *
 * 【誰が使うか】下の棚の「道具」の行。
 * 【引数（props）】tools=出す道具、onTap=押すだけで動かすときの処理（無い道具は、押すと「選ぶ」）。
 */
import { TOOL_LABEL, TRAY_KIND, type ToolId } from "../../../lib/tray-payload";
import { Chip } from "../../grab/Chip";

const TAP_TOOLS: ReadonlySet<ToolId> = new Set(["link", "refresh", "acknowledge"]);

export function ToolChips({ tools, onTap }: { tools: ToolId[]; onTap: (tool: ToolId) => void }) {
  return (
    <>
      {tools.map((tool) => (
        <Chip
          key={tool}
          payload={{ kind: TRAY_KIND.tool, id: tool, label: TOOL_LABEL[tool] }}
          onTap={TAP_TOOLS.has(tool) ? () => onTap(tool) : undefined}
        />
      ))}
    </>
  );
}
