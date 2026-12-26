'use client';

import React from 'react';
import { apiRequest } from '@/lib/api';
import { Activity, btnPrimary, btnSecondary, card, Context, errText, inputCls, Msg, Notice, typeLabel } from './shared';

/** Add or edit one calendar entry (admin). */
export default function ActivityForm({ ctx, entry, date, onSaved, onCancel }: { ctx: Context; entry: Activity | null; date: string; onSaved: (a: Activity) => void; onCancel: () => void }) {
  const [f, setF] = React.useState(() => ({
    name: entry?.name ?? '', type: entry?.type ?? 'CELEBRATION', start_date: entry?.start_date ?? date, end_date: entry?.end_date ?? date, details: entry?.details ?? '',
    whole_school: entry?.whole_school ?? true, class_ids: entry?.classes.map((c) => c.id) ?? [],
    student_view: entry?.student_view ?? true, teacher_view: entry?.teacher_view ?? true, teacher_upload: entry?.teacher_upload ?? true,
  }));
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<Msg>(null);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  // A class of this activity that was switched off later still needs to be shown, so it can be removed
  const classes = [...ctx.classes, ...(entry?.classes.filter((c) => !ctx.classes.some((x) => x.id === c.id)) ?? [])];
  const pick = (id: string) => {
    const ids = f.class_ids.includes(id) ? f.class_ids.filter((x) => x !== id) : [...f.class_ids, id];
    set({ class_ids: ids, whole_school: ids.length === 0 });
  };
  const chip = (on: boolean) => `h-8 rounded-lg border px-3 text-sm cursor-pointer ${on ? 'border-[#0060e0] bg-blue-50 font-semibold text-[#0060e0]' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.name.trim().length < 2) return setMsg({ type: 'err', text: 'Write the activity name' });
    if (!f.start_date || !f.end_date || f.end_date < f.start_date) return setMsg({ type: 'err', text: 'The last date must be on or after the first date' });
    setBusy(true); setMsg(null);
    try {
      onSaved(await apiRequest<Activity>(entry ? `/activities/${entry.id}` : '/activities', { method: entry ? 'PUT' : 'POST', body: JSON.stringify(f) }));
    } catch (err) { setMsg({ type: 'err', text: errText(err, 'Could not save the activity') }); setBusy(false); }
  };

  return (
    <form onSubmit={save} className={`${card} space-y-4 p-5`}>
      <h2 className="font-bold text-[#0f1d3a]">{entry ? 'Edit activity' : 'Add activity'}</h2>
      <Notice msg={msg} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm text-slate-600">Activity name<input className={`${inputCls} mt-1 w-full`} value={f.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} /></label>
        <label className="text-sm text-slate-600">Type<select className={`${inputCls} mt-1 w-full`} value={f.type} onChange={(e) => set({ type: e.target.value })}>{ctx.types.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}</select></label>
        <label className="text-sm text-slate-600">From<input type="date" className={`${inputCls} mt-1 w-full`} value={f.start_date} onChange={(e) => set({ start_date: e.target.value, end_date: f.end_date < e.target.value ? e.target.value : f.end_date })} /></label>
        <label className="text-sm text-slate-600">To<input type="date" className={`${inputCls} mt-1 w-full`} value={f.end_date} min={f.start_date} onChange={(e) => set({ end_date: e.target.value })} /></label>
      </div>
      <fieldset><legend className="mb-2 text-sm text-slate-600">Classes (select one or more)</legend>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={f.whole_school} className={chip(f.whole_school)} onClick={() => set({ whole_school: true, class_ids: [] })}>Whole school</button>
          {classes.map((c) => <button key={c.id} type="button" aria-pressed={f.class_ids.includes(c.id)} className={chip(f.class_ids.includes(c.id))} onClick={() => pick(c.id)}>{c.name}</button>)}
        </div></fieldset>
      <label className="block text-sm text-slate-600">Details (optional)<input className={`${inputCls} mt-1 w-full`} value={f.details} maxLength={500} onChange={(e) => set({ details: e.target.value })} /></label>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-700">
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.student_view} onChange={(e) => set({ student_view: e.target.checked })} />Students can view</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.teacher_view} onChange={(e) => set({ teacher_view: e.target.checked, teacher_upload: e.target.checked && f.teacher_upload })} />Teachers can view</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.teacher_upload} disabled={!f.teacher_view} onChange={(e) => set({ teacher_upload: e.target.checked })} />Teachers can upload photos</label>
      </div>
      <div className="flex gap-2"><button type="submit" className={btnPrimary} disabled={busy}>{busy ? 'Saving' : 'Save'}</button><button type="button" className={btnSecondary} onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
