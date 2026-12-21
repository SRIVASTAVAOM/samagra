'use client';

import React from 'react';
import { RefreshCw } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { fmtDateTime, monthLabel, errText } from './shared';

type Log = {
  id: number; created_at: string; user_identifier: string | null; user_name: string | null; action: string; field: string | null;
  old_value: string | null; new_value: string | null; details: Record<string, unknown> | null; month: string | null; staff_name: string | null;
};

const ACTIONS: Record<string, string> = {
  HEAD_ADD: 'Head added', HEAD_UPDATE: 'Head changed', STRUCTURE_SAVE: 'Salary structure saved', BANK_UPDATE: 'Bank detail changed',
  GENERATE: 'Sheet made', REFETCH: 'Attendance fetched again', REFETCH_ALL: 'Attendance fetched again (all)',
  DAYS_EDIT: 'Payable days edited', DAYS_AUTO: 'Days back to attendance', AMOUNT_EDIT: 'Amount edited', AMOUNT_AUTO: 'Amount back to calculated',
  FINALIZE: 'Month locked', UNLOCK: 'Month unlocked', PAYMENT: 'Payment status',
};
const FIELDS: Record<string, string> = { bank_account_no: 'Bank account no.', bank_ifsc: 'IFSC', payable_days: 'Payable days', payment_status: 'Payment', is_active: 'Active', sort_order: 'Order', prorate: 'By days', name: 'Name', net: 'Net', status: 'Status' };

/** Who changed what, from which login id, and when. */
export default function LogTab() {
  const [month, setMonth] = React.useState('');
  const [rows, setRows] = React.useState<Log[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');

  const load = React.useCallback(async (m: string) => {
    setLoading(true);
    setError('');
    try {
      setRows(await apiRequest<Log[]>(`/payroll/logs${m ? `?month=${m}` : ''}`));
    } catch (e) {
      setError(errText(e, 'Could not load the activity log'));
    } finally {
      setLoading(false);
    }
  }, []);
  React.useEffect(() => {
    const t = setTimeout(() => { void load(month); }, 0);
    return () => clearTimeout(t);
  }, [month, load]);

  const detail = (r: Log) => {
    const d = r.details ?? {};
    const bits: string[] = [];
    if (d.reason) bits.push(`Reason: ${String(d.reason)}`);
    if (d.netOld !== undefined && d.netNew !== undefined) bits.push(`Net ${String(d.netOld)} → ${String(d.netNew)}`);
    if (d.payableDaysOld !== undefined) bits.push(`Days ${String(d.payableDaysOld)} → ${String(d.payableDaysNew)}`);
    if (d.paidOn) bits.push(`Paid on ${String(d.paidOn)} · ${String(d.mode ?? '')}${d.ref ? ` · ${String(d.ref)}` : ''}`);
    if (d.added !== undefined) bits.push(`New staff: ${String(d.added)}`);
    if (d.updated !== undefined) bits.push(`Updated: ${String(d.updated)}`);
    if (d.head) bits.push(`Head: ${String(d.head)}`);
    if (d.note) bits.push(String(d.note));
    return bits.join(' · ');
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center gap-3 p-4 border-b border-slate-100">
        <h2 className="text-sm font-bold text-[#0f1d3a] mr-auto">Activity log <span className="ml-1 text-xs font-semibold text-slate-400">latest 300</span></h2>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month"
          className="h-9 px-3 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#0060e0]" />
        {month && <button type="button" onClick={() => setMonth('')} className="text-xs font-semibold text-[#0060e0] cursor-pointer">All months</button>}
        <button type="button" onClick={() => void load(month)} aria-label="Refresh" className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer"><RefreshCw className="w-4 h-4" /></button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
            <tr>
              <th className="px-4 py-2.5">Date &amp; time</th>
              <th className="px-4 py-2.5">Changed by (login id)</th>
              <th className="px-4 py-2.5">Action</th>
              <th className="px-4 py-2.5">Staff / month</th>
              <th className="px-4 py-2.5">What</th>
              <th className="px-4 py-2.5">Old → New</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
            ) : error ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-red-600">{error}</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No changes recorded yet.</td></tr>
            ) : rows.map((r) => (
              <tr key={r.id} className="align-top">
                <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">{fmtDateTime(r.created_at)}</td>
                <td className="px-4 py-2.5">
                  <div className="font-medium text-slate-900">{r.user_name ?? '—'}</div>
                  <div className="text-xs text-slate-500">{r.user_identifier ?? ''}</div>
                </td>
                <td className="px-4 py-2.5 text-slate-700">{ACTIONS[r.action] ?? r.action}</td>
                <td className="px-4 py-2.5 text-slate-700">
                  {r.staff_name ?? '—'}
                  {r.month && <div className="text-xs text-slate-500">{monthLabel(r.month)}</div>}
                </td>
                <td className="px-4 py-2.5 text-slate-700">
                  {r.field ? FIELDS[r.field] ?? r.field : '—'}
                  {detail(r) && <div className="text-xs text-slate-500">{detail(r)}</div>}
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap">
                  {r.old_value !== null || r.new_value !== null
                    ? <><span className="text-slate-500">{r.old_value ?? '—'}</span> → <span className="font-semibold text-slate-900">{r.new_value ?? '—'}</span></>
                    : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
