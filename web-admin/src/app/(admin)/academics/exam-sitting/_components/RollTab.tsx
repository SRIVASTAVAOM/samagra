'use client';

import React from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useUnsavedWarning } from '@/components/common/useUnsavedWarning';
import { apiRequest } from '@/lib/api';
import { byRoll, giveAll, giveMissing, moveRow, repeated, RollOrder, RollRow } from '@/lib/rollNumbers';
import { btnPrimary, btnSecondary, card, ClassRow, errText, inputCls, Msg, Notice, td, th } from './shared';

type Row = RollRow & { father: string | null };
const LEAVE = 'The roll numbers are not saved. Leave without saving?';

/** Roll numbers of one section. Everything can be changed here until Save; Save writes them for the whole of SAMAGRA. */
export default function RollTab({ classes, reload, setDirty }: { classes: ClassRow[]; reload: () => Promise<void>; setDirty: (d: boolean) => void }) {
  const [pick, setPick] = React.useState('');
  const [start, setStart] = React.useState<Row[] | null>(null);
  const [rows, setRows] = React.useState<Row[]>([]);
  const [order, setOrder] = React.useState<RollOrder>('ADM');
  const [gaps, setGaps] = React.useState(true);
  const [msg, setMsg] = React.useState<Msg>(null);
  const [busy, setBusy] = React.useState(false);
  const old = new Map(start?.map((r) => [r.id, r.roll ?? '']));
  const changed = rows.filter((r) => (r.roll ?? '').trim() !== old.get(r.id)).length;
  const twice = repeated(rows), empty = rows.filter((r) => !r.roll?.trim()).length;
  useUnsavedWarning(changed > 0, LEAVE);
  React.useEffect(() => { setDirty(changed > 0); return () => setDirty(false); }, [changed, setDirty]);

  const load = async (value: string) => {
    setPick(value); setStart(null); setRows([]);
    if (!value) return;
    const [classId, sectionId] = value.split('|');
    try { const r = byRoll(await apiRequest<Row[]>(`/exam-sitting/roll-numbers?classId=${classId}&sectionId=${sectionId}`)); setStart(r); setRows(r); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not load the students') }); }
  };
  const save = async () => {
    const [classId, sectionId] = pick.split('|');
    setBusy(true); setMsg(null);
    try {
      const r = await apiRequest<{ changed: number }>('/exam-sitting/roll-numbers', { method: 'PUT', body: JSON.stringify({ classId, sectionId: sectionId || null, items: rows.map((x) => ({ studentId: x.id, old: old.get(x.id) || null, roll: x.roll?.trim() || null })) }) });
      await load(pick); await reload();
      setMsg({ type: 'ok', text: `Saved. ${r.changed} roll numbers changed. They now show in the student list, attendance, marks, reports and the app.` });
    } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not save') }); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <Notice msg={msg} />
      <section className={`${card} flex flex-wrap items-end gap-4 p-5`}>
        <label className="text-xs text-slate-600">Class and section<select className={`${inputCls} mt-1 block w-56`} value={pick} onChange={(e) => { if (changed && !window.confirm(LEAVE)) return; setMsg(null); void load(e.target.value); }}>
          <option value="">Choose</option>{classes.flatMap((c) => (c.sections.length ? c.sections.map((s) => <option key={s.id} value={`${c.id}|${s.id}`}>{c.name}-{s.name} ({s.noRoll ? `${s.noRoll} of ${s.students} empty` : `${s.students} students`})</option>) : [<option key={c.id} value={`${c.id}|`}>{c.name}</option>]))}</select></label>
        {start && <>
          <label className="text-xs text-slate-600">Order<select className={`${inputCls} mt-1 block`} value={order} onChange={(e) => setOrder(e.target.value as RollOrder)}><option value="ADM">Admission number</option><option value="NAME">Name, A to Z</option></select></label>
          <div><button type="button" className={btnSecondary} disabled={!empty} onClick={() => { setRows(giveMissing(rows, order, gaps)); setMsg(null); }}>Give numbers to the {empty} empty</button></div>
          <button type="button" className={btnSecondary} disabled={!rows.length} onClick={() => { if (rows.every((r) => !r.roll) || window.confirm('Give new numbers from 1 to the whole section? Present numbers will change when you save.')) { setRows(giveAll(rows, order)); setMsg(null); } }}>New numbers for the whole section</button>
          <label className="flex h-10 items-center gap-2 text-sm text-slate-700 cursor-pointer"><input type="checkbox" className="h-4 w-4" checked={gaps} onChange={(e) => setGaps(e.target.checked)} /> Use free numbers in between</label>
        </>}
      </section>
      {start && (
        <section className={card}>
          <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-t-xl border-b border-slate-200 bg-white px-4 py-3">
            <span className="mr-auto text-sm text-slate-600">{rows.length} students{changed > 0 && <b className="text-amber-700">, {changed} not saved</b>}{twice.size > 0 && <b className="text-red-600">, {twice.size} students share a number</b>}</span>
            <button type="button" className={`${btnSecondary} h-9`} disabled={!changed || busy} onClick={() => { setRows(start); setMsg(null); }}>Undo all</button>
            <button type="button" className={`${btnPrimary} h-9`} disabled={!changed || busy || twice.size > 0} onClick={() => void save()}>{busy ? 'Saving' : 'Save'}</button>
          </div>
          <div className="overflow-x-auto"><table className="w-full"><thead><tr><th className={th}>Roll no.</th><th className={th}>Student</th><th className={th}>Admission no.</th><th className={th}>Father</th><th className={th}>Before</th><th className={th}>Move</th></tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={r.id} className={`border-t border-slate-100 ${twice.has(r.id) ? 'bg-red-50' : ''}`}>
                <td className={td}><input aria-label={`Roll number of ${r.name}`} maxLength={20} className={`${inputCls} w-20 ${twice.has(r.id) ? 'border-red-400 text-red-700' : ''}`} value={r.roll ?? ''} onChange={(e) => setRows(rows.map((x) => (x.id === r.id ? { ...x, roll: e.target.value } : x)))} /></td>
                <td className={td}>{r.name}</td><td className={td}>{r.adm}</td><td className={td}>{r.father}</td><td className={`${td} text-slate-500`}>{(r.roll ?? '').trim() !== old.get(r.id) ? old.get(r.id) || 'Empty' : ''}</td>
                <td className={td}><div className="flex gap-1">
                  <button type="button" aria-label={`Move ${r.name} up`} disabled={!i || !r.roll || !rows[i - 1].roll} className="rounded border border-slate-200 p-1.5 hover:bg-slate-50 disabled:opacity-30 cursor-pointer" onClick={() => setRows(moveRow(rows, i, -1))}><ArrowUp className="h-3.5 w-3.5" /></button>
                  <button type="button" aria-label={`Move ${r.name} down`} disabled={i === rows.length - 1 || !r.roll || !rows[i + 1].roll} className="rounded border border-slate-200 p-1.5 hover:bg-slate-50 disabled:opacity-30 cursor-pointer" onClick={() => setRows(moveRow(rows, i, 1))}><ArrowDown className="h-3.5 w-3.5" /></button></div></td></tr>))}
              {!rows.length && <tr><td colSpan={6} className={`${td} py-8 text-center text-slate-500`}>No students in this section.</td></tr>}</tbody></table></div>
        </section>
      )}
    </div>
  );
}
