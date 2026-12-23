'use client';

import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { btnPrimary, btnSecondary, card, errText, Exam, fmtDate, fmtDay, inputCls, Msg, Notice, School } from './shared';

const key = (d: string, shift: number, c: string, s: string | null) => `${d}|${shift}|${c}|${s ?? ''}`;
const DAY = 86400000;

/** Date sheet: dates down, classes across, the subject in each cell. An empty cell means no paper. */
export default function DateSheetTab({ exam, school, reload, setDirty }: { exam: Exam; school: School; reload: () => Promise<void>; setDirty: (d: boolean) => void }) {
  const [cells, setCells] = React.useState<Record<string, string>>(() => Object.fromEntries(exam.papers.map((p) => [key(p.date, p.shift, p.class_id, p.section_id), p.subject])));
  const [dates, setDates] = React.useState<string[]>(() => [...new Set(exam.papers.map((p) => p.date))].sort());
  const [split, setSplit] = React.useState<Set<string>>(() => new Set(exam.papers.filter((p) => p.section_id).map((p) => p.class_id)));
  const [shift, setShift] = React.useState(1);
  const [range, setRange] = React.useState({ from: '', to: '' });
  const [msg, setMsg] = React.useState<Msg>(null);
  const [busy, setBusy] = React.useState(false);
  const touch = () => { setDirty(true); setMsg(null); };

  const addDates = () => {
    const a = Date.parse(`${range.from}T00:00:00Z`), b = range.to ? Date.parse(`${range.to}T00:00:00Z`) : a;
    if (Number.isNaN(a) || b < a || b - a > 90 * DAY) { setMsg({ type: 'err', text: 'Choose the first and last date, at most 90 days apart' }); return; }
    const more: string[] = [];
    for (let t = a; t <= b; t += DAY) if (new Date(t).getUTCDay() !== 0 || a === b) more.push(new Date(t).toISOString().slice(0, 10));
    setDates([...new Set([...dates, ...more])].sort()); setRange({ from: '', to: '' }); touch();
  };
  const removeDate = (d: string) => {
    if (Object.keys(cells).some((k) => k.startsWith(`${d}|`) && cells[k].trim()) && !window.confirm(`Remove ${fmtDate(d)} and its papers?`)) return;
    setDates(dates.filter((x) => x !== d)); setCells(Object.fromEntries(Object.entries(cells).filter(([k]) => !k.startsWith(`${d}|`)))); touch();
  };
  const toggleSplit = (classId: string) => {
    const c = school.classes.find((x) => x.id === classId)!, on = !split.has(classId), next = { ...cells };
    for (const d of dates) for (let s = 1; s <= exam.shifts.length; s++) {
      const whole = key(d, s, classId, null);
      if (on) { if (next[whole]) for (const x of c.sections) next[key(d, s, classId, x.id)] = next[whole]; delete next[whole]; }
      else { const found = c.sections.map((x) => next[key(d, s, classId, x.id)]).find((x) => x?.trim()); for (const x of c.sections) delete next[key(d, s, classId, x.id)]; if (found) next[whole] = found; }
    }
    setCells(next); setSplit((q) => { const n = new Set(q); if (on) n.add(classId); else n.delete(classId); return n; }); touch();
  };
  const cols = school.classes.flatMap((c) => (split.has(c.id) ? c.sections.map((s) => ({ c, s: s.id as string | null, label: `${c.name}-${s.name}` })) : [{ c, s: null as string | null, label: c.name }]));
  const save = async () => {
    const live = new Set(dates);
    const papers = Object.entries(cells).filter(([k, v]) => v.trim() && live.has(k.split('|')[0])).map(([k, v]) => { const [date, sh, classId, sectionId] = k.split('|'); return { date, shift: Number(sh), classId, sectionId: sectionId || null, subject: v.trim() }; });
    setBusy(true); setMsg(null);
    try { await apiRequest(`/exam-sitting/exams/${exam.id}/papers`, { method: 'PUT', body: JSON.stringify({ papers }) }); setDirty(false); await reload(); setMsg({ type: 'ok', text: `Saved ${papers.length} papers` }); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not save') }); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <Notice msg={msg} />
      <div className="flex flex-wrap items-end gap-3 text-xs text-slate-600">
        <label>First date<input type="date" className={`${inputCls} mt-1 block`} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
        <label>Last date<input type="date" className={`${inputCls} mt-1 block`} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
        <button type="button" className={`${btnSecondary} h-9`} disabled={!range.from} onClick={addDates}><Plus className="h-4 w-4" /> Add dates</button>
        <span className="pb-2">Sundays are left out.</span>
        {exam.shifts.length > 1 && <div className="ml-auto inline-flex rounded-lg bg-slate-100 p-0.5">{exam.shifts.map((s, i) => <button key={i} type="button" aria-pressed={shift === i + 1} onClick={() => setShift(i + 1)} className={`h-8 rounded-md px-4 text-sm font-semibold cursor-pointer ${shift === i + 1 ? 'bg-white text-[#0f1d3a] shadow-sm' : 'text-slate-500'}`}>{s.name}</button>)}</div>}
      </div>
      <datalist id="exam-sitting-subjects">{school.subjects.map((s) => <option key={s} value={s} />)}</datalist>
      <div className={`${card} overflow-x-auto`}>
        <table className="border-collapse text-sm"><thead><tr><th className="sticky left-0 z-10 min-w-[130px] border-b border-r border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs">Date</th>
          {cols.map((x) => <th key={`${x.c.id}${x.s}`} className="min-w-[116px] border-b border-r border-slate-200 bg-slate-50 px-2 py-2 text-xs">{x.label}{x.c.sections.length > 1 && (!x.s || x.s === x.c.sections[0].id) && <button type="button" className="block w-full text-[11px] font-normal text-[#0060e0] hover:underline cursor-pointer" onClick={() => toggleSplit(x.c.id)}>{x.s ? 'Whole class' : 'By section'}</button>}</th>)}</tr></thead>
          <tbody>{dates.map((d) => (
            <tr key={d}><th className="sticky left-0 z-10 border-b border-r border-slate-200 bg-white px-3 py-1.5 text-left text-xs font-semibold"><div className="flex items-center justify-between gap-2"><span>{fmtDate(d)}<span className="block font-normal text-slate-500">{fmtDay(d)}</span></span><button type="button" aria-label={`Remove ${fmtDate(d)}`} className="rounded p-1 text-slate-300 hover:text-red-600 cursor-pointer" onClick={() => removeDate(d)}><Trash2 className="h-3.5 w-3.5" /></button></div></th>
              {cols.map((x) => { const k = key(d, shift, x.c.id, x.s); return <td key={k} className="border-b border-r border-slate-200 p-1"><input list="exam-sitting-subjects" aria-label={`${x.label} on ${fmtDate(d)}`} maxLength={100} className="h-8 w-full rounded px-2 text-sm outline-none hover:bg-slate-50 focus:bg-[#eaf4ff]" value={cells[k] ?? ''} onChange={(e) => { setCells({ ...cells, [k]: e.target.value }); touch(); }} /></td>; })}</tr>))}
            {!dates.length && <tr><td colSpan={cols.length + 1} className="p-8 text-center text-slate-500">Add the exam dates above, then write the subject for each class.</td></tr>}</tbody></table>
      </div>
      <button type="button" className={btnPrimary} disabled={busy} onClick={() => void save()}>{busy ? 'Saving' : 'Save date sheet'}</button>
    </div>
  );
}
