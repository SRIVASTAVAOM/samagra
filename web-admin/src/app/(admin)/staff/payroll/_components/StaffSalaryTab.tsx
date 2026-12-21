'use client';

import React from 'react';
import { Search, Pencil, X, Save } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { SalaryHead, StaffSalary, Field, Notice, inputCls, btnPrimary, btnSecondary, rupees, monthLabel, thisMonth, errText } from './shared';

type History = { id: number; effective_from: string; remarks: string | null; items: Array<{ headName: string; headType: string; amount: number }> };

/** Each staff member's monthly salary (head-wise, from a month) and bank details. */
export default function StaffSalaryTab({ heads, staff, reload }: { heads: SalaryHead[]; staff: StaffSalary[]; reload: () => Promise<void> }) {
  const [search, setSearch] = React.useState('');
  const [edit, setEdit] = React.useState<StaffSalary | null>(null);
  const q = search.trim().toLowerCase();
  const rows = q
    ? staff.filter((s) => [s.name, s.employee_code, s.designation].some((v) => String(v ?? '').toLowerCase().includes(q)))
    : staff;

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-3 p-4 border-b border-slate-100">
          <h2 className="text-sm font-bold text-[#0f1d3a] mr-auto">Staff salary <span className="ml-1 text-xs font-semibold text-slate-400">{staff.length} staff</span></h2>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or code"
              className="h-9 w-56 pl-9 pr-3 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#0060e0]" />
          </div>
        </div>
        {heads.filter((h) => h.is_active).length === 0 && (
          <div className="mx-4 mt-4 rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-800">
            Add salary heads first (Salary Heads tab).
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Staff</th>
                <th className="px-4 py-2.5">Bank A/c · IFSC</th>
                <th className="px-4 py-2.5">From</th>
                <th className="px-4 py-2.5 text-right">Earnings</th>
                <th className="px-4 py-2.5 text-right">Deductions</th>
                <th className="px-4 py-2.5 text-right">Net / month</th>
                <th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No staff found.</td></tr>
              ) : rows.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-900">{s.name}</div>
                    <div className="text-xs text-slate-500">{[s.employee_code, s.designation].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700 text-xs">
                    {s.bank_account_no ? `${s.bank_account_no} · ${s.bank_ifsc ?? '—'}` : <span className="text-slate-400">Not added</span>}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{s.structure ? monthLabel(s.structure.effectiveFrom) : '—'}</td>
                  {s.structure ? (
                    <>
                      <td className="px-4 py-2.5 text-right">{rupees(s.structure.gross)}</td>
                      <td className="px-4 py-2.5 text-right">{rupees(s.structure.deductions)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{rupees(s.structure.gross - s.structure.deductions)}</td>
                    </>
                  ) : (
                    <td colSpan={3} className="px-4 py-2.5 text-right">
                      <span className="inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700">Structure missing</span>
                    </td>
                  )}
                  <td className="px-4 py-2.5 text-right">
                    <button type="button" onClick={() => setEdit(s)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
                      <Pencil className="w-3 h-3" /> {s.structure ? 'Edit' : 'Add salary'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {edit && <SalaryDialog staff={edit} heads={heads} onClose={() => setEdit(null)} onSaved={async () => { await reload(); setEdit(null); }} />}
    </div>
  );
}

function SalaryDialog({ staff, heads, onClose, onSaved }: { staff: StaffSalary; heads: SalaryHead[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const current = new Map((staff.structure?.items ?? []).map((i) => [i.headId, i.amount]));
  // Active heads, plus any inactive head still in the current structure
  const shown = heads.filter((h) => h.is_active || current.has(h.id));
  const [amounts, setAmounts] = React.useState<Record<number, string>>(
    Object.fromEntries(shown.map((h) => [h.id, current.has(h.id) ? String(current.get(h.id)) : ''])));
  const [from, setFrom] = React.useState(staff.structure?.effectiveFrom ?? thisMonth());
  const [bankNo, setBankNo] = React.useState(staff.bank_account_no ?? '');
  const [ifsc, setIfsc] = React.useState(staff.bank_ifsc ?? '');
  const [remarks, setRemarks] = React.useState('');
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [msg, setMsg] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [history, setHistory] = React.useState<History[]>([]);

  React.useEffect(() => {
    let active = true;
    apiRequest<History[]>(`/payroll/staff/${staff.id}/structures`).then((h) => { if (active) setHistory(h); }).catch(() => {});
    return () => { active = false; };
  }, [staff.id]);

  const num = (v: string) => (v.trim() === '' ? 0 : Number(v));
  const earn = shown.filter((h) => h.head_type === 'EARNING').reduce((s, h) => s + (num(amounts[h.id] ?? '') || 0), 0);
  const ded = shown.filter((h) => h.head_type === 'DEDUCTION').reduce((s, h) => s + (num(amounts[h.id] ?? '') || 0), 0);

  const save = async () => {
    const e: Record<string, string> = {};
    if (!/^\d{4}-\d{2}$/.test(from)) e.from = 'Choose the month';
    for (const h of shown) {
      const v = amounts[h.id] ?? '';
      if (v.trim() !== '' && (!Number.isFinite(Number(v)) || Number(v) < 0)) e[`h${h.id}`] = 'Enter a valid amount';
    }
    const acc = bankNo.replace(/\s+/g, '');
    if (acc && !/^\d{6,20}$/.test(acc)) e.bankNo = 'Account no. must be 6 to 20 digits';
    const code = ifsc.trim().toUpperCase();
    if (code && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(code)) e.ifsc = 'IFSC must be 11 characters, like SBIN0001234';
    setErrors(e);
    if (Object.keys(e).length) { setMsg({ type: 'err', text: 'Please correct the highlighted fields.' }); return; }
    // With no salary yet and no amount typed, only the bank details are saved
    const sendItems = Boolean(staff.structure) || shown.some((h) => num(amounts[h.id] ?? '') > 0);
    setSaving(true);
    setMsg(null);
    try {
      await apiRequest(`/payroll/staff/${staff.id}/salary`, {
        method: 'PUT',
        body: JSON.stringify({
          effectiveFrom: from,
          items: sendItems ? shown.map((h) => ({ headId: h.id, amount: num(amounts[h.id] ?? '') })) : undefined,
          remarks: remarks.trim() || undefined,
          bankAccountNo: acc || null,
          bankIfsc: code || null,
        }),
      });
      await onSaved();
    } catch (err) {
      setMsg({ type: 'err', text: errText(err, 'Could not save. Try again.') });
    } finally {
      setSaving(false);
    }
  };

  const headInput = (h: SalaryHead) => (
    <Field key={h.id} label={`${h.name}${h.is_active ? '' : ' (off)'}`} error={errors[`h${h.id}`]}>
      <input inputMode="decimal" className={inputCls(errors[`h${h.id}`])} value={amounts[h.id] ?? ''} placeholder="0"
        onChange={(e) => setAmounts({ ...amounts, [h.id]: e.target.value.replace(/[^\d.]/g, '') })} />
    </Field>
  );

  return (
    <div role="dialog" aria-label={`Salary of ${staff.name}`} className="fixed inset-0 z-50 bg-slate-900/60 flex items-start justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-xl w-full max-w-3xl my-4">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
          <div>
            <div className="text-sm font-bold text-[#0f1d3a]">{staff.name}</div>
            <div className="text-xs text-slate-500">{[staff.employee_code, staff.designation].filter(Boolean).join(' · ')}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-lg hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>

        <div className="p-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Salary from month" required error={errors.from}>
              <input type="month" className={inputCls(errors.from)} value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Remarks">
                <input className={inputCls()} value={remarks} maxLength={300} placeholder="Increment, new joining…" onChange={(e) => setRemarks(e.target.value)} />
              </Field>
            </div>
          </div>
          <p className="text-xs text-slate-500 -mt-3">A new month keeps the old salary for earlier months. The same month replaces that month&apos;s salary.</p>

          <div>
            <div className="text-xs font-bold text-slate-500 uppercase mb-2">Earnings</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">{shown.filter((h) => h.head_type === 'EARNING').map(headInput)}</div>
          </div>
          <div>
            <div className="text-xs font-bold text-slate-500 uppercase mb-2">Deductions</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">{shown.filter((h) => h.head_type === 'DEDUCTION').map(headInput)}</div>
          </div>
          <div className="flex flex-wrap gap-6 text-sm rounded-lg bg-slate-50 px-4 py-3">
            <span>Earnings: <b>{rupees(earn)}</b></span>
            <span>Deductions: <b>{rupees(ded)}</b></span>
            <span>Net / month: <b className="text-[#0060e0]">{rupees(earn - ded)}</b></span>
          </div>

          <div>
            <div className="text-xs font-bold text-slate-500 uppercase mb-2">Bank details</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Bank account no." error={errors.bankNo}>
                <input inputMode="numeric" className={inputCls(errors.bankNo)} value={bankNo} maxLength={24}
                  onChange={(e) => setBankNo(e.target.value.replace(/[^\d ]/g, ''))} />
              </Field>
              <Field label="IFSC code" error={errors.ifsc}>
                <input className={inputCls(errors.ifsc)} value={ifsc} maxLength={11} placeholder="SBIN0001234"
                  onChange={(e) => setIfsc(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
              </Field>
            </div>
          </div>

          <Notice msg={msg} />
          <div className="flex gap-3">
            <button type="button" disabled={saving} onClick={() => void save()} className={btnPrimary}>
              <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save salary'}
            </button>
            <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
          </div>

          {history.length > 0 && (
            <div className="border-t border-slate-100 pt-4">
              <div className="text-xs font-bold text-slate-500 uppercase mb-2">Salary history</div>
              <ul className="space-y-1.5 text-xs text-slate-600">
                {history.map((h) => {
                  const g = h.items.filter((i) => i.headType === 'EARNING').reduce((s, i) => s + i.amount, 0);
                  const d = h.items.filter((i) => i.headType === 'DEDUCTION').reduce((s, i) => s + i.amount, 0);
                  return (
                    <li key={h.id}>
                      <b>{monthLabel(h.effective_from)}</b> — Net {rupees(g - d)} ({h.items.map((i) => `${i.headName} ${rupees(i.amount)}`).join(', ') || 'no heads'})
                      {h.remarks ? ` · ${h.remarks}` : ''}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
