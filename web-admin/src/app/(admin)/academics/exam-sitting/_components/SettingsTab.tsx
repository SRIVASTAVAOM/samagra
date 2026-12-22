'use client';

import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { btnPrimary, btnSecondary, capacity, card, errText, Exam, inputCls, linkBtn, Msg, Notice, School } from './shared';

export default function SettingsTab({ exam, school, reload, setDirty }: { exam: Exam; school: School; reload: () => Promise<void>; setDirty: (d: boolean) => void }) {
  const first = { name: exam.name, seatMode: exam.seat_mode, fillMode: exam.fill_mode, shifts: exam.shifts, roomIds: exam.room_ids, dutyPerRoom: exam.duty_per_room, dutyStaff: exam.duty_staff };
  const [f, setF] = React.useState(first);
  const [msg, setMsg] = React.useState<Msg>(null);
  const [busy, setBusy] = React.useState(false);
  const change = (x: Partial<typeof f>) => { setF({ ...f, ...x }); setDirty(true); setMsg(null); };
  const save = async () => {
    if (f.seatMode !== exam.seat_mode && exam.plans.length && !window.confirm('The seating already made will be removed, because seats will be given in another way. Continue?')) return;
    setBusy(true); setMsg(null);
    try { await apiRequest(`/exam-sitting/exams/${exam.id}`, { method: 'PUT', body: JSON.stringify(f) }); setDirty(false); await reload(); setMsg({ type: 'ok', text: 'Saved' }); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not save') }); }
    setBusy(false);
  };
  const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((q) => q !== x) : [...list, x]);
  const radio = (on: boolean, set: () => void, title: string, hint: string) => (
    <label className="flex items-start gap-2 text-sm cursor-pointer"><input type="radio" className="mt-0.5 h-4 w-4" checked={on} onChange={set} /><span><b className="font-semibold">{title}</b><span className="block text-xs text-slate-500">{hint}</span></span></label>);
  const seats = school.rooms.filter((r) => f.roomIds.includes(r.id)).reduce((n, r) => n + capacity(r), 0);

  return (
    <div className="space-y-5">
      <Notice msg={msg} />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section className={`${card} space-y-4 p-5`}>
          <label className="block text-xs text-slate-600">Exam name<input className={`${inputCls} mt-1 block w-full`} maxLength={100} value={f.name} onChange={(e) => change({ name: e.target.value })} /></label>
          <div><h2 className="text-sm font-bold text-[#0f1d3a]">Shifts</h2>
            {f.shifts.map((s, i) => { const set = (x: Partial<typeof s>) => change({ shifts: f.shifts.map((q, j) => (j === i ? { ...q, ...x } : q)) }); return (
              <div key={i} className="mt-2 flex flex-wrap items-center gap-2"><input aria-label={`Name of shift ${i + 1}`} maxLength={30} className={`${inputCls} w-36`} value={s.name} onChange={(e) => set({ name: e.target.value })} /><input type="time" aria-label={`Shift ${i + 1} starts`} className={inputCls} value={s.start} onChange={(e) => e.target.value && set({ start: e.target.value })} /><span className="text-xs">to</span><input type="time" aria-label={`Shift ${i + 1} ends`} className={inputCls} value={s.end} onChange={(e) => e.target.value && set({ end: e.target.value })} />
                {i > 0 && i === f.shifts.length - 1 && <button type="button" aria-label="Remove shift" className="rounded p-1 text-slate-400 hover:text-red-600 cursor-pointer" onClick={() => change({ shifts: f.shifts.slice(0, -1) })}><Trash2 className="h-4 w-4" /></button>}</div>); })}
            {f.shifts.length < 3 && <button type="button" className={`${btnSecondary} mt-2 h-9`} onClick={() => change({ shifts: [...f.shifts, { name: f.shifts.length === 1 ? 'Afternoon' : 'Evening', start: f.shifts.length === 1 ? '13:00' : '17:00', end: f.shifts.length === 1 ? '16:00' : '19:00' }] })}><Plus className="h-4 w-4" /> Add shift</button>}
          </div>
          <fieldset className="space-y-2"><legend className="mb-2 text-sm font-bold text-[#0f1d3a]">Seat of a student</legend>
            {radio(f.seatMode === 'FIXED', () => change({ seatMode: 'FIXED' }), 'Same seat for the whole exam', 'Easy to remember. Needs a seat for every student of the exam.')}
            {radio(f.seatMode === 'DAILY', () => change({ seatMode: 'DAILY' }), 'New seat for every date', 'Only classes with a paper on that date need seats.')}</fieldset>
          <fieldset className="space-y-2"><legend className="mb-2 text-sm font-bold text-[#0f1d3a]">Rooms are filled</legend>
            {radio(f.fillMode === 'FEWEST', () => change({ fillMode: 'FEWEST' }), 'As few rooms as possible', 'Fewer teachers on duty.')}
            {radio(f.fillMode === 'SPREAD', () => change({ fillMode: 'SPREAD' }), 'All rooms equally', 'More space between students.')}</fieldset>
        </section>
        <div className="space-y-5">
          <section className={`${card} p-5`}><div className="flex items-center gap-3"><h2 className="mr-auto text-sm font-bold text-[#0f1d3a]">Rooms: {f.roomIds.length} chosen, {seats} seats</h2><button type="button" className={linkBtn} onClick={() => change({ roomIds: f.roomIds.length ? [] : school.rooms.map((r) => r.id) })}>{f.roomIds.length ? 'Clear all' : 'Choose all'}</button></div>
            <div className="mt-3 grid max-h-64 gap-2 overflow-auto sm:grid-cols-2">{school.rooms.map((r) => <label key={r.id} className="flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" className="h-4 w-4" checked={f.roomIds.includes(r.id)} onChange={() => change({ roomIds: toggle(f.roomIds, r.id) })} />{r.name} <span className="text-xs text-slate-500">{capacity(r)} seats</span></label>)}
              {!school.rooms.length && <p className="text-sm text-slate-500">Add rooms in the Rooms tab first.</p>}</div></section>
          <section className={`${card} p-5`}><div className="flex items-center gap-3"><h2 className="mr-auto text-sm font-bold text-[#0f1d3a]">Teachers for duty: {f.dutyStaff.length}</h2><button type="button" className={linkBtn} onClick={() => change({ dutyStaff: f.dutyStaff.length ? [] : school.staff.filter((x) => x.teaches).map((x) => x.id) })}>{f.dutyStaff.length ? 'Clear all' : 'All teachers'}</button></div>
            <label className="mt-3 flex items-center gap-2 text-sm">Teachers in a room<select className={inputCls} value={f.dutyPerRoom} onChange={(e) => change({ dutyPerRoom: Number(e.target.value) })}>{[1, 2, 3].map((n) => <option key={n}>{n}</option>)}</select></label>
            <div className="mt-3 grid max-h-64 gap-2 overflow-auto sm:grid-cols-2">{school.staff.map((s) => <label key={s.id} className="flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" className="h-4 w-4" checked={f.dutyStaff.includes(s.id)} onChange={() => change({ dutyStaff: toggle(f.dutyStaff, s.id) })} /><span className="truncate">{s.name}</span></label>)}</div></section>
        </div>
      </div>
      <button type="button" className={btnPrimary} disabled={busy || !f.name.trim()} onClick={() => void save()}>{busy ? 'Saving' : 'Save settings'}</button>
    </div>
  );
}
