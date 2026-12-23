'use client';

import React from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { btnPrimary, btnSecondary, capacity, card, errText, inputCls, lineName, Msg, Notice, NumberBox, Room, td, th } from './shared';

type Form = Omit<Room, 'id'> & { id: number | null };
const fresh = (n: number): Form => ({ id: null, name: `Room ${n}`, rows: 6, lines: 4, seats: 2, blocked: [] });

export default function RoomsTab({ rooms, reload }: { rooms: Room[]; reload: () => Promise<void> }) {
  const [form, setForm] = React.useState<Form | null>(null);
  const [msg, setMsg] = React.useState<Msg>(null);
  const [busy, setBusy] = React.useState(false);

  const send = async (path: (confirm: boolean) => [string, RequestInit], done: string) => {
    setBusy(true); setMsg(null);
    try {
      try { await apiRequest(...path(false)); } catch (e) {
        const text = errText(e, 'Could not save');
        if (!/will need a new seat/.test(text)) throw e;
        if (!window.confirm(`${text} Continue?`)) { setBusy(false); return; }
        await apiRequest(...path(true));
      }
      await reload(); setForm(null); setMsg({ type: 'ok', text: done });
    } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not save') }); }
    setBusy(false);
  };
  const save = () => { if (form) void send((confirm) => [form.id ? `/exam-sitting/rooms/${form.id}` : '/exam-sitting/rooms', { method: form.id ? 'PUT' : 'POST', body: JSON.stringify({ name: form.name, rows: form.rows, lines: form.lines, seats: form.seats, blocked: form.blocked, confirm }) }], `${form.name} saved`); };
  const size = (x: Partial<Form>) => setForm((f) => { if (!f) return f; const n = { ...f, ...x }; return { ...n, blocked: n.blocked.filter((b) => { const [r, l] = b.split('-').map(Number); return r <= n.rows && l <= n.lines; }) }; });

  return (
    <div className="space-y-4">
      <Notice msg={msg} />
      <div className="flex items-center gap-4"><button type="button" className={btnPrimary} disabled={busy} onClick={() => { setForm(fresh(rooms.length + 1)); setMsg(null); }}><Plus className="h-4 w-4" /> Add room</button>
        <span className="text-sm text-slate-600">{rooms.length} rooms, {rooms.reduce((n, r) => n + capacity(r), 0)} seats</span></div>
      {form && (
        <section className={`${card} p-5`}>
          <div className="flex flex-wrap items-end gap-4 text-xs text-slate-600">
            <label>Room name<input className={`${inputCls} mt-1 block w-44`} maxLength={50} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label>Lines of desks<span className="mt-1 block"><NumberBox label="Lines of desks" min={1} max={15} value={form.lines} onChange={(v) => size({ lines: v ?? 1 })} /></span></label>
            <label>Desks in a line<span className="mt-1 block"><NumberBox label="Desks in a line" min={1} max={30} value={form.rows} onChange={(v) => size({ rows: v ?? 1 })} /></span></label>
            <label>Students on a desk<select className={`${inputCls} mt-1 block`} value={form.seats} onChange={(e) => size({ seats: Number(e.target.value) })}>{[1, 2, 3].map((n) => <option key={n}>{n}</option>)}</select></label>
            <b className="pb-2 text-sm text-[#0f1d3a]">{capacity(form)} seats</b>
            <button type="button" aria-label="Close" className="ml-auto rounded p-1.5 hover:bg-slate-100 cursor-pointer" onClick={() => setForm(null)}><X className="h-4 w-4" /></button>
          </div>
          <p className="mt-4 text-xs text-slate-500">Click a desk that cannot be used, e.g. a broken one.</p>
          <div className="mt-2 overflow-x-auto pb-1">
            <div className="mb-2 w-fit rounded bg-slate-100 px-6 py-1 text-xs text-slate-600">Board</div>
            <table><tbody>{Array.from({ length: form.rows }, (_, r) => (
              <tr key={r}>{Array.from({ length: form.lines }, (_, l) => {
                const k = `${r + 1}-${l + 1}`, off = form.blocked.includes(k);
                return <td key={l} className="p-1"><button type="button" aria-pressed={off} aria-label={`Desk ${lineName(l + 1)}${r + 1} not in use`} onClick={() => setForm({ ...form, blocked: off ? form.blocked.filter((x) => x !== k) : [...form.blocked, k] })}
                  className={`h-9 w-16 rounded border text-xs cursor-pointer ${off ? 'border-red-300 bg-red-50 text-red-600 line-through' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>{lineName(l + 1)}{r + 1}</button></td>;
              })}</tr>))}</tbody></table>
          </div>
          <div className="mt-4 flex gap-2"><button type="button" className={btnPrimary} disabled={busy || !form.name.trim() || capacity(form) < 1} onClick={save}>{busy ? 'Saving' : 'Save room'}</button><button type="button" className={btnSecondary} onClick={() => setForm(null)}>Cancel</button></div>
        </section>
      )}
      <div className={`${card} overflow-x-auto`}><table className="w-full"><thead><tr><th className={th}>Room</th><th className={th}>Lines × desks</th><th className={th}>On a desk</th><th className={th}>Not in use</th><th className={th}>Seats</th><th /></tr></thead>
        <tbody>{rooms.map((r) => (
          <tr key={r.id} className="border-t border-slate-100"><td className={`${td} font-semibold`}>{r.name}</td><td className={td}>{r.lines} × {r.rows}</td><td className={td}>{r.seats}</td><td className={td}>{r.blocked.length || ''}</td><td className={td}>{capacity(r)}</td>
            <td className={td}><div className="flex justify-end gap-1.5"><button type="button" aria-label={`Change ${r.name}`} className={`${btnSecondary} h-8 px-2.5`} onClick={() => { setForm({ ...r }); setMsg(null); }}><Pencil className="h-4 w-4" /></button>
              <button type="button" aria-label={`Remove ${r.name}`} className={`${btnSecondary} h-8 px-2.5`} disabled={busy} onClick={() => { if (window.confirm(`Remove ${r.name}?`)) void send((c) => [`/exam-sitting/rooms/${r.id}${c ? '?confirm=1' : ''}`, { method: 'DELETE' }], `${r.name} removed`); }}><Trash2 className="h-4 w-4" /></button></div></td></tr>))}
          {!rooms.length && <tr><td colSpan={6} className={`${td} py-8 text-center text-slate-500`}>Add the rooms in which exams are held. This is needed only once.</td></tr>}</tbody></table></div>
    </div>
  );
}
