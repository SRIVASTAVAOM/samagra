'use client';

import React from 'react';
import { Plus, Sparkles, Pencil, Check, X } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { SalaryHead, HeadType, Field, Notice, inputCls, btnPrimary, btnSecondary, errText } from './shared';

/** Salary head master: earnings and deductions, prorated by days or fixed. */
export default function HeadsTab({ heads, reload }: { heads: SalaryHead[]; reload: () => Promise<void> }) {
  const [form, setForm] = React.useState({ name: '', headType: 'EARNING' as HeadType, prorate: true });
  const [err, setErr] = React.useState('');
  const [msg, setMsg] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [editId, setEditId] = React.useState<number | null>(null);
  const [editName, setEditName] = React.useState('');

  const run = async (fn: () => Promise<unknown>, okText: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await reload();
      setMsg({ type: 'ok', text: okText });
    } catch (e) {
      setMsg({ type: 'err', text: errText(e, 'Could not save. Try again.') });
    } finally {
      setBusy(false);
    }
  };

  const add = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (form.name.trim().length < 1) { setErr('Enter the head name'); return; }
    setErr('');
    void run(async () => {
      await apiRequest('/payroll/heads', { method: 'POST', body: JSON.stringify({ ...form, name: form.name.trim() }) });
      setForm({ name: '', headType: form.headType, prorate: form.headType === 'EARNING' });
    }, 'Head added');
  };

  const patch = (h: SalaryHead, body: Record<string, unknown>, okText: string) =>
    run(() => apiRequest(`/payroll/heads/${h.id}`, { method: 'PATCH', body: JSON.stringify(body) }), okText);

  const group = (type: HeadType) => heads.filter((h) => h.head_type === type);

  return (
    <div className="space-y-5">
      <form onSubmit={add} noValidate className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-[#0f1d3a]">Add salary head</h2>
          {heads.length === 0 && (
            <button type="button" disabled={busy} className={btnSecondary}
              onClick={() => void run(() => apiRequest('/payroll/heads/defaults', { method: 'POST', body: '{}' }), 'Default heads added')}>
              <Sparkles className="w-4 h-4" /> Add default heads
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-end">
          <Field label="Head name" required error={err}>
            <input className={inputCls(err)} value={form.name} maxLength={60} placeholder="Basic"
              onChange={(e) => { setForm({ ...form, name: e.target.value }); setErr(''); }} />
          </Field>
          <Field label="Type" required>
            <select className={inputCls()} value={form.headType}
              onChange={(e) => { const t = e.target.value as HeadType; setForm({ ...form, headType: t, prorate: t === 'EARNING' }); }}>
              <option value="EARNING">Earning</option>
              <option value="DEDUCTION">Deduction</option>
            </select>
          </Field>
          <Field label="Calculation">
            <select className={inputCls()} value={form.prorate ? 'P' : 'F'} onChange={(e) => setForm({ ...form, prorate: e.target.value === 'P' })}>
              <option value="P">By payable days</option>
              <option value="F">Fixed amount</option>
            </select>
          </Field>
          <button type="submit" disabled={busy} className={btnPrimary}><Plus className="w-4 h-4" /> Add head</button>
        </div>
        <p className="text-xs text-slate-500">
          By payable days: amount ÷ days in month × payable days. Fixed: the full amount every month.
        </p>
        <Notice msg={msg} />
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {(['EARNING', 'DEDUCTION'] as const).map((type) => (
          <div key={type} className="rounded-xl border border-slate-200 bg-white">
            <div className="px-4 py-3 border-b border-slate-100 text-sm font-bold text-[#0f1d3a]">
              {type === 'EARNING' ? 'Earnings' : 'Deductions'} <span className="ml-1 text-xs font-semibold text-slate-400">{group(type).length}</span>
            </div>
            {group(type).length === 0 ? (
              <div className="px-4 py-6 text-sm text-slate-400 text-center">No heads yet.</div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {group(type).map((h) => (
                  <li key={h.id} className={`flex items-center gap-3 px-4 py-2.5 ${h.is_active ? '' : 'opacity-60'}`}>
                    {editId === h.id ? (
                      <>
                        <input className={`${inputCls()} h-8`} value={editName} maxLength={60} autoFocus onChange={(e) => setEditName(e.target.value)} />
                        <button type="button" aria-label="Save name" disabled={busy || !editName.trim()} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
                          onClick={() => { void patch(h, { name: editName.trim() }, 'Head renamed'); setEditId(null); }}>
                          <Check className="w-4 h-4 text-emerald-600" />
                        </button>
                        <button type="button" aria-label="Cancel" className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer" onClick={() => setEditId(null)}>
                          <X className="w-4 h-4" />
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="flex-1 text-sm font-medium text-slate-900">{h.name}</span>
                        <button type="button" aria-label={`Rename ${h.name}`} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
                          onClick={() => { setEditId(h.id); setEditName(h.name); }}>
                          <Pencil className="w-3.5 h-3.5 text-slate-500" />
                        </button>
                      </>
                    )}
                    <select aria-label={`Calculation of ${h.name}`} className="h-8 px-2 rounded-lg border border-slate-200 text-xs" disabled={busy}
                      value={h.prorate ? 'P' : 'F'} onChange={(e) => void patch(h, { prorate: e.target.value === 'P' }, 'Head updated')}>
                      <option value="P">By days</option>
                      <option value="F">Fixed</option>
                    </select>
                    <button type="button" disabled={busy}
                      onClick={() => void patch(h, { isActive: !h.is_active }, h.is_active ? 'Head turned off' : 'Head turned on')}
                      className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer ${h.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                      {h.is_active ? 'Active' : 'Off'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
