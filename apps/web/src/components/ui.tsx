import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { X } from "lucide-react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "ghost" | "danger";
const variants: Record<Variant, string> = {
  primary: "bg-brand-700 text-white hover:bg-brand-600 disabled:bg-stone-300",
  secondary: "bg-white text-stone-800 border border-stone-300 hover:bg-stone-100 disabled:text-stone-400",
  ghost: "text-stone-700 hover:bg-stone-100 disabled:text-stone-400",
  danger: "bg-red-700 text-white hover:bg-red-800 disabled:bg-stone-300",
};

export function Button({ variant = "primary", className, loading, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className={cx("inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-colors", variants[variant], className)}
    >
      {loading ? <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden /> : null}
      {children}
    </button>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("rounded-2xl border border-stone-200 bg-white p-4 shadow-sm", className)}>{children}</div>;
}

export function Field({ label, hint, error, children, id }: { label: string; hint?: string; error?: string | null; children: ReactNode; id: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-stone-700">{label}</label>
      {children}
      {hint && !error ? <p className="text-xs text-stone-500">{hint}</p> : null}
      {error ? <p className="text-xs text-red-700" role="alert">{error}</p> : null}
    </div>
  );
}

const inputCls = "min-h-10 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm placeholder:text-stone-400 focus:border-brand-500 focus:outline-none";

export function TextInput({ label, hint, error, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string | null }) {
  const id = useId();
  return <Field id={id} label={label} hint={hint} error={error}><input id={id} {...props} className={cx(inputCls, props.className)} /></Field>;
}

export function TextArea({ label, hint, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  const id = useId();
  return <Field id={id} label={label} hint={hint}><textarea id={id} {...props} className={cx(inputCls, "min-h-24 py-2", props.className)} /></Field>;
}

export function Select({ label, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const id = useId();
  return <Field id={id} label={label}><select id={id} {...props} className={cx(inputCls, props.className)}>{children}</select></Field>;
}

/** Escolha entre poucas opções, com botões (acessível como grupo de rádio). */
export function Segmented<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium text-stone-700">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={String(o.value)} type="button" role="radio" aria-checked={value === o.value} title={o.title} onClick={() => onChange(o.value)}
            className={cx("min-h-10 rounded-xl border px-3 text-sm", value === o.value ? "border-brand-700 bg-brand-50 font-medium text-brand-700" : "border-stone-300 bg-white text-stone-700 hover:bg-stone-100")}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Chips({ label, values, options, onChange }: { label: string; values: string[]; options: { value: string; label: string }[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-sm font-medium text-stone-700">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = values.includes(o.value);
          return (
            <button key={o.value} type="button" aria-pressed={on} onClick={() => onChange(on ? values.filter((v) => v !== o.value) : [...values, o.value])}
              className={cx("min-h-9 rounded-full border px-3 text-sm", on ? "border-brand-700 bg-brand-700 text-white" : "border-stone-300 bg-white text-stone-700 hover:bg-stone-100")}>
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function Modal({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title}
      className="m-auto w-[min(100%-2rem,32rem)] rounded-2xl p-0 shadow-xl backdrop:bg-stone-900/40">
      {open ? (
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
            <h2 className="text-base font-semibold">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Fechar" className="rounded-lg p-2 hover:bg-stone-100"><X className="size-4" /></button>
          </div>
          <div className="overflow-y-auto p-4">{children}</div>
        </div>
      ) : null}
    </dialog>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{children}</p> : null;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-stone-300 p-8 text-center">
      <p className="font-medium text-stone-700">{title}</p>
      {children ? <div className="mt-2 text-sm text-stone-500">{children}</div> : null}
    </div>
  );
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle ? <p className="text-sm text-stone-500">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Spinner() {
  return <div className="flex justify-center p-8"><span className="size-6 animate-spin rounded-full border-2 border-brand-700 border-t-transparent" aria-label="Carregando" /></div>;
}

export { cx };

/** Aviso de versão de testes, exibido quando o servidor está no modo beta. */
export function BetaBanner({ beta }: { beta?: boolean }) {
  if (!beta) return null;
  return (
    <div role="note" className="bg-amber-100 px-4 py-2 text-center text-xs text-amber-900">
      <strong className="font-semibold">Beta</strong> · versão de testes para convidados. Pode ter instabilidades; você pode exportar seus dados a qualquer momento em Conta.
    </div>
  );
}
