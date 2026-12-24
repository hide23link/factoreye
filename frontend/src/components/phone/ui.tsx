/**
 * スマホの画面で共通に使う、小さな部品（画面の枠・行のボタン・選択肢・数の入力など）。
 * 文字は本文 14px、押す所は 44px 以上。色は theme.css の変数（暗い・明るいの両方）。
 *
 * 【誰が使うか】components/phone の各画面。
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

import { isImeComposing } from "../../lib/ime";
import { back, usePhoneNav } from "./nav";

export type ButtonTone = "plain" | "primary" | "danger" | "on";

const TONE: Record<ButtonTone, string> = {
  plain: "border-gray-300 bg-white text-gray-900",
  primary: "border-blue-600 bg-blue-600 font-bold text-white",
  danger: "border-red-500 bg-white text-red-600",
  on: "border-2 border-blue-600 bg-blue-50 font-bold text-blue-700",
};

export function Button({
  children,
  onClick,
  tone = "plain",
  disabled,
  label,
  pressed,
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  tone?: ButtonTone;
  disabled?: boolean;
  label?: string;
  pressed?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={pressed}
      className={`min-h-[46px] min-w-[44px] rounded-[10px] border px-3 py-1 text-sm disabled:opacity-40 ${TONE[tone]} ${className}`}
    >
      {children}
    </button>
  );
}

/** 画面 1 枚: 上の帯（奥の画面では「‹ 戻る」と見出し、下のメニューの画面では header）と中身 */
export function Screen({ title, header, children, bottom = 90 }: { title: string; header?: ReactNode; children: ReactNode; bottom?: number }) {
  const deep = usePhoneNav((s) => s.stack.length > 0);
  return (
    <>
      <header className="sticky top-0 z-30 flex min-h-14 items-center gap-2 border-b border-gray-200 bg-white px-2.5 py-1">
        {deep ? (
          <>
            <Button onClick={back}>‹ 戻る</Button>
            <h1 className="min-w-0 flex-1 text-base font-bold leading-snug [overflow-wrap:anywhere]">{title}</h1>
          </>
        ) : (
          (header ?? <h1 className="min-w-0 flex-1 text-base font-bold">{title}</h1>)
        )}
      </header>
      <main className="px-2.5 pt-2.5" style={{ paddingBottom: bottom }}>
        {children}
      </main>
    </>
  );
}

export const Stack = ({ children, className = "" }: { children: ReactNode; className?: string }) => <div className={`mb-2 flex flex-col gap-2 ${className}`}>{children}</div>;
export const Head = ({ children, className = "text-gray-500" }: { children: ReactNode; className?: string }) => <h2 className={`mx-0.5 mb-1.5 mt-4 text-[13px] font-bold ${className}`}>{children}</h2>;
export const Say = ({ children }: { children: ReactNode }) => <p className="mx-0.5 mb-2.5 mt-0.5 text-sm">{children}</p>;
export const Hint = ({ children }: { children: ReactNode }) => <p className="mx-0.5 mb-2 mt-0.5 text-xs text-gray-500">{children}</p>;
const intoView = (element: HTMLElement | null) => element?.scrollIntoView?.({ block: "nearest" });
export const ErrorText = ({ children }: { children: ReactNode }) =>
  children ? (
    <p ref={intoView} role="alert" className="mx-0.5 mb-2 scroll-mt-16 text-sm text-red-600">
      {children}
    </p>
  ) : null;
export const Loading = () => <Say>読み込み中...</Say>;

/** 押すと次の画面や操作に進む 1 行 */
export function Row({
  title,
  sub,
  icon,
  right = "›",
  onClick,
  disabled,
  tone = "plain",
}: {
  title: ReactNode;
  sub?: ReactNode;
  icon?: string;
  right?: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: "plain" | "danger";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-14 w-full items-center gap-2.5 rounded-[10px] border border-gray-300 bg-white px-2.5 py-1 text-left text-sm disabled:opacity-40"
    >
      {icon && (
        <span aria-hidden="true" className="w-7 flex-none text-center text-lg text-blue-600">
          {icon}
        </span>
      )}
      <span className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${tone === "danger" ? "text-red-600" : ""}`}>
        {title}
        {sub ? <span className="block text-xs text-gray-500">{sub}</span> : null}
      </span>
      <span aria-hidden="true" className="flex-none text-lg text-gray-500">
        {right}
      </span>
    </button>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-3.5">
      <span className="mb-1 block text-[13px] text-gray-500">{label}</span>
      {children}
    </div>
  );
}

export const INPUT = "min-h-[46px] w-full rounded-[10px] border border-gray-300 bg-white px-2.5 text-base text-gray-900";

/** いくつかの中から 1 つ選ぶ（ボタンを並べる） */
export function Choices<Value extends string | number | boolean>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<{ value: Value; label: string }>;
  value: Value | null;
  onChange: (value: Value) => void;
}) {
  return (
    <Field label={label}>
      <div role="group" aria-label={label} className="flex flex-wrap gap-2">
        {options.map((option) => (
          <Button key={String(option.value)} tone={option.value === value ? "on" : "plain"} pressed={option.value === value} onClick={() => onChange(option.value)} className="flex-[1_1_30%]">
            {option.value === value ? "✓ " : ""}
            {option.label}
          </Button>
        ))}
      </div>
    </Field>
  );
}

/** 文字の入力。欄を離れたとき（Enter でも）に、変わっていれば onDone を呼ぶ。required なら空にできない */
export function TextInput({
  label,
  value,
  onDone,
  placeholder,
  maxLength = 100,
  type = "text",
  required,
}: {
  label: string;
  value: string;
  onDone: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  type?: "text" | "url" | "password";
  required?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = draft.trim();
    if (required && !next) setDraft(value);
    else if (next !== value) onDone(next);
  };
  return (
    <Field label={label}>
      <input
        type={type}
        aria-label={label}
        value={draft}
        placeholder={placeholder}
        maxLength={maxLength}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => event.key === "Enter" && !isImeComposing(event) && commit()}
        className={INPUT}
      />
    </Field>
  );
}

const round = (value: number) => Math.round(value * 1000) / 1000;

/**
 * 数の入力（− ＋ と、直接の入力）。空欄は null（使わない・自動）。マイナスを使える欄は ± で正負を替える（iPhone の数字キーボードに無い）。
 * 続けて押したとき、前の保存の値が遅れて届いても、入力欄を戻さない。
 */
export function Stepper({
  label,
  value,
  onChange,
  step = 1,
  min = -Infinity,
  max = Infinity,
  start = 0,
  unit,
  empty = "なし",
  required,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  step?: number;
  min?: number;
  max?: number;
  /** 空欄で − ＋ を押したときの最初の値 */
  start?: number;
  unit?: string;
  empty?: string;
  required?: boolean;
}) {
  const [draft, setDraft] = useState(value === null ? "" : String(value));
  // 送って、まだ value に届いていない値（古い順）
  const sent = useRef<(number | null)[]>([]);
  useEffect(() => {
    const at = sent.current.indexOf(value);
    if (at >= 0) sent.current = sent.current.slice(at + 1);
    else sent.current = [];
    // 自分が送った途中の値なら、入力欄はそのまま。ほかで変わった・保存に失敗して戻ったときは、合わせる
    if (at < 0 || sent.current.length === 0) setDraft(value === null ? "" : String(value));
  }, [value]);
  const latest = () => (sent.current.length > 0 ? sent.current[sent.current.length - 1] : value);
  const clamp = (next: number) => round(Math.min(max, Math.max(min, next)));
  const commit = (text: string) => {
    const next = text.trim() === "" ? null : Number(text);
    if ((next === null && required) || (next !== null && !Number.isFinite(next))) return setDraft(value === null ? "" : String(value));
    const fixed = next === null ? null : clamp(next);
    setDraft(fixed === null ? "" : String(fixed));
    if (fixed === latest()) return;
    sent.current.push(fixed);
    onChange(fixed);
  };
  const by = (direction: -1 | 1) => () => commit(String(draft === "" ? clamp(start) : clamp(Number(draft) + direction * step)));
  const title = unit ? `${label}（${unit}）` : label;
  return (
    <Field label={title}>
      <div className="flex items-center gap-1.5">
        <Button label={`${label}を減らす`} onClick={by(-1)} className="w-14 flex-none text-xl">
          −
        </Button>
        <input
          type="number"
          inputMode="decimal"
          aria-label={label}
          value={draft}
          placeholder={empty}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => commit(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && commit(event.currentTarget.value)}
          className={`${INPUT} min-w-0 flex-1 text-center font-bold`}
        />
        <Button label={`${label}を増やす`} onClick={by(1)} className="w-14 flex-none text-xl">
          ＋
        </Button>
        {min < 0 && (
          <Button label={`${label}の正負を替える`} disabled={!Number(draft)} onClick={() => commit(String(-Number(draft)))} className="flex-none text-lg">
            ±
          </Button>
        )}
      </div>
    </Field>
  );
}
