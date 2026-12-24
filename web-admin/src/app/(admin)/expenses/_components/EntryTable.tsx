'use client';

import React from 'react';
import { X } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import EntryForm from './EntryForm';
import { btnSecondary, Context, errText, Expense, fmtDateTime, inputCls, inr, linkBtn, td, th, voucherNo } from './shared';

type Log = { id: number; action: 'EDIT' | 'CANCEL'; reason: string; old_values: { head: string; bus_no: string | null; detail: string; paid_to: string | null; amount: number } | null; user_name: string | null; created_at: string };

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  React.useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-slate-900/50 p-4 sm:pt-20">
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-3xl rounded-xl bg-white p-5">
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold text-[#0f1d3a]">{title}</h2><button type="button" aria-label="Close" className="rounded p-1.5 hover:bg-slate-100 cursor-pointer" onClick={onClose}><X className="h-5 w-5" /></button></div>
        {children}
      </div>
    </div>
  );
}

function CancelForm({ entry, onDone }: { entry: Expense; onDone: () => void }) {
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError('');
      try { await apiRequest(`/expenses/${entry.id}/cancel`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) }); onDone(); } catch (x) { setError(errText(x, 'Could not cancel')); setBusy(false); }
    }}>
      <p className="text-sm text-slate-700">{entry.head}, {entry.detail}, <b>{inr(entry.amount)}</b>. It stays in the list as cancelled and is not counted in any total. This cannot be undone.</p>
      <label className="block text-sm text-slate-600">Reason<input required minLength={3} maxLength={300} className={`${inputCls} mt-1 block h-10 w-full`} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button type="submit" disabled={busy} className="h-10 rounded-lg bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60 cursor-pointer">{busy ? 'Please wait' : 'Cancel this entry'}</button>
    </form>
  );
}

function History({ entry }: { entry: Expense }) {
  const [logs, setLogs] = React.useState<Log[] | null>(null);
  const [error, setError] = React.useState('');
  React.useEffect(() => { let on = true; apiRequest<Log[]>(`/expenses/${entry.id}/history`).then((r) => { if (on) setLogs(r); }).catch((e) => { if (on) setError(errText(e, 'Could not load')); }); return () => { on = false; }; }, [entry.id]);
  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  return (
    <ul className="divide-y divide-slate-200 text-sm">
      {logs?.map((l) => (
        <li key={l.id} className="py-3"><b>{l.action === 'EDIT' ? 'Edited' : 'Cancelled'}</b> by {l.user_name}, {fmtDateTime(l.created_at)}<div>Reason: {l.reason}</div>
          {l.old_values && <div className="text-slate-600">Before: {[l.old_values.head, l.old_values.bus_no, l.old_values.detail, l.old_values.paid_to, inr(l.old_values.amount)].filter(Boolean).join(', ')}</div>}</li>))}
      {!logs && <li className="py-3 text-slate-500">Loading</li>}
    </ul>
  );
}

export default function EntryTable({ rows, ctx, today, onVoucher, onChanged, empty }: { rows: Expense[]; ctx: Context; today: string; onVoucher: (e: Expense) => void; onChanged: (text: string) => void; empty: string }) {
  const [open, setOpen] = React.useState<{ kind: 'edit' | 'cancel' | 'history'; entry: Expense } | null>(null);
  const close = React.useCallback(() => setOpen(null), []);
  return (
    <>
      <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Voucher</th><th className={th}>Head</th><th className={th}>Detail</th><th className={th}>Paid to</th><th className={th}>Bill</th><th className={`${th} text-right`}>Amount</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id} className={`border-t border-slate-100 ${e.is_cancelled ? 'bg-slate-50' : ''}`}>
              <td className={`${td} tabular-nums`}>{voucherNo(e.voucher_no)}</td>
              <td className={`${td} font-semibold`}>{e.head}{e.bus_no && <div className="text-xs font-normal text-slate-600">Bus {e.bus_no}</div>}</td>
              <td className={`${td} min-w-48`}>{e.detail}{e.is_cancelled && <div className="text-xs text-red-700">Cancelled: {e.cancel_reason}</div>}</td>
              <td className={td}>{e.paid_to}</td>
              <td className={td}>{e.bill_url && <a href={e.bill_url} target="_blank" rel="noopener noreferrer" className={linkBtn}>View</a>}</td>
              <td className={`${td} text-right font-semibold tabular-nums ${e.is_cancelled ? 'text-slate-500 line-through' : ''}`}>{inr(e.amount)}</td>
              <td className={td}><div className="flex justify-end gap-1.5 whitespace-nowrap">
                {(e.edited || e.is_cancelled) && <button type="button" className={`${btnSecondary} h-8 px-2.5`} onClick={() => setOpen({ kind: 'history', entry: e })}>Changes</button>}
                {!e.is_cancelled && e.expense_date === today && <button type="button" className={`${btnSecondary} h-8 px-2.5`} onClick={() => setOpen({ kind: 'edit', entry: e })}>Edit</button>}
                {!e.is_cancelled && <button type="button" className={`${btnSecondary} h-8 px-2.5`} onClick={() => setOpen({ kind: 'cancel', entry: e })}>Cancel</button>}
                <button type="button" className={`${btnSecondary} h-8 px-2.5`} onClick={() => onVoucher(e)}>Voucher</button></div></td>
            </tr>))}
          {!rows.length && <tr><td colSpan={7} className={`${td} py-8 text-center text-slate-500`}>{empty}</td></tr>}
        </tbody></table></div>
      {open && (
        <Dialog title={`${open.kind === 'edit' ? 'Edit' : open.kind === 'cancel' ? 'Cancel' : 'Changes of'} voucher ${voucherNo(open.entry.voucher_no)}`} onClose={close}>
          {open.kind === 'edit' && <EntryForm ctx={ctx} entry={open.entry} onCancel={close} onSaved={(e) => { close(); onChanged(`Voucher ${voucherNo(e.voucher_no)} changed`); }} />}
          {open.kind === 'cancel' && <CancelForm entry={open.entry} onDone={() => { const n = voucherNo(open.entry.voucher_no); close(); onChanged(`Voucher ${n} cancelled`); }} />}
          {open.kind === 'history' && <History entry={open.entry} />}
        </Dialog>
      )}
    </>
  );
}
