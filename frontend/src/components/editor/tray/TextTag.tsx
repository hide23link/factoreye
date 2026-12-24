/**
 * 押すと、その場で文字を直せる札（部品の名前・凡例の名前・軸の単位など）。
 *
 * 【誰が使うか】下の棚の数字の行。
 * 【引数（props）】label=何の名前か、value=今の文字、placeholder=空のときの表示、onDone=確定した文字（空欄もある）。
 */
import { useTextPopup } from "../../grab/TextPopup";

export function TextTag({
  label,
  value,
  placeholder = "なし",
  onDone,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onDone: (text: string) => void;
}) {
  const { ask, popup } = useTextPopup();
  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          ask({
            label,
            value,
            point: { x: box.left + box.width / 2, y: box.top },
            onDone: (text) => text !== value && onDone(text),
          });
        }}
        className="inline-grid min-h-[2.875rem] max-w-[16rem] shrink-0 rounded-xl border border-gray-300 bg-white px-3 py-0.5 text-left leading-snug"
      >
        <span className="truncate text-xs text-gray-500">{label}</span>
        <span className="truncate text-sm font-bold">{value || placeholder}</span>
      </button>
      {popup}
    </>
  );
}
