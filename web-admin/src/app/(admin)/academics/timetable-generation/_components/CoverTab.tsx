'use client';

import React from 'react';
import { apiRequest } from '@/lib/api';
import { btnPrimary, card, errText, inputCls, Msg, Notice, td, th, time12 } from './shared';

type Day = { date: string; day: string; teachers: Array<{ id: string; name: string; away: string | null; periods: number; covered: number }> };
type Slot = { slotIds: string[]; period: number; start: string; end: string; className: string; subjectName: string; substituteId: string | null; free: Array<{ id: string; name: string; load: number; sameClass: boolean; sameSubject: boolean }> };
type Row = Omit<Slot, 'slotIds'> & { slotId: string };
/** Combined classes are one lesson, so they get one teacher. */
const byPeriod = (rows: Row[]): Slot[] => {
  const out = new Map<number, Slot>();
  for (const { slotId, ...r } of rows) {
    const x = out.get(r.period);
    if (!x) { out.set(r.period, { ...r, slotIds: [slotId] }); continue; }
    x.slotIds.push(slotId);
    if (!x.className.split(', ').includes(r.className)) x.className += `, ${r.className}`;
    if (!x.subjectName.split(', ').includes(r.subjectName)) x.subjectName += `, ${r.subjectName}`;
    x.substituteId ??= r.substituteId;
  }
  return [...out.values()].sort((a, b) => a.period - b.period);
};
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** Another teacher for the periods of an absent one, from the published Class Timetable. */
export default function CoverTab() {
  const [date, setDate] = React.useState(today);
  const [day, setDay] = React.useState<Day | null>(null);
  const [teacher, setTeacher] = React.useState('');
  const [slots, setSlots] = React.useState<Slot[] | null>(null);
  const [pick, setPick] = React.useState<Record<number, string>>({});
  const [msg, setMsg] = React.useState<Msg>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async (d: string) => {
    try { setDay(await apiRequest<Day>(`/timetable-generation/cover?date=${d}`)); } catch (e) { setDay(null); setMsg({ type: 'err', text: errText(e, 'Could not load this day') }); }
  }, []);
  React.useEffect(() => { if (!date) return; const t = setTimeout(() => void load(date), 0); return () => clearTimeout(t); }, [date, load]);

  const open = async (id: string) => {
    setTeacher(id); setSlots(null); setMsg(null);
    if (!id) return;
    try {
      const r = byPeriod(await apiRequest<Row[]>(`/timetable-generation/cover/suggest?date=${date}&teacherId=${id}`));
      // Best free teacher for each period; one who already got a period here counts as busier
      const given = new Map<string, number>(), p: Record<number, string> = {};
      for (const s of r) {
        const score = (f: Slot['free'][number]) => Number(f.sameClass) * 3 + Number(f.sameSubject) * 2 - f.load - 3 * (given.get(f.id) ?? 0);
        const best = s.substituteId ?? [...s.free].sort((a, b) => score(b) - score(a))[0]?.id ?? '';
        p[s.period] = best; given.set(best, (given.get(best) ?? 0) + 1);
      }
      setPick(p); setSlots(r);
    } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not find free teachers') }); }
  };
  const save = async () => {
    if (!slots) return;
    setBusy(true); setMsg(null);
    try {
      await apiRequest<{ set: number }>('/timetable-generation/cover', { method: 'POST', body: JSON.stringify({ date, teacherId: teacher, items: slots.flatMap((s) => s.slotIds.map((slotId) => ({ slotId, substituteId: pick[s.period] || null }))) }) });
      await open(teacher); await load(date);
      setMsg({ type: 'ok', text: `Saved. ${slots.filter((s) => pick[s.period]).length} of ${slots.length} periods are covered.` });
    } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not save') }); }
    setBusy(false);
  };
  const away = day?.teachers.filter((t) => t.away && t.periods) ?? [];

  return (
    <div className="space-y-4"><Notice msg={msg} />
      <section className={`${card} p-5`}>
        <div className="flex flex-wrap items-end gap-4">
          <label className="text-xs text-slate-600">Date<input type="date" className={`${inputCls} mt-1 block`} value={date} onChange={(e) => { setDate(e.target.value); setTeacher(''); setSlots(null); setMsg(null); }} /></label>
          <label className="text-xs text-slate-600">Absent teacher<select className={`${inputCls} mt-1 block w-64`} value={teacher} onChange={(e) => void open(e.target.value)}><option value="">Choose</option>{day?.teachers.filter((t) => t.periods).map((t) => <option key={t.id} value={t.id}>{t.name} ({t.periods}){t.away ? `, ${t.away.toLowerCase()}` : ''}</option>)}</select></label>
          {day && <span className="pb-2 text-sm text-slate-500">{day.day}</span>}
        </div>
        {away.length > 0 && <div className="mt-4 flex flex-wrap items-center gap-2 text-sm"><span className="text-slate-600">Away with classes:</span>{away.map((t) => <button key={t.id} type="button" onClick={() => void open(t.id)} className={`rounded-lg border px-3 py-1 cursor-pointer ${teacher === t.id ? 'border-[#0060e0] bg-[#eaf4ff]' : 'border-slate-200 hover:bg-slate-50'}`}>{t.name} <span className={t.covered >= t.periods ? 'text-emerald-700' : 'text-red-600'}>{t.covered}/{t.periods}</span></button>)}</div>}
        {day && !day.teachers.some((t) => t.periods) && <p className="mt-4 text-sm text-slate-500">No published timetable for {day.day}.</p>}
      </section>
      {slots && (
        <section className={`${card} overflow-x-auto`}>
          <table className="w-full"><thead><tr><th className={th}>Period</th><th className={th}>Class</th><th className={th}>Subject</th><th className={th}>Cover by</th></tr></thead>
            <tbody>{slots.map((s) => (
              <tr key={s.period} className="border-t border-slate-100"><td className={`${td} whitespace-nowrap`}>{s.period} <span className="text-xs text-slate-500">{time12(s.start)}</span></td><td className={td}>{s.className}</td><td className={td}>{s.subjectName}</td>
                <td className={td}><select aria-label={`Cover for period ${s.period} ${s.className}`} className={`${inputCls} w-80 max-w-full`} value={pick[s.period] ?? ''} onChange={(e) => setPick({ ...pick, [s.period]: e.target.value })}>
                  <option value="">Nobody</option>
                  {s.substituteId && !s.free.some((f) => f.id === s.substituteId) && <option value={s.substituteId}>{day?.teachers.find((t) => t.id === s.substituteId)?.name ?? 'Present cover'} (not free now)</option>}
                  {s.free.map((f) => <option key={f.id} value={f.id}>{f.name}, {f.load} periods{f.sameClass ? ', teaches this class' : ''}{f.sameSubject ? ', same subject' : ''}</option>)}</select></td></tr>))}
              {!slots.length && <tr><td colSpan={4} className={`${td} py-6 text-center text-slate-500`}>No periods on this day.</td></tr>}</tbody></table>
          {slots.length > 0 && <div className="border-t border-slate-100 p-4"><button type="button" className={btnPrimary} disabled={busy} onClick={() => void save()}>{busy ? 'Saving' : 'Save cover'}</button></div>}
        </section>
      )}
    </div>
  );
}
