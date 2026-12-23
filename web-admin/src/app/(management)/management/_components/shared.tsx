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

export const inputCls = 'w-full text-sm px-3 py-2 rounded-lg border border-slate-200 bg-white focus:ring-2 focus:ring-indigo-500 focus:outline-none';
export const btn = 'px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50';
export const btnPrimary = `${btn} bg-indigo-600 hover:bg-indigo-500 text-white`;
export const btnGhost = `${btn} bg-slate-100 hover:bg-slate-200 text-slate-700`;

export function PageTitle({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
      <div>
        <h1 className="text-lg sm:text-xl font-black text-slate-900">{title}</h1>
        {sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`bg-white rounded-2xl border border-slate-200 ${className}`}>{children}</div>;
}

export function Stat({ label, value, hint, tone = 'slate', onClick }: {
  label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'slate' | 'indigo' | 'emerald' | 'amber' | 'rose'; onClick?: () => void;
}) {
  const tones = {
    slate: 'text-slate-900', indigo: 'text-indigo-700', emerald: 'text-emerald-700', amber: 'text-amber-700', rose: 'text-rose-700',
  };
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick}
      className={`text-left bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 ${onClick ? 'hover:border-indigo-300 hover:shadow-sm cursor-pointer transition' : ''}`}>
      <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`text-xl sm:text-2xl font-black mt-1 ${tones[tone]}`}>{value}</div>
      {hint && <div className="text-[11px] text-slate-500 mt-0.5">{hint}</div>}
    </Tag>
  );
}

export function Notice({ kind, children }: { kind: 'error' | 'ok' | 'info'; children: React.ReactNode }) {
  const c = kind === 'error' ? 'bg-rose-50 border-rose-200 text-rose-700'
    : kind === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-50 border-slate-200 text-slate-600';
  return <div className={`p-3 rounded-lg border text-xs ${c}`}>{children}</div>;
}

export function StatusBadge({ active, labels = ['Active', 'Inactive'] }: { active: boolean; labels?: [string, string] }) {
  return (
    <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
      {active ? labels[0] : labels[1]}
    </span>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: {
  value: T; onChange: (v: T) => void; items: Array<{ value: T; label: string }>;
}) {
  return (
    <div className="flex gap-1 overflow-x-auto pb-1 -mx-1 px-1">
      {items.map((i) => (
        <button key={i.value} onClick={() => onChange(i.value)}
          className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${value === i.value
            ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'}`}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="py-10 text-center text-sm text-slate-400">{children}</div>;
}
