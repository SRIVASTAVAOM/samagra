'use client';

import React from 'react';
import { RefreshCw, Lock, Unlock, Printer, ChevronDown, ChevronUp, RotateCcw, Check, X, Download } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import {
  MonthSheet, PayrollLine, SalaryHead, Notice, inputCls, btnPrimary, btnSecondary, rupees, monthLabel, thisMonth, todayIso,
  fmtDateTime, fmtDate, errText,
} from './shared';

export type School = { name: string; logoUrl: string; address: string; phone: string };

/** Monthly salary sheet: fetch attendance, edit days/amounts, lock, mark paid, print. */
export default function MonthlyTab({ heads, school }: { heads: SalaryHead[]; school: School }) {
  const [month, setMonth] = React.useState(thisMonth);
  const [data, setData] = React.useState<MonthSheet | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [open, setOpen] = React.useState<number | null>(null);
  const [unlocking, setUnlocking] = React.useState(false);
  const [reason, setReason] = React.useState('');
  const [printing, setPrinting] = React.useState(false);

  const load = React.useCallback(async (m: string) => {
    setLoading(true);
    try {
      setData(await apiRequest<MonthSheet>(`/payroll/months/${m}`));
    } catch (e) {
      setMsg({ type: 'err', text: errText(e, 'Could not load the salary sheet') });
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const t = setTimeout(() => { void load(month); }, 0);
    return () => clearTimeout(t);
  }, [month, load]);
  const changeMonth = (m: string) => { setOpen(null); setUnlocking(false); setMsg(null); setMonth(m); };

  const run = async (fn: () => Promise<unknown>, okText: string | ((r: unknown) => string)) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fn();
      await load(month);
      setMsg({ type: 'ok', text: typeof okText === 'function' ? okText(r) : okText });
      return true;
    } catch (e) {
      setMsg({ type: 'err', text: errText(e, 'Could not save. Try again.') });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const generate = (refetch: boolean) => run(
    () => apiRequest<{ added: number; updated: number }>(`/payroll/months/${month}/generate`, { method: 'POST', body: JSON.stringify({ refetch }) }),
    (r) => {
      const x = r as { added: number; updated: number };
      return refetch ? `Attendance fetched again for ${x.updated} staff${x.added ? `, ${x.added} new staff added` : ''}` : `Sheet made for ${x.added} staff`;
    });

  const sheet = data?.sheet ?? null;
  const final = sheet?.status === 'FINAL';
  const lines = data?.lines ?? [];
  const total = lines.reduce((t, l) => ({ gross: t.gross + l.gross, ded: t.ded + l.deductions, net: t.net + l.net }), { gross: 0, ded: 0, net: 0 });
  const paidCount = lines.filter((l) => l.payment_status === 'PAID').length;

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="block text-xs font-semibold text-slate-600 mb-1">Month</span>
            <input type="month" value={month} max={thisMonth()} onChange={(e) => changeMonth(e.target.value || thisMonth())}
              className="h-10 px-3 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#0060e0]" />
          </label>
          {sheet && (
            <span className={`h-8 inline-flex items-center px-3 rounded-full text-xs font-semibold ${final ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              {final ? 'Final (locked)' : 'Draft'}
            </span>
          )}
          <div className="flex flex-wrap gap-2 ml-auto">
            {!loading && !sheet && (
              <button type="button" disabled={busy} className={btnPrimary} onClick={() => void generate(false)}>
                <Download className="w-4 h-4" /> Fetch attendance &amp; make sheet
              </button>
            )}
            {sheet && !final && (
              <>
                <button type="button" disabled={busy} className={btnSecondary} onClick={() => void generate(true)}
                  title="Reads attendance and salary again. Days you typed by hand stay.">
                  <RefreshCw className="w-4 h-4" /> Fetch attendance again
                </button>
                <button type="button" disabled={busy || !lines.length} className={btnPrimary}
                  onClick={() => { if (window.confirm(`Lock the salary of ${monthLabel(month)}? No changes after locking.`)) void run(() => apiRequest(`/payroll/months/${month}/finalize`, { method: 'POST', body: '{}' }), 'Month locked'); }}>
                  <Lock className="w-4 h-4" /> Lock (Final)
                </button>
              </>
            )}
            {final && (
              <>
                <button type="button" disabled={busy} className={btnSecondary} onClick={() => setUnlocking(!unlocking)}>
                  <Unlock className="w-4 h-4" /> Unlock
                </button>
                <button type="button" disabled={!lines.length} className={btnPrimary} onClick={() => setPrinting(true)}>
                  <Printer className="w-4 h-4" /> Print salary sheet
                </button>
              </>
            )}
          </div>
        </div>

        {final && sheet && (
          <p className="text-xs text-slate-500">Locked{sheet.finalized_by_name ? ` by ${sheet.finalized_by_name}` : ''}{sheet.finalized_at ? ` on ${fmtDateTime(sheet.finalized_at)}` : ''}. Paid {paidCount} of {lines.length}.</p>
        )}
        {!final && sheet && (
          <p className="text-xs text-slate-500">
            Payable days = days in month − absent − 0.5 × half day. Approved leave and unmarked days are not cut. Days typed by hand stay when you fetch again.
          </p>
        )}

        {unlocking && (
          <div className="flex flex-wrap items-end gap-3 rounded-lg bg-amber-50 border border-amber-200 p-3">
            <label className="block flex-1 min-w-60">
              <span className="block text-xs font-semibold text-amber-800 mb-1">Reason for unlocking *</span>
              <input className={inputCls()} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
            </label>
            <button type="button" disabled={busy || reason.trim().length < 3} className={btnPrimary}
              onClick={async () => { if (await run(() => apiRequest(`/payroll/months/${month}/unlock`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) }), 'Month unlocked')) { setUnlocking(false); setReason(''); } }}>
              Unlock month
            </button>
          </div>
        )}
        <Notice msg={msg} />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-slate-100">
          <h2 className="text-sm font-bold text-[#0f1d3a] mr-auto">
            Salary sheet — {monthLabel(month)} <span className="ml-1 text-xs font-semibold text-slate-400">{lines.length} staff</span>
          </h2>
          {lines.length > 0 && (
            <span className="text-xs text-slate-600">Gross {rupees(total.gross)} · Deductions {rupees(total.ded)} · <b>Net {rupees(total.net)}</b></span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Staff</th>
                <th className="px-4 py-2.5 whitespace-nowrap">P / A / L / HD</th>
                <th className="px-4 py-2.5">Payable days</th>
                <th className="px-4 py-2.5 text-right">Gross</th>
                <th className="px-4 py-2.5 text-right">Deductions</th>
                <th className="px-4 py-2.5 text-right">Net</th>
                {final && <th className="px-4 py-2.5">Payment</th>}
                <th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
              ) : !sheet ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No sheet for this month yet. Use “Fetch attendance &amp; make sheet”.</td></tr>
              ) : lines.map((l) => (
                <LineRow key={l.id} line={l} final={final} busy={busy} heads={heads} expanded={open === l.id}
                  onToggle={() => setOpen(open === l.id ? null : l.id)} run={run} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {printing && data && <PrintDialog data={data} school={school} onClose={() => setPrinting(false)} />}
    </div>
  );
}

function LineRow({ line: l, final, busy, heads, expanded, onToggle, run }: {
  line: PayrollLine; final: boolean; busy: boolean; heads: SalaryHead[]; expanded: boolean; onToggle: () => void;
  run: (fn: () => Promise<unknown>, okText: string) => Promise<boolean>;
}) {
  // Typed value while editing; null shows the saved days
  const [draftDays, setDraftDays] = React.useState<string | null>(null);
  const days = draftDays ?? String(l.payable_days);
  const [amounts, setAmounts] = React.useState<Record<number, string>>({});
  const [addHead, setAddHead] = React.useState('');
  const [pay, setPay] = React.useState({ paidOn: todayIso(), mode: 'BANK', ref: '' });

  const saveDays = () => {
    const v = Number(days);
    setDraftDays(null);
    if (days.trim() === '' || !Number.isFinite(v) || v === l.payable_days) return;
    void run(() => apiRequest(`/payroll/lines/${l.id}/days`, { method: 'PATCH', body: JSON.stringify({ payableDays: v }) }), `Days changed for ${l.staff_name}`);
  };
  const saveAmount = (headId: number, value: string, name: string) => {
    const v = Number(value);
    if (value.trim() === '' || !Number.isFinite(v) || v < 0) return;
    void run(() => apiRequest(`/payroll/lines/${l.id}/items/${headId}`, { method: 'PATCH', body: JSON.stringify({ amount: v }) }), `${name} changed for ${l.staff_name}`);
  };
  const missingHeads = heads.filter((h) => h.is_active && !l.items.some((i) => i.headId === h.id));

  return (
    <>
      <tr className="hover:bg-slate-50/60 align-top">
        <td className="px-4 py-2.5">
          <div className="font-medium text-slate-900">{l.staff_name}</div>
          <div className="text-xs text-slate-500">{[l.employee_code, l.designation].filter(Boolean).join(' · ')}</div>
          {l.items.length === 0 && <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700">Structure missing</span>}
        </td>
        <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{l.present_days} / {l.absent_days} / {l.leave_days} / {l.half_days}</td>
        <td className="px-4 py-2.5 whitespace-nowrap">
          {final ? (
            <span>{l.payable_days} / {l.days_in_month}</span>
          ) : (
            <div className="flex items-center gap-1.5">
              <input aria-label={`Payable days of ${l.staff_name}`} inputMode="decimal" value={days} disabled={busy}
                onChange={(e) => setDraftDays(e.target.value.replace(/[^\d.]/g, ''))} onBlur={saveDays}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                className="w-16 h-8 px-2 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#0060e0]" />
              <span className="text-xs text-slate-400">/ {l.days_in_month}</span>
              {l.days_source === 'MANUAL' && (
                <button type="button" title="Back to attendance days" disabled={busy}
                  onClick={() => void run(() => apiRequest(`/payroll/lines/${l.id}/days/auto`, { method: 'POST', body: '{}' }), `Days reset for ${l.staff_name}`)}
                  className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-violet-50 text-violet-700 text-[11px] font-semibold cursor-pointer">
                  Manual <RotateCcw className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </td>
        <td className="px-4 py-2.5 text-right">{rupees(l.gross)}</td>
        <td className="px-4 py-2.5 text-right">{rupees(l.deductions)}</td>
        <td className="px-4 py-2.5 text-right font-semibold">{rupees(l.net)}</td>
        {final && (
          <td className="px-4 py-2.5 whitespace-nowrap">
            {l.payment_status === 'PAID' ? (
              <div>
                <span className="inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700">Paid</span>
                <div className="text-xs text-slate-500 mt-0.5">{l.paid_on ? fmtDate(l.paid_on) : ''} · {l.payment_mode}{l.payment_ref ? ` · ${l.payment_ref}` : ''}</div>
              </div>
            ) : <span className="inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600">Unpaid</span>}
          </td>
        )}
        <td className="px-4 py-2.5 text-right">
          <button type="button" onClick={onToggle} aria-expanded={expanded}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
            {final ? 'Details' : 'Edit'} {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </td>
      </tr>
      {expanded && (
        <tr className="bg-slate-50/70">
          <td colSpan={8} className="px-4 py-3">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {(['EARNING', 'DEDUCTION'] as const).map((type) => (
                <div key={type}>
                  <div className="text-xs font-bold text-slate-500 uppercase mb-2">{type === 'EARNING' ? 'Earnings' : 'Deductions'}</div>
                  <table className="w-full text-sm">
                    <tbody>
                      {l.items.filter((i) => i.headType === type).map((i) => (
                        <tr key={i.headId}>
                          <td className="py-1 pr-2">{i.headName}<span className="ml-1 text-xs text-slate-400">({i.prorate ? 'by days' : 'fixed'}, full {rupees(i.fullAmount)})</span></td>
                          <td className="py-1 w-40 text-right">
                            {final ? rupees(i.amount) : (
                              <input aria-label={`${i.headName} amount`} inputMode="decimal" disabled={busy}
                                value={amounts[i.headId] ?? String(i.amount)}
                                onChange={(e) => setAmounts({ ...amounts, [i.headId]: e.target.value.replace(/[^\d.]/g, '') })}
                                onBlur={(e) => { if (Number(e.target.value) !== i.amount) saveAmount(i.headId, e.target.value, i.headName); setAmounts((a) => { const n = { ...a }; delete n[i.headId]; return n; }); }}
                                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                                className="w-28 h-8 px-2 rounded-lg border border-slate-200 text-sm text-right outline-none focus:border-[#0060e0]" />
                            )}
                          </td>
                          <td className="py-1 w-24 text-right">
                            {i.isManual && !final && (
                              <button type="button" title="Back to calculated amount" disabled={busy}
                                onClick={() => void run(() => apiRequest(`/payroll/lines/${l.id}/items/${i.headId}/auto`, { method: 'POST', body: '{}' }), `${i.headName} reset for ${l.staff_name}`)}
                                className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-violet-50 text-violet-700 text-[11px] font-semibold cursor-pointer">
                                Manual <RotateCcw className="w-3 h-3" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>

            {!final && missingHeads.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 mt-3 text-sm">
                <span className="text-xs text-slate-500">Add a head for this month only:</span>
                <select value={addHead} onChange={(e) => setAddHead(e.target.value)} className="h-8 px-2 rounded-lg border border-slate-200 text-xs">
                  <option value="">Choose head</option>
                  {missingHeads.map((h) => <option key={h.id} value={h.id}>{h.name} ({h.head_type === 'EARNING' ? 'earning' : 'deduction'})</option>)}
                </select>
                {addHead && (
                  <input aria-label="Amount" inputMode="decimal" placeholder="Amount" className="w-28 h-8 px-2 rounded-lg border border-slate-200 text-sm"
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      const h = missingHeads.find((x) => String(x.id) === addHead);
                      if (h) { saveAmount(h.id, (e.target as HTMLInputElement).value, h.name); setAddHead(''); }
                    }} />
                )}
                {addHead && <span className="text-xs text-slate-400">Press Enter to add</span>}
              </div>
            )}

            {final && (
              <div className="flex flex-wrap items-end gap-3 mt-4 pt-3 border-t border-slate-200">
                {l.payment_status === 'PAID' ? (
                  <button type="button" disabled={busy} className={btnSecondary}
                    onClick={() => { if (window.confirm(`Mark ${l.staff_name}'s salary as unpaid?`)) void run(() => apiRequest(`/payroll/lines/${l.id}/payment`, { method: 'PATCH', body: JSON.stringify({ status: 'UNPAID' }) }), `${l.staff_name} marked unpaid`); }}>
                    <X className="w-4 h-4" /> Mark unpaid
                  </button>
                ) : (
                  <>
                    <label className="block"><span className="block text-xs font-semibold text-slate-600 mb-1">Paid on *</span>
                      <input type="date" className="h-9 px-2 rounded-lg border border-slate-200 text-sm" value={pay.paidOn} max={todayIso()} onChange={(e) => setPay({ ...pay, paidOn: e.target.value })} />
                    </label>
                    <label className="block"><span className="block text-xs font-semibold text-slate-600 mb-1">Mode *</span>
                      <select className="h-9 px-2 rounded-lg border border-slate-200 text-sm" value={pay.mode} onChange={(e) => setPay({ ...pay, mode: e.target.value })}>
                        <option value="BANK">Bank</option><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="CHEQUE">Cheque</option>
                      </select>
                    </label>
                    <label className="block"><span className="block text-xs font-semibold text-slate-600 mb-1">Reference</span>
                      <input className="h-9 px-2 rounded-lg border border-slate-200 text-sm w-44" value={pay.ref} maxLength={100} placeholder="UTR / cheque no." onChange={(e) => setPay({ ...pay, ref: e.target.value })} />
                    </label>
                    <button type="button" disabled={busy || !pay.paidOn} className={btnPrimary}
                      onClick={() => void run(() => apiRequest(`/payroll/lines/${l.id}/payment`, { method: 'PATCH', body: JSON.stringify({ status: 'PAID', paidOn: pay.paidOn, mode: pay.mode, ref: pay.ref.trim() || null }) }), `${l.staff_name} marked paid`)}>
                      <Check className="w-4 h-4" /> Mark paid {rupees(l.net)}
                    </button>
                  </>
                )}
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

/** Choose staff (all ticked) and bank columns (ticked), then print the A4 landscape sheet. */
function PrintDialog({ data, school, onClose }: { data: MonthSheet; school: School; onClose: () => void }) {
  const [picked, setPicked] = React.useState<Set<number>>(() => new Set(data.lines.map((l) => l.id)));
  const [bank, setBank] = React.useState(true);
  const [preview, setPreview] = React.useState(false);
  const all = picked.size === data.lines.length;
  const chosen = data.lines.filter((l) => picked.has(l.id));
  const earnHeads = data.heads.filter((h) => h.head_type === 'EARNING');
  const dedHeads = data.heads.filter((h) => h.head_type === 'DEDUCTION');
  const amt = (l: PayrollLine, headId: number) => l.items.find((i) => i.headId === headId)?.amount ?? 0;
  const sum = (f: (l: PayrollLine) => number) => chosen.reduce((s, l) => s + f(l), 0);
  const toggle = (id: number) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const printDate = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const cell = 'border border-slate-500 px-1.5 py-1';

  return (
    <>
      <style>{`
        @media print {
          @page { size: A4 landscape; margin: 8mm; }
          body * { visibility: hidden !important; }
          .salary-print, .salary-print * { visibility: visible !important; }
          .salary-print { position: fixed; inset: 0; padding: 0; }
        }
      `}</style>
      <div role="dialog" aria-label="Print salary sheet" className="fixed inset-0 z-50 bg-slate-900/60 flex items-start justify-center p-4 overflow-y-auto">
        <div className="bg-white rounded-xl w-full max-w-6xl my-4">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-slate-100">
            <span className="text-sm font-bold text-[#0f1d3a] mr-auto">Print salary sheet — {monthLabel(data.month)}</span>
            {preview ? (
              <>
                <button type="button" className={btnSecondary} onClick={() => setPreview(false)}>Back</button>
                <button type="button" className={btnPrimary} onClick={() => window.print()}><Printer className="w-4 h-4" /> Print</button>
              </>
            ) : (
              <button type="button" disabled={!chosen.length} className={btnPrimary} onClick={() => setPreview(true)}>
                <Printer className="w-4 h-4" /> Preview ({chosen.length})
              </button>
            )}
            <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
          </div>

          {!preview ? (
            <div className="p-4 space-y-3">
              <div className="flex flex-wrap gap-6 text-sm">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" className="w-4 h-4" checked={all}
                    onChange={() => setPicked(all ? new Set() : new Set(data.lines.map((l) => l.id)))} />
                  Select all ({picked.size} of {data.lines.length} selected)
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" className="w-4 h-4" checked={bank} onChange={() => setBank(!bank)} />
                  Print bank details
                </label>
              </div>
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
                    <tr><th className="px-3 py-2 w-10"></th><th className="px-3 py-2">Staff</th><th className="px-3 py-2">Days</th>
                      <th className="px-3 py-2 text-right">Gross</th><th className="px-3 py-2 text-right">Deductions</th><th className="px-3 py-2 text-right">Net</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.lines.map((l) => (
                      <tr key={l.id} className={picked.has(l.id) ? '' : 'text-slate-400'}>
                        <td className="px-3 py-2"><input type="checkbox" className="w-4 h-4" aria-label={`Print ${l.staff_name}`} checked={picked.has(l.id)} onChange={() => toggle(l.id)} /></td>
                        <td className="px-3 py-2">{l.staff_name}{l.employee_code ? ` · ${l.employee_code}` : ''}{l.items.length === 0 && <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-amber-50 text-amber-700">Structure missing</span>}</td>
                        <td className="px-3 py-2">{l.payable_days} / {l.days_in_month}</td>
                        <td className="px-3 py-2 text-right">{rupees(l.gross)}</td>
                        <td className="px-3 py-2 text-right">{rupees(l.deductions)}</td>
                        <td className="px-3 py-2 text-right font-semibold">{rupees(l.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="salary-print p-4 text-slate-900 bg-white">
              <div className="flex items-center gap-3 border-b-2 border-slate-800 pb-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {school.logoUrl ? <img src={school.logoUrl} alt="" className="w-14 h-14 object-contain" /> : <div className="w-14" />}
                <div className="flex-1 text-center">
                  <div className="text-xl font-bold uppercase leading-tight">{school.name || 'School Name'}</div>
                  {(school.address || school.phone) && <div className="text-xs">{[school.address, school.phone].filter(Boolean).join(' · ')}</div>}
                </div>
                <div className="w-14" />
              </div>
              <div className="flex items-center justify-between my-2 text-sm">
                <div className="text-base font-bold tracking-wide">SALARY SHEET — {monthLabel(data.month).toUpperCase()}</div>
                <div><span className="font-semibold">Print date:</span> {printDate}</div>
              </div>
              <table className="w-full border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-100">
                    <th className={cell}>#</th>
                    <th className={`${cell} text-left`}>Staff</th>
                    {bank && <th className={`${cell} text-left`}>Bank A/c</th>}
                    {bank && <th className={`${cell} text-left`}>IFSC</th>}
                    <th className={`${cell} text-left`}>Designation</th>
                    <th className={cell}>Days</th>
                    {earnHeads.map((h) => <th key={h.head_id} className={`${cell} text-right`}>{h.head_name}</th>)}
                    <th className={`${cell} text-right`}>Gross</th>
                    {dedHeads.map((h) => <th key={h.head_id} className={`${cell} text-right`}>{h.head_name}</th>)}
                    <th className={`${cell} text-right`}>Deductions</th>
                    <th className={`${cell} text-right`}>Net</th>
                  </tr>
                </thead>
                <tbody>
                  {chosen.map((l, idx) => (
                    <tr key={l.id}>
                      <td className={`${cell} text-center`}>{idx + 1}</td>
                      <td className={cell}>{l.staff_name}{l.employee_code ? <div className="text-[10px] text-slate-600">{l.employee_code}</div> : null}</td>
                      {bank && <td className={cell}>{l.bank_account_no ?? '—'}</td>}
                      {bank && <td className={cell}>{l.bank_ifsc ?? '—'}</td>}
                      <td className={cell}>{l.designation ?? '—'}</td>
                      <td className={`${cell} text-center`}>{l.payable_days}</td>
                      {earnHeads.map((h) => <td key={h.head_id} className={`${cell} text-right`}>{rupees(amt(l, h.head_id))}</td>)}
                      <td className={`${cell} text-right font-semibold`}>{rupees(l.gross)}</td>
                      {dedHeads.map((h) => <td key={h.head_id} className={`${cell} text-right`}>{rupees(amt(l, h.head_id))}</td>)}
                      <td className={`${cell} text-right`}>{rupees(l.deductions)}</td>
                      <td className={`${cell} text-right font-bold`}>{rupees(l.net)}</td>
                    </tr>
                  ))}
                  <tr className="bg-slate-100 font-bold">
                    <td className={cell}></td>
                    <td className={cell}>Total ({chosen.length})</td>
                    {bank && <td className={cell}></td>}
                    {bank && <td className={cell}></td>}
                    <td className={cell}></td>
                    <td className={cell}></td>
                    {earnHeads.map((h) => <td key={h.head_id} className={`${cell} text-right`}>{rupees(sum((l) => amt(l, h.head_id)))}</td>)}
                    <td className={`${cell} text-right`}>{rupees(sum((l) => l.gross))}</td>
                    {dedHeads.map((h) => <td key={h.head_id} className={`${cell} text-right`}>{rupees(sum((l) => amt(l, h.head_id)))}</td>)}
                    <td className={`${cell} text-right`}>{rupees(sum((l) => l.deductions))}</td>
                    <td className={`${cell} text-right`}>{rupees(sum((l) => l.net))}</td>
                  </tr>
                </tbody>
              </table>
              <div className="grid grid-cols-3 gap-4 mt-12 text-center text-xs">
                <div className="border-t border-slate-800 pt-1 font-semibold">Prepared By</div>
                <div className="border-t border-slate-800 pt-1 font-semibold">Accountant</div>
                <div className="border-t border-slate-800 pt-1 font-semibold">Principal</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
