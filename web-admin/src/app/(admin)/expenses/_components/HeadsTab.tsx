'use client';

import React from 'react';
import { Plus } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { btnPrimary, btnSecondary, card, errText, Head, inputCls, Msg, Notice, td, th } from './shared';

export default function HeadsTab({ heads, reload }: { heads: Head[]; reload: () => Promise<void> }) {
  const [name, setName] = React.useState('');
  const [forBus, setForBus] = React.useState(false);
  const [edit, setEdit] = React.useState<Head | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<Msg>(null);

  const send = async (path: string, method: string, body: unknown, done: string) => {
    setBusy(true); setMsg(null);
    try { await apiRequest(path, { method, body: JSON.stringify(body) }); await reload(); setMsg({ type: 'ok', text: done }); setBusy(false); return true; } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not save') }); setBusy(false); return false; }
  };
  const bus = (value: boolean, set: (v: boolean) => void) => <label className="inline-flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="h-4 w-4" checked={value} onChange={(e) => set(e.target.checked)} /> Bus expense</label>;

  return (
    <div className="space-y-4">
      <form className="flex flex-wrap items-center gap-3" onSubmit={async (e) => { e.preventDefault(); if (await send('/expenses/heads', 'POST', { name: name.trim(), for_bus: forBus }, `${name.trim()} added`)) { setName(''); setForBus(false); } }}>
        <input required aria-label="Name of the new head" placeholder="New head, e.g. Garden" maxLength={60} className={`${inputCls} h-10 w-64`} value={name} onChange={(e) => setName(e.target.value)} />
        {bus(forBus, setForBus)}
        <button type="submit" className={btnPrimary} disabled={busy || !name.trim()}><Plus className="h-4 w-4" /> Add head</button>
        {!heads.length && <button type="button" className={btnSecondary} disabled={busy} onClick={() => void send('/expenses/heads/common', 'POST', {}, 'Common heads added')}>Add common heads</button>}
      </form>
      <p className="text-sm text-slate-600">For a head marked as bus expense, the entry also asks for the bus.</p>
      <Notice msg={msg} />
      <div className={`${card} overflow-x-auto`}><table className="w-full"><thead><tr><th className={th}>Head</th><th className={th}>Bus expense</th><th className={th}>Status</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {heads.map((x) => edit?.id === x.id ? (
            <tr key={x.id} className="border-t border-slate-100"><td className={td}><input aria-label="Name" maxLength={60} className={inputCls} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></td><td className={td} colSpan={2}>{bus(edit.for_bus, (v) => setEdit({ ...edit, for_bus: v }))}</td>
              <td className={td}><div className="flex justify-end gap-1.5"><button type="button" className={`${btnPrimary} h-8 px-3`} disabled={busy || !edit.name.trim()} onClick={async () => { if (await send(`/expenses/heads/${x.id}`, 'PUT', edit, `${edit.name.trim()} saved`)) setEdit(null); }}>Save</button><button type="button" className={`${btnSecondary} h-8 px-3`} onClick={() => setEdit(null)}>Close</button></div></td></tr>
          ) : (
            <tr key={x.id} className="border-t border-slate-100"><td className={`${td} font-semibold`}>{x.name}</td><td className={td}>{x.for_bus ? 'Yes' : 'No'}</td><td className={td}>{x.is_active ? 'In use' : 'Not in use'}</td>
              <td className={td}><div className="flex justify-end gap-1.5"><button type="button" className={`${btnSecondary} h-8 px-3`} disabled={busy} onClick={() => setEdit({ ...x })}>Edit</button><button type="button" className={`${btnSecondary} h-8 px-3`} disabled={busy} onClick={() => void send(`/expenses/heads/${x.id}`, 'PUT', { ...x, is_active: !x.is_active }, `${x.name} is ${x.is_active ? 'not in use now' : 'in use again'}`)}>{x.is_active ? 'Stop using' : 'Use again'}</button></div></td></tr>
          ))}
          {!heads.length && <tr><td colSpan={4} className={`${td} py-8 text-center text-slate-500`}>No head yet. Add your own, or start with the common ones: tea, stationery, diesel and more.</td></tr>}
        </tbody></table></div>
    </div>
  );
}
