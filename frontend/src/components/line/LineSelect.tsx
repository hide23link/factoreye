/**
 * ラインの部品の選択欄。ブラウザの選択欄は文字を折り返せず、長いラインや号機の名前が切れるので、
 * 選んでいる名前を自分で出し（折り返す）、その上に透明な選択欄を重ねる（押すと、いつもの一覧が開く）。
 *
 * 【誰が使うか】同じフォルダの部品。
 */
import { SELECT } from "./line-style";

interface Props {
  label: string;
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  onChange: (value: string) => void;
  /** 並べ方（幅の指定） */
  className?: string;
}

export function LineSelect({ label, value, options, onChange, className = "" }: Props) {
  const shown = options.find((option) => option.value === value)?.label ?? options[0]?.label;
  return (
    <div className={`${SELECT} relative flex items-center gap-1 focus-within:ring-2 focus-within:ring-[#1668d6] ${className}`}>
      <span aria-hidden="true" className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {shown}
      </span>
      <span aria-hidden="true">▾</span>
      <select aria-label={label} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
