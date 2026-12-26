'use client';

/** Types, formatting and small UI pieces of the Management panel. API: /management/* */
import React, { createContext, useContext } from 'react';
import { ApiError } from '@/lib/api';

export type Session = { id: string; label: string; start_date: string; end_date: string | null; is_current: boolean };

export type MgMe = {
  identifier: string;
  full_name: string | null;
  designation: string | null;
  school_name: string;
  school_code: string;
  sessions: Session[];
  feesEnabled: boolean;
};

type Ctx = { me: MgMe | null; sessionId: string; setSessionId: (id: string) => void };
export const MgContext = createContext<Ctx>({ me: null, sessionId: '', setSessionId: () => {} });
export const useMg = () => useContext(MgContext);

/** Query string with the chosen session plus extra params (empty values left out). */
export function qs(params: Record<string, string | number | null | undefined>) {
  const p = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p.set(k, String(v)); });
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const rupees = (n: number | string | null | undefined) =>
  `₹${Math.round(Number(n || 0)).toLocaleString('en-IN')}`;

export const num = (n: number | string | null | undefined) => Number(n || 0).toLocaleString('en-IN');

export const todayIso = () => {
  const d = new Date(Date.now() + 330 * 60000);
  return d.toISOString().slice(0, 10);
};

export const monthStartIso = () => `${todayIso().slice(0, 8)}01`;

export const fmtDate = (v: string | null | undefined) => {
  if (!v) return '—';
  const d = new Date(`${v.slice(0, 10)}T00:00:00`);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : v;
};

export const fmtDateTime = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export const errText = (e: unknown) => {
  if (e instanceof ApiError) {
    const details = Array.isArray(e.details) && e.details.length ? `: ${e.details.join('; ')}` : '';
    return `${e.message}${details}`;
  }
  return e instanceof Error ? e.message : 'Something went wrong';
};

export const inputCls = 'w-full text-sm h-10 px-3 rounded-md border border-slate-300 bg-white text-slate-900 placeholder:text-slate-500 focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 focus:outline-none';
export const btn = 'h-9 px-3.5 rounded-md text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-default';
export const btnPrimary = `${btn} bg-indigo-600 hover:bg-indigo-700 text-white`;
export const btnGhost = `${btn} border border-slate-300 bg-white hover:bg-slate-50 text-slate-800`;

/** Table cells, shared by every table of the panel. */
export const th = 'px-4 py-2.5 text-[13px] font-semibold text-slate-600 whitespace-nowrap';
export const td = 'px-4 py-2.5 whitespace-nowrap';
export const tr = 'border-t border-slate-200';

export function PageTitle({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl sm:text-[28px] leading-tight font-bold tracking-tight text-slate-900">{title}</h1>
        {sub && <p className="text-sm text-slate-600 mt-1">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function Card({ children, title, className = '' }: { children: React.ReactNode; title?: string; className?: string }) {
  return (
    <section className={`bg-white rounded-md border border-slate-300 ${className}`}>
      {title && <h2 className="px-4 py-3 text-base font-bold text-slate-900">{title}</h2>}
      {children}
    </section>
  );
}

/** One ruled strip of figures, like a totals line in a register. */
export function Figures({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-slate-200 rounded-md border border-slate-300 overflow-hidden grid grid-cols-2 lg:flex gap-px [&>*]:flex-1 [&>*:first-child]:col-span-2">
      {children}
    </div>
  );
}

export function Stat({ label, value, hint, tone = 'slate', onClick }: {
  label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'slate' | 'emerald' | 'amber' | 'rose'; onClick?: () => void;
}) {
  const tones = { slate: 'text-slate-900', emerald: 'text-emerald-700', amber: 'text-amber-700', rose: 'text-rose-700' };
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick}
      className={`text-left bg-white px-4 py-3.5 min-w-0 ${onClick ? 'cursor-pointer hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600' : ''}`}>
      <div className="text-[13px] text-slate-600">{label}</div>
      <div className={`text-xl sm:text-2xl font-bold tabular-nums tracking-tight mt-0.5 ${tones[tone]}`}>{value}</div>
      {hint && <div className="text-[13px] text-slate-600 mt-0.5">{hint}</div>}
    </Tag>
  );
}

/** Thin horizontal bar; width is a share of 100. */
export function Bar({ percent, className = 'bg-indigo-500' }: { percent: number; className?: string }) {
  return (
    <span className="block h-1.5 w-full bg-slate-200" aria-hidden="true">
      <span className={`block h-full ${className}`} style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
    </span>
  );
}

export function Notice({ kind, children }: { kind: 'error' | 'ok' | 'info'; children: React.ReactNode }) {
  const c = kind === 'error' ? 'bg-rose-50 border-rose-300 text-rose-800'
    : kind === 'ok' ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'bg-amber-50 border-amber-300 text-amber-900';
  return <div role={kind === 'error' ? 'alert' : 'status'} className={`px-4 py-3 rounded-md border text-sm ${c}`}>{children}</div>;
}

export function StatusBadge({ active, labels = ['Active', 'Inactive'] }: { active: boolean; labels?: [string, string] }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap ${active ? 'text-emerald-700' : 'text-rose-700'}`}>
      <span className={`w-2 h-2 ${active ? 'bg-emerald-600' : 'border-2 border-rose-600'}`} aria-hidden="true" />
      {active ? labels[0] : labels[1]}
    </span>
  );
}

/** Small word beside a name, such as Admin or TC. */
export function Mark({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'emerald' | 'amber' }) {
  const c = tone === 'emerald' ? 'bg-emerald-100 text-emerald-800' : tone === 'amber' ? 'bg-amber-100 text-amber-900' : 'bg-indigo-100 text-indigo-700';
  return <span className={`px-1.5 py-0.5 rounded-sm text-xs font-semibold whitespace-nowrap ${c}`}>{children}</span>;
}

/** Make inactive / Make active button of a student, staff or admin row. */
export function StatusButton({ active, name, onClick }: { active: boolean; name: string; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-label={`${active ? 'Make inactive' : 'Make active'}: ${name}`}
      className={`h-9 px-3 rounded-md border bg-white text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${active
        ? 'border-slate-300 text-slate-800 hover:border-rose-600 hover:text-rose-700' : 'border-emerald-600 text-emerald-700 hover:bg-emerald-50'}`}>
      {active ? 'Make inactive' : 'Make active'}
    </button>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: {
  value: T; onChange: (v: T) => void; items: Array<{ value: T; label: string }>;
}) {
  return (
    <div className="flex gap-6 overflow-x-auto border-b border-slate-300">
      {items.map((i) => (
        <button key={i.value} onClick={() => onChange(i.value)} aria-pressed={value === i.value}
          className={`shrink-0 h-11 text-sm border-b-[3px] cursor-pointer transition-colors ${value === i.value
            ? 'border-purple-500 text-slate-900 font-bold' : 'border-transparent text-slate-600 font-medium hover:text-slate-900'}`}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="px-4 py-12 text-center text-sm text-slate-600">{children}</div>;
}
