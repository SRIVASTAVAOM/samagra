'use client';

import React from 'react';
import { Users } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { btnPrimary, card, Duties, errText, Exam, fmtDate, fmtDay, inputCls, Msg, Notice, School, td, th } from './shared';

export default function DutyTab({ exam, school }: { exam: Exam; school: School }) {
  const [data, setData] = React.useState<Duties | null>(null);
  const [msg, setMsg] = React.useState<Msg>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(async () => { try { setData(await apiRequest<Duties>(`/exam-sitting/exams/${exam.id}/duties`)); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not load the duties') }); } }, [exam.id]);
  React.useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);
  const run = async (fn: () => Promise<Msg>) => { setBusy(true); setMsg(null); try { const m = await fn(); await load(); setMsg(m); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not save') }); } setBusy(false); };
  const make = () => run(async () => { const r = await apiRequest<{ made: number; empty: number }>(`/exam-sitting/exams/${exam.id}/duties/generate`, { method: 'POST', body: '{}' }); return r.empty ? { type: 'err', text: `${r.empty} duties have no teacher, because too few teachers are free. Choose more teachers in Settings.` } : { type: 'ok', text: `${r.made} duties shared equally` }; });

  const at = new Map(data?.duties.map((d) => [`${d.date}|${d.shift}|${d.room_id}|${d.place}`, d.staff_id]));
  const inUse = new Set(data?.rooms.map((r) => `${r.date}|${r.shift}|${r.roomId}`));
  const count = new Map<string, number>();
  for (const d of data?.duties ?? []) if (d.staff_id && inUse.has(`${d.date}|${d.shift}|${d.room_id}`)) count.set(d.staff_id, (count.get(d.staff_id) ?? 0) + 1);
  const pool = school.staff.filter((s) => exam.duty_staff.includes(s.id) || count.has(s.id));
  const slots = [...new Map(data?.rooms.map((r) => [`${r.date}|${r.shift}`, r])).values()];
  const room = (id: number) => school.rooms.find((r) => r.id === id)?.name ?? '';

  return (
    <div className="space-y-4">
      <Notice msg={msg} />
      <button type="button" className={btnPrimary} disabled={busy || !data?.rooms.length} onClick={() => { if (!data?.duties.length || window.confirm('Make the duty chart again? Changes made by hand will be lost.')) void make(); }}><Users className="h-4 w-4" /> {busy ? 'Working' : data?.duties.length ? 'Make duties again' : 'Make duty chart'}</button>
      {data && !data.rooms.length && <p className="text-sm text-slate-500">Make the seating first. Duties are for the rooms in which students sit.</p>}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="space-y-4">{slots.map((t) => (
          <section key={`${t.date}${t.shift}`} className={`${card} overflow-x-auto`}>
            <h2 className="px-4 pt-3 text-sm font-bold text-[#0f1d3a]">{fmtDate(t.date)}, {fmtDay(t.date)}{exam.shifts.length > 1 ? `, ${exam.shifts[t.shift - 1]?.name}` : ''}</h2>
            <table className="w-full"><thead><tr><th className={th}>Room</th><th className={th}>Students</th><th className={th}>On duty</th></tr></thead>
              <tbody>{data!.rooms.filter((r) => r.date === t.date && r.shift === t.shift).map((r) => (
                <tr key={r.roomId} className="border-t border-slate-100"><td className={td}>{room(r.roomId)}</td><td className={td}>{r.students}</td>
                  <td className={td}><div className="flex flex-wrap gap-2">{Array.from({ length: exam.duty_per_room }, (_, i) => {
                    const v = at.get(`${r.date}|${r.shift}|${r.roomId}|${i + 1}`) ?? '';
                    return <select key={i} aria-label={`Duty ${i + 1} in ${room(r.roomId)} on ${fmtDate(r.date)}`} disabled={busy} className={`${inputCls} w-52 ${v ? '' : 'border-amber-400'}`} value={v}
                      onChange={(e) => { const staffId = e.target.value || null; void run(async () => { await apiRequest(`/exam-sitting/exams/${exam.id}/duties`, { method: 'PUT', body: JSON.stringify({ date: r.date, shift: r.shift, roomId: r.roomId, place: i + 1, staffId }) }); return null; }); }}>
                      <option value="">Nobody</option>{pool.map((s) => { const away = data!.leaves.some((l) => l.staff_id === s.id && l.start_date <= r.date && l.end_date >= r.date); return <option key={s.id} value={s.id} disabled={away}>{s.name}{away ? ' (on leave)' : ''}</option>; })}</select>;
                  })}</div></td></tr>))}</tbody></table>
          </section>))}</div>
        {count.size > 0 && <section className={`${card} p-4`}><h2 className="text-sm font-bold text-[#0f1d3a]">Duties of each teacher</h2><ul className="mt-2 max-h-[560px] space-y-1 overflow-auto text-sm">{pool.map((s) => <li key={s.id} className="flex justify-between gap-2"><span className="truncate">{s.name}</span><b>{count.get(s.id) ?? 0}</b></li>)}</ul></section>}
      </div>
    </div>
  );
}
