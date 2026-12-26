'use client';

/**
 * Today's expense for the Management panel: dashboard panel and the evening popup (after 3 PM, once a day; the
 * server decides when it is due). Nothing is shown when the Daily Expense module is off for the school.
 */
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { apiRequest, getCurrentUser } from '@/lib/api';
import { Bar, btnGhost, btnPrimary } from './shared';

export type HeadTotal = { head_id: number; head: string; total: number; count: number; percent: number };
type Today = { date: string; total: number; count: number; heads: HeadTotal[]; popup: boolean };
const ExpenseContext = createContext<Today | null>(null);
export const useTodayExpense = () => useContext(ExpenseContext);

export const inr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
export const entries = (n: number) => `${n.toLocaleString('en-IN')} ${n === 1 ? 'entry' : 'entries'}`;
const CHECK_EVERY = 5 * 60_000;

function HeadBars({ heads }: { heads: HeadTotal[] }) {
  const max = heads[0]?.total || 1;
  return (
    <ul className="space-y-2.5">
      {heads.map((x) => (
        <li key={x.head_id}>
          <div className="flex justify-between gap-3 text-sm mb-1"><span className="text-slate-900 min-w-0 truncate">{x.head}</span><b className="tabular-nums">{inr(x.total)}</b></div>
          <Bar percent={(100 * x.total) / max} />
        </li>
      ))}
    </ul>
  );
}

export function ExpenseProvider({ children }: { children: React.ReactNode }) {
  const [today, setToday] = useState<Today | null>(null);
  const [open, setOpen] = useState(false);

  const check = useCallback(async () => {
    if (!getCurrentUser()?.roles?.includes('MANAGEMENT')) return;
    try {
      const t = await apiRequest<Today>('/management-expenses/today');
      setToday(t);
      if (t.popup) {
        setOpen(true);
        await apiRequest('/management-expenses/popup-seen', { method: 'POST' });
      }
    } catch { /* module off, or no connection: try again at the next check */ }
  }, []);

  useEffect(() => {
    const visible = () => { if (document.visibilityState === 'visible') void check(); };
    const first = setTimeout(() => void check(), 0);
    const timer = setInterval(visible, CHECK_EVERY);
    document.addEventListener('visibilitychange', visible);
    return () => { clearTimeout(first); clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [check]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open]);

  return (
    <ExpenseContext.Provider value={today}>
      {children}
      {open && today && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/60">
          <div role="dialog" aria-modal="true" aria-label="Today's expense" className="bg-white w-full sm:max-w-md rounded-t-md sm:rounded-md border-t-4 border-indigo-800 shadow-xl p-6">
            <h2 className="text-lg font-bold text-slate-900">Today&apos;s expense</h2>
            <Link href="/management/expenses" onClick={() => setOpen(false)} className="block mt-2 text-4xl font-bold tracking-tight tabular-nums text-slate-900 hover:underline">{inr(today.total)}</Link>
            <p className="text-sm text-slate-600 mt-1 mb-5">{entries(today.count)} so far</p>
            <HeadBars heads={today.heads.slice(0, 3)} />
            <div className="flex justify-end gap-2 mt-6">
              <button type="button" className={btnGhost} onClick={() => setOpen(false)}>Close</button>
              <Link href="/management/expenses" autoFocus onClick={() => setOpen(false)} className={`${btnPrimary} inline-flex items-center`}>See details</Link>
            </div>
          </div>
        </div>
      )}
    </ExpenseContext.Provider>
  );
}

/** Dashboard panel: today's total, opens the detail page. */
export function ExpensePanel() {
  const today = useTodayExpense();
  if (!today) return null;
  return (
    <Link href="/management/expenses" className="group grid sm:grid-cols-2 bg-white rounded-md border border-slate-300 hover:bg-slate-50">
      <div className="p-5 sm:p-6">
        <h2 className="text-base font-bold text-slate-900">Today&apos;s expense</h2>
        <div className="text-3xl font-bold tracking-tight tabular-nums text-slate-900 mt-2">{inr(today.total)}</div>
        <p className="text-sm text-slate-600 mt-1 flex items-center gap-1">{today.count ? entries(today.count) : 'Nothing entered yet'}, see details <ChevronRight className="w-4 h-4" aria-hidden="true" /></p>
      </div>
      {today.heads.length > 0 && <div className="p-5 sm:p-6 border-t sm:border-t-0 sm:border-l border-slate-300"><HeadBars heads={today.heads.slice(0, 3)} /></div>}
    </Link>
  );
}
