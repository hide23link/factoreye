/**
 * 下の棚から運ぶ札の種類。置き先は kind を見て受け取るかを決める。
 *
 * 【誰が使うか】下の棚（editor/tray）、部品の枠（WidgetCard）、格子（DropSurface）。
 */
export const TRAY_KIND = {
  /** 新しい部品。id = 部品の type */
  part: "part",
  /** センサー。id = センサーの ID */
  sensor: "sensor",
  /** ライン。id = ラインの ID */
  line: "line",
  /** 道具（複製・表・CSV など）。id = ToolId */
  tool: "tool",
  /** 付ける札。id = WidgetToggle の id */
  toggle: "toggle",
  /** 線の色。id = 色の文字列 */
  color: "color",
  /** 「隠す」の札 */
  hideLine: "hide-line",
  /** 「右の軸へ」の札 */
  rightAxis: "right-axis",
  /** 新しく届いたセンサー。id = センサーの ID */
  news: "news",
  /** 名前の語。id = 語 */
  word: "word",
  /** 部品に付いているセンサー（線の札）。id = "部品ID|一覧の名前|番号" */
  attachedSensor: "attached-sensor",
  /** 部品に付いているその他の札 */
  attached: "attached",
} as const;

export type ToolId = "duplicate" | "remove" | "fullscreen" | "table" | "csv" | "link" | "refresh" | "acknowledge";

export const TOOL_LABEL: Record<ToolId, string> = {
  duplicate: "⧉ 複製",
  remove: "✕ 片付ける",
  fullscreen: "⛶ 全画面",
  table: "▤ 表",
  csv: "⬇ CSV",
  link: "🔗 リンク",
  refresh: "⟳ 今すぐ更新",
  acknowledge: "✓ すべて確認",
};
