'use client';

/**
 * Small, plain UI pieces shared by the fee screens: panels, buttons, form
 * fields, tabs, a dialog for confirmations and short forms, toasts and a
 * simple data table for reports.
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------
export function PageHeader({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div className="min-w-0">
        <h1 className="text-[22px] font-bold tracking-tight text-[#1F1F1F]">{title}</h1>
        {sub && <p className="text-sm text-slate-500 mt-1">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Panel({ title, actions, children, className, bodyClass }: {
  title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; bodyClass?: string;
}) {
  return (
    <section className={cx('bg-white rounded-[20px] shadow-[0_4px_24px_rgba(75,73,172,0.06)] overflow-hidden', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-[#F0F1FA]">
          {title && <h2 className="flex items-center gap-2 text-[15px] font-semibold text-[#1F1F1F]"><span aria-hidden className="h-4 w-1 rounded-full bg-[#4B49AC]" />{title}</h2>}
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx('p-5', bodyClass, bodyClass?.includes('p-0') && 'overflow-x-auto')}>{children}</div>
    </section>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-slate-500 py-6 text-center">{children}</p>;
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'error' | 'warn' | 'ok'; children: React.ReactNode }) {
  const tone = {
    info: 'bg-slate-50 border-slate-200 text-slate-700',
    error: 'bg-red-50 border-red-200 text-red-800',
    warn: 'bg-amber-50 border-amber-200 text-amber-900',
    ok: 'bg-emerald-50 border-emerald-200 text-emerald-900',
  }[kind];
  return <div role={kind === 'error' ? 'alert' : undefined} className={cx('border rounded-xl px-4 py-2.5 text-sm', tone)}>{children}</div>;
}

export function Tag({ tone = 'neutral', children }: { tone?: 'neutral' | 'ok' | 'bad' | 'hold' | 'info'; children: React.ReactNode }) {
  const t = {
    neutral: 'bg-slate-100 text-slate-700',
    ok: 'bg-emerald-50 text-emerald-800',
    bad: 'bg-red-50 text-red-700',
    hold: 'bg-amber-50 text-amber-800',
    info: 'bg-sky-50 text-sky-800',
  }[tone];
  return <span className={cx('inline-block rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap', t)}>{children}</span>;
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------
type BtnKind = 'primary' | 'secondary' | 'danger' | 'link';
export function Btn({ kind = 'secondary', size = 'md', className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: BtnKind; size?: 'sm' | 'md' | 'lg' }) {
  const k = {
    primary: 'bg-[#4B49AC] text-white hover:bg-[#3f3d99] border border-[#4B49AC] shadow-[0_4px_12px_rgba(75,73,172,0.25)]',
    secondary: 'bg-white text-[#4B49AC] border border-[#DCDDF5] hover:bg-[#F5F7FF]',
    danger: 'bg-white text-red-700 border border-red-200 hover:bg-red-50',
    link: 'text-sky-700 underline underline-offset-2 decoration-sky-300 hover:decoration-sky-700 px-0 py-0 border-0 bg-transparent',
  }[kind];
  const s = kind === 'link' ? 'text-sm' : { sm: 'px-3 py-1 text-xs', md: 'px-4 py-2 text-sm', lg: 'px-5 py-2.5 text-sm' }[size];
  return (
    <button type="button" {...p}
      className={cx('rounded-lg font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7978E9]', k, s, className)} />
  );
}

export const inputCls = 'w-full rounded-lg border border-[#E4E6F2] bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#7978E9] focus:outline-none focus:ring-4 focus:ring-[#7978E9]/15 disabled:bg-slate-50 disabled:text-slate-400';

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cx('flex flex-col gap-1', className)}>
      <span className="text-xs font-semibold text-slate-600">{label}</span>
      {children}
      {hint && <span className="text-xs text-slate-400">{hint}</span>}
    </label>
  );
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} {...p} className={cx(inputCls, className)} />;
});

export function Select({ className, children, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={cx(inputCls, 'pr-8', className)}>{children}</select>;
}

export function Tabs<T extends string>({ value, onChange, items, numbered, done }: { value: T; onChange: (v: T) => void; items: [T, string][]; numbered?: boolean; done?: ReadonlySet<T> }) {
  return (
    <div className="mb-5">
      <div role="tablist" className="flex flex-wrap gap-1 rounded-2xl bg-white p-1.5 shadow-[0_2px_10px_rgba(75,73,172,0.06)]">
        {items.map(([k, label], i) => {
          const on = value === k;
          const ok = !!done?.has(k);
          return (
            <button key={k} role="tab" aria-selected={on} type="button" onClick={() => onChange(k)}
              className={cx('flex items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm transition-colors cursor-pointer',
                on ? 'bg-[#4B49AC] text-white font-semibold shadow-[0_4px_12px_rgba(75,73,172,0.25)]' : 'text-slate-600 hover:bg-[#F5F7FF] hover:text-[#4B49AC]')}>
              {numbered && (
                <span className={cx('grid h-5 w-5 place-items-center rounded-full text-[11px] font-bold',
                  on ? 'bg-white/20 text-white' : ok ? 'bg-emerald-100 text-emerald-700' : 'bg-[#ECEFFF] text-[#4B49AC]')}>
                  {ok ? <Check size={12} strokeWidth={3} aria-label="done" /> : i + 1}
                </span>
              )}
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------
type Toast = { id: number; text: string; error?: boolean };
const ToastCtx = createContext<(text: string, error?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, error?: boolean) => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s, { id, text, error }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), error ? 6000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 no-print" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} role="status" className={cx('rounded-md px-4 py-2.5 text-sm shadow-md max-w-sm', t.error ? 'bg-red-700 text-white' : 'bg-slate-900 text-white')}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------------------------------------------------------------------------
// Dialog: confirmation or a short form. Resolves with the field values or null.
// ---------------------------------------------------------------------------
export type DialogField = { name: string; label: string; type?: 'text' | 'number' | 'date' | 'textarea' | 'select'; value?: string; required?: boolean; options?: [string, string][]; placeholder?: string; readOnly?: boolean };
type DialogReq = { heading: string; text?: React.ReactNode; fields?: DialogField[]; confirm?: string; danger?: boolean; cancel?: string | null };
type DialogState = DialogReq & { resolve: (v: Record<string, string> | null) => void };

const DialogCtx = createContext<(r: DialogReq) => Promise<Record<string, string> | null>>(async () => null);
export const useDialog = () => useContext(DialogCtx);

export function DialogProvider({ children }: { children: React.ReactNode }) {
  const [d, setD] = useState<DialogState | null>(null);
  const ask = useCallback((r: DialogReq) => new Promise<Record<string, string> | null>((resolve) => setD({ ...r, resolve })), []);
  return (
    <DialogCtx.Provider value={ask}>
      {children}
      {d && <DialogView d={d} onClose={(v) => { d.resolve(v); setD(null); }} />}
    </DialogCtx.Provider>
  );
}

function DialogView({ d, onClose }: { d: DialogState; onClose: (v: Record<string, string> | null) => void }) {
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries((d.fields ?? []).map((f) => [f.name, f.value ?? ''])));
  const first = useRef<HTMLElement | null>(null);
  useEffect(() => {
    first.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(null); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const missing = (d.fields ?? []).some((f) => f.required && !vals[f.name]?.trim());
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 no-print" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(null); }}>
      <form role="dialog" aria-modal="true" aria-label={d.heading} className="w-full max-w-md rounded-lg bg-white shadow-xl"
        onSubmit={(e) => { e.preventDefault(); if (!missing) onClose(vals); }}>
        <div className="flex items-start justify-between gap-4 px-5 pt-4">
          <h2 className="text-base font-semibold text-slate-900">{d.heading}</h2>
          <button type="button" onClick={() => onClose(null)} aria-label="Close" className="text-slate-400 hover:text-slate-700"><X size={18} /></button>
        </div>
        <div className="px-5 py-3 space-y-3">
          {d.text && <div className="text-sm text-slate-600">{d.text}</div>}
          {(d.fields ?? []).map((f, i) => (
            <Field key={f.name} label={f.label}>
              {f.type === 'textarea' ? (
                <textarea ref={i === 0 ? (el) => { first.current = el; } : undefined} rows={3} className={inputCls} value={vals[f.name]} placeholder={f.placeholder}
                  onChange={(e) => setVals({ ...vals, [f.name]: e.target.value })} />
              ) : f.type === 'select' ? (
                <Select value={vals[f.name]} onChange={(e) => setVals({ ...vals, [f.name]: e.target.value })}>
                  {(f.options ?? []).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
              ) : (
                <Input ref={i === 0 ? (el) => { first.current = el; } : undefined} type={f.type ?? 'text'} value={vals[f.name]} placeholder={f.placeholder} readOnly={f.readOnly}
                  onFocus={(e) => f.readOnly && e.currentTarget.select()} onChange={(e) => setVals({ ...vals, [f.name]: e.target.value })} />
              )}
            </Field>
          ))}
        </div>
        <div className="flex justify-end gap-2 px-5 pb-4 pt-1">
          {d.cancel !== null && <Btn onClick={() => onClose(null)}>{d.cancel ?? 'Cancel'}</Btn>}
          <Btn type="submit" kind={d.danger ? 'danger' : 'primary'} disabled={missing}>{d.confirm ?? 'Confirm'}</Btn>
        </div>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Report table: columns inferred from rows; numeric-looking money columns right-aligned
// ---------------------------------------------------------------------------
export function DataTable({ rows, money = [], labels = {}, hide = [] }: { rows: any[]; money?: string[]; labels?: Record<string, string>; hide?: string[] }) {
  if (!rows.length) return <Empty>No records for the selected filters.</Empty>;
  const cols = Object.keys(rows[0]).filter((c) => !hide.includes(c));
  const fmtInr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const total = (c: string) => rows.reduce((a, r) => a + Number(r[c] || 0), 0);
  const head = (c: string) => labels[c] ?? c.replace(/_/g, ' ').replace(/^\w/, (x) => x.toUpperCase());
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-[#F5F7FF]">
            {cols.map((c) => <th key={c} className={cx('px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap', money.includes(c) ? 'text-right' : 'text-left')}>{head(c)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
              {cols.map((c) => (
                <td key={c} className={cx('px-3 py-1.5 whitespace-nowrap', money.includes(c) && 'text-right tabular-nums')}>
                  {r[c] === null || r[c] === undefined ? '' : money.includes(c) ? fmtInr.format(Number(r[c])) : String(r[c])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {money.length > 0 && rows.length > 1 && (
          <tfoot>
            <tr className="border-t-2 border-slate-200 font-semibold">
              {cols.map((c, i) => (
                <td key={c} className={cx('px-3 py-2 whitespace-nowrap', money.includes(c) && 'text-right tabular-nums')}>
                  {money.includes(c) ? fmtInr.format(total(c)) : i === 0 ? 'Total' : ''}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
