'use client';

import React from 'react';
import { apiRequest } from '@/lib/api';
import { btnPrimary, btnSecondary, card, errText, fmtDateTime, Msg, Notice, Plan, TabProps } from './shared';

type Check = { errors: string[]; missing: number; newPeriods: number; oldPeriods: number; oldSections: number; substitutions: number; upcomingSubstitutions: number };

/** Sends the finished timetable to the Class Timetable, which the teacher and student app show. */
export default function PublishTab({ doc, school, names, plan, dirty, onPublished }: TabProps & { plan: Plan; dirty: boolean; onPublished: () => void }) {
  const sections = school.sections.filter((x) => doc.lessons.some((l) => l.sectionIds.includes(x.id)));
  const [off, setOff] = React.useState<Set<string>>(new Set());
  const [check, setCheck] = React.useState<Check | null>(null);
  const [okMissing, setOkMissing] = React.useState(false), [okReplace, setOkReplace] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<Msg>(null);
  const chosen = sections.filter((x) => !off.has(x.id)).map((x) => x.id);
  const replaces = !!check && (check.oldPeriods > 0 || check.substitutions > 0);

  const runCheck = async () => {
    setBusy(true); setMsg(null); setOkMissing(false); setOkReplace(false);
    try { setCheck(await apiRequest<Check>(`/timetable-generation/plans/${plan.id}/publish-check`, { method: 'POST', body: JSON.stringify({ sectionIds: chosen }) })); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not check') }); }
    setBusy(false);
  };
  const publish = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await apiRequest<{ written: number; replaced: number }>(`/timetable-generation/plans/${plan.id}/publish`, { method: 'POST', body: JSON.stringify({ version: plan.version, sectionIds: chosen, confirmMissing: okMissing, confirmReplace: okReplace }) });
      setMsg({ type: 'ok', text: `Published. ${r.written} periods are now in the Class Timetable. The old one is kept in Backups, where you can restore it.` });
      setCheck(null); onPublished();
    } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not publish') }); }
    setBusy(false);
  };

  return (
    <section className={`${card} space-y-4 p-5`}>
      <p className="text-sm text-slate-600">Publishing puts this timetable in the Class Timetable of the chosen classes. Teachers and students see it in the app.{plan.published_at && <> Last published {fmtDateTime(plan.published_at)}{plan.published_version !== plan.version && ', changed since then'}.</>}</p>
      <Notice msg={msg} />
      <div className="flex items-center gap-3"><h2 className="text-sm font-bold text-[#0f1d3a]">Classes ({chosen.length})</h2>
        <button type="button" className="text-sm font-semibold text-[#0060e0] hover:underline cursor-pointer" onClick={() => { setOff(chosen.length ? new Set(sections.map((x) => x.id)) : new Set()); setCheck(null); }}>{chosen.length ? 'Clear all' : 'Choose all'}</button></div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">{sections.map((x) => (
        <label key={x.id} className="flex items-center gap-2 text-sm cursor-pointer"><input type="checkbox" className="h-4 w-4" checked={!off.has(x.id)} onChange={() => { setOff((o) => { const n = new Set(o); if (n.has(x.id)) n.delete(x.id); else n.add(x.id); return n; }); setCheck(null); }} />{names[x.id]}</label>))}</div>
      {dirty && <p className="text-sm text-amber-700">Save your changes first.</p>}
      {!check && <button type="button" className={btnPrimary} disabled={busy || dirty || !chosen.length} onClick={() => void runCheck()}>{busy ? 'Checking' : 'Check before publishing'}</button>}
      {check && (
        <div className="space-y-3 rounded-lg border border-slate-200 p-4 text-sm">
          {check.errors.length > 0 ? (
            <><p className="font-semibold text-red-700">Cannot be published until these are corrected:</p><ul className="max-h-64 list-disc space-y-1 overflow-auto pl-5 text-red-700">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul></>
          ) : (
            <>
              <p className="font-semibold text-emerald-700">No clash found. {check.newPeriods} periods will be written.</p>
              {check.missing > 0 && <label className="flex items-start gap-2 cursor-pointer"><input type="checkbox" className="mt-0.5 h-4 w-4" checked={okMissing} onChange={(e) => setOkMissing(e.target.checked)} /> {check.missing} periods are not placed yet. Publish without them.</label>}
              {replaces && <label className="flex items-start gap-2 cursor-pointer"><input type="checkbox" className="mt-0.5 h-4 w-4" checked={okReplace} onChange={(e) => setOkReplace(e.target.checked)} />
                <span>Replace the present timetable of {check.oldSections} classes ({check.oldPeriods} periods). A backup is kept.{check.substitutions > 0 && <b className="text-amber-700"> {check.substitutions} substitutions of these classes will also go, {check.upcomingSubstitutions} of them for today or later.</b>}</span></label>}
            </>
          )}
          <div className="flex gap-2">
            {!check.errors.length && <button type="button" className={btnPrimary} disabled={busy || dirty || !check.newPeriods || (check.missing > 0 && !okMissing) || (replaces && !okReplace)} onClick={() => void publish()}>{busy ? 'Publishing' : 'Publish'}</button>}
            <button type="button" className={btnSecondary} disabled={busy || dirty} onClick={() => void runCheck()}>Check again</button>
          </div>
        </div>
      )}
    </section>
  );
}
