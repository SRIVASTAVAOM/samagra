'use client';

import React from 'react';
import { Paperclip, X } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { btnPrimary, btnSecondary, Context, errText, Expense, inputCls, linkBtn, uploadBill } from './shared';

/** New entry, or edit of an entry of today (then a reason is needed). */
export default function EntryForm({ ctx, entry, onSaved, onCancel }: { ctx: Context; entry?: Expense; onSaved: (e: Expense) => void; onCancel?: () => void }) {
  const [headId, setHeadId] = React.useState(entry ? String(entry.head_id) : '');
  const [busId, setBusId] = React.useState(entry?.bus_id ? String(entry.bus_id) : '');
  const [detail, setDetail] = React.useState(entry?.detail ?? '');
  const [paidTo, setPaidTo] = React.useState(entry?.paid_to ?? '');
  const [amount, setAmount] = React.useState(entry ? String(entry.amount) : '');
  const [bill, setBill] = React.useState(entry?.bill_url ?? '');
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState<'save' | 'photo' | null>(null);
  const [error, setError] = React.useState('');
  const heads = ctx.heads.filter((x) => x.is_active || x.id === entry?.head_id);
  const forBus = heads.find((x) => String(x.id) === headId)?.for_bus ?? false;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    if (file.size > 5 * 1024 * 1024) { setError('The photo must be 5 MB or less'); return; }
    setBusy('photo');
    try { setBill(await uploadBill(file)); } catch (e) { setError(errText(e, 'Could not upload the photo')); }
    setBusy(null);
  };
  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    setBusy('save'); setError('');
    try {
      const body = { head_id: Number(headId), bus_id: forBus && busId ? Number(busId) : null, detail: detail.trim(), paid_to: paidTo.trim() || null, amount: Number(amount), bill_url: bill || null, ...(entry ? { reason: reason.trim() } : {}) };
      const saved = await apiRequest<Expense>(entry ? `/expenses/${entry.id}` : '/expenses', { method: entry ? 'PUT' : 'POST', body: JSON.stringify(body) });
      if (!entry) { setDetail(''); setPaidTo(''); setAmount(''); setBill(''); setBusId(''); }
      onSaved(saved);
    } catch (e) { setError(errText(e, 'Could not save')); }
    setBusy(null);
  };

  const field = `${inputCls} mt-1 block w-full h-10`;
  return (
    <form onSubmit={(e) => void save(e)} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 text-sm text-slate-600">
        <label>Expense head
          <select required className={field} value={headId} onChange={(e) => setHeadId(e.target.value)}>
            <option value="">Choose</option>
            {heads.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select></label>
        <label>Amount (₹)<input required type="number" min="0.01" max="9999999" step="0.01" inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="sm:col-span-2">Detail<input required maxLength={300} className={field} placeholder="e.g. Tea and sugar for staff room" value={detail} onChange={(e) => setDetail(e.target.value)} /></label>
        <label>Paid to (optional)<input maxLength={120} className={field} value={paidTo} onChange={(e) => setPaidTo(e.target.value)} /></label>
        {forBus && <label>Bus (optional)
          <select className={field} value={busId} onChange={(e) => setBusId(e.target.value)}>
            <option value="">{ctx.buses.length ? 'Choose' : 'No bus added yet'}</option>
            {ctx.buses.map((b) => <option key={b.id} value={b.id}>{b.bus_no}</option>)}
          </select></label>}
        <div>Bill photo (optional)
          <div className="mt-1 flex h-10 items-center gap-3">
            {bill ? <><a href={bill} target="_blank" rel="noopener noreferrer" className={linkBtn}>View photo</a><button type="button" aria-label="Remove photo" className="rounded p-1 hover:bg-slate-100 cursor-pointer" onClick={() => setBill('')}><X className="h-4 w-4" /></button></>
              : <label className={`${btnSecondary} focus-within:ring-2 focus-within:ring-[#0060e0]/40`}><Paperclip className="h-4 w-4" />{busy === 'photo' ? 'Uploading' : 'Add photo'}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={!!busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} /></label>}
          </div></div>
        {entry && <label className="sm:col-span-2">Reason for the change<input required minLength={3} maxLength={300} className={field} value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className={btnPrimary} disabled={!!busy}>{busy === 'save' ? 'Saving' : entry ? 'Save changes' : 'Save entry'}</button>
        {onCancel && <button type="button" className={btnSecondary} onClick={onCancel}>Close</button>}
      </div>
    </form>
  );
}
