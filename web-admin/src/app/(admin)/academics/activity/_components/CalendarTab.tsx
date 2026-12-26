'use client';

import React from 'react';
import { apiRequest } from '@/lib/api';
import ActivityForm from './ActivityForm';
import BulkUpload from './BulkUpload';
import { Activity, addMonths, audience, btnPrimary, btnSecondary, card, Context, errText, fmtMonth, fmtRange, inputCls, monthCells, monthEnd, Msg, Notice, todayStr, typeLabel, typeStyle } from './shared';

type Panel = { kind: 'form'; entry: Activity | null; date: string } | { kind: 'bulk' } | null;
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function CalendarTab({ ctx, onPhotos }: { ctx: Context; onPhotos: (id: number) => void }) {
  const admin = ctx.role === 'ADMIN', today = todayStr();
  const [month, setMonth] = React.useState(today.slice(0, 7));
  const [rows, setRows] = React.useState<Activity[] | null>(null);
  const [type, setType] = React.useState('');
  const [classId, setClassId] = React.useState('');
  const [panel, setPanel] = React.useState<Panel>(null);
  const [msg, setMsg] = React.useState<Msg>(null);
  const wanted = React.useRef(month);

  const load = React.useCallback(async (m: string) => {
    wanted.current = m;
    try {
      const r = await apiRequest<Activity[]>(`/activities?from=${m}-01&to=${monthEnd(m)}`);
      if (wanted.current === m) setRows(r); // a slower answer for another month is ignored
    } catch (e) { if (wanted.current === m) setMsg({ type: 'err', text: errText(e, 'Could not load the calendar') }); }
  }, []);
  React.useEffect(() => { const t = setTimeout(() => void load(month), 0); return () => clearTimeout(t); }, [load, month]);

  const go = (m: string) => { if (m !== month) { setRows(null); setMonth(m); } else void load(m); };
  const shown = (rows ?? []).filter((a) => (!type || a.type === type) && (!classId || a.whole_school || a.classes.some((c) => c.id === classId)));
  const remove = async (a: Activity) => {
    if (!window.confirm(`Delete "${a.name}"?${a.photo_count ? ` Its ${a.photo_count} photo(s) will also be deleted.` : ''} This cannot be undone.`)) return;
    try { await apiRequest(`/activities/${a.id}`, { method: 'DELETE' }); setMsg({ type: 'ok', text: `"${a.name}" deleted` }); await load(month); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not delete the activity') }); }
  };
  const small = `${btnSecondary} h-8 px-3`;

  return (
    <div className="space-y-4">
      <Notice msg={msg} />
      {panel?.kind === 'form' && <ActivityForm key={`${panel.entry?.id ?? 'new'}-${panel.date}`} ctx={ctx} entry={panel.entry} date={panel.date} onCancel={() => setPanel(null)}
        onSaved={(a) => { setPanel(null); setMsg({ type: 'ok', text: `"${a.name}" saved` }); go(a.start_date.slice(0, 7)); }} />}
      {panel?.kind === 'bulk' && <BulkUpload ctx={ctx} onCancel={() => setPanel(null)} onDone={(n) => { setPanel(null); setMsg({ type: 'ok', text: `${n} activities added` }); void load(month); }} />}
      <section className={`${card} p-4`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button type="button" className={small} aria-label="Previous month" onClick={() => go(addMonths(month, -1))}>‹</button>
            <h2 className="min-w-36 text-center font-bold text-[#0f1d3a]" aria-live="polite">{fmtMonth(month)}</h2>
            <button type="button" className={small} aria-label="Next month" onClick={() => go(addMonths(month, 1))}>›</button>
            {month !== today.slice(0, 7) && <button type="button" className={small} onClick={() => go(today.slice(0, 7))}>Today</button>}
          </div>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Type" className={inputCls} value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{ctx.types.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}</select>
            <select aria-label="Class" className={inputCls} value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">All classes</option>{ctx.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            {admin && <><button type="button" className={`${btnSecondary} h-9`} onClick={() => setPanel({ kind: 'bulk' })}>Upload from Excel</button>
              <button type="button" className={`${btnPrimary} h-9`} onClick={() => setPanel({ kind: 'form', entry: null, date: month === today.slice(0, 7) ? today : `${month}-01` })}>Add activity</button></>}
          </div>
        </div>
        <div className="hidden grid-cols-7 gap-1 sm:grid">
          {WEEK.map((d) => <div key={d} className="px-1 text-xs font-semibold text-slate-500">{d}</div>)}
          {monthCells(month).map((d, i) => d ? (
            <div key={d} className={`min-h-20 rounded-lg border p-1 ${d === today ? 'border-[#0060e0]' : 'border-slate-200'}`}>
              <span className={`text-xs ${d === today ? 'font-bold text-[#0060e0]' : 'text-slate-500'}`}>{Number(d.slice(8))}</span>
              {shown.filter((a) => a.start_date <= d && a.end_date >= d).map((a) => (
                <button key={a.id} type="button" title={`${a.name}, ${audience(a)}`} onClick={() => onPhotos(a.id)} className={`mt-0.5 block w-full truncate rounded px-1.5 py-0.5 text-left text-xs cursor-pointer hover:brightness-95 ${typeStyle(a.type)}`}>{a.name}</button>
              ))}
            </div>
          ) : <div key={`x${i}`} />)}
        </div>
      </section>
      <section className={card}>
        <h2 className="border-b border-slate-200 px-4 py-3 font-bold text-[#0f1d3a]">Activities in {fmtMonth(month)}</h2>
        {!rows && !msg && <p className="p-4 text-sm text-slate-500">Loading</p>}
        {rows && !shown.length && <p className="p-4 text-sm text-slate-500">No activity in this month.</p>}
        <ul className="divide-y divide-slate-100">{shown.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0"><p className="font-semibold text-slate-900">{a.name} <span className={`ml-1 rounded px-1.5 py-0.5 text-xs font-medium ${typeStyle(a.type)}`}>{typeLabel(a.type)}</span></p>
              <p className="text-sm text-slate-600">{fmtRange(a)} · {audience(a)}{a.details ? ` · ${a.details}` : ''}</p>
              {admin && <p className="text-xs text-slate-500">{[a.student_view && 'Students view', a.teacher_view && 'Teachers view', a.teacher_upload && 'Teachers upload'].filter(Boolean).join(' · ') || 'Only admin can see this'}</p>}</div>
            <div className="flex gap-2"><button type="button" className={small} onClick={() => onPhotos(a.id)}>Photos ({a.photo_count})</button>
              {admin && <><button type="button" className={small} onClick={() => { setPanel({ kind: 'form', entry: a, date: a.start_date }); window.setTimeout(() => document.querySelector('form')?.scrollIntoView({ block: 'center' }), 0); }}>Edit</button>
                <button type="button" className={`${small} text-rose-700`} onClick={() => remove(a)}>Delete</button></>}</div>
          </li>))}</ul>
      </section>
    </div>
  );
}
