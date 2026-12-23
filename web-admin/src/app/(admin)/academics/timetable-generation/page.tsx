'use client';

import React from 'react';
import { CalendarCog, Copy, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import CoverTab from './_components/CoverTab';
import Editor from './_components/Editor';
import { ActivityTab, BackupsTab } from './_components/HistoryTabs';
import { btnPrimary, btnSecondary, card, errText, fmtDateTime, inputCls, Msg, Notice, Plan, PlanListRow, SchoolData, td, th } from './_components/shared';

type Tab = 'plans' | 'cover' | 'backups' | 'activity';
const TABS: Array<[Tab, string]> = [['plans', 'Timetables'], ['cover', 'Absent Teacher'], ['backups', 'Backups'], ['activity', 'Activity']];

export default function TimetableGenerationPage() {
  const [tab, setTab] = React.useState<Tab>('plans');
  const [school, setSchool] = React.useState<SchoolData | null>(null);
  const [plans, setPlans] = React.useState<PlanListRow[] | null>(null);
  const [open, setOpen] = React.useState<Plan | null>(null);
  const [name, setName] = React.useState('');
  const [msg, setMsg] = React.useState<Msg>(null);
  const [busy, setBusy] = React.useState(false);

  const loadPlans = React.useCallback(async () => { try { setPlans(await apiRequest<PlanListRow[]>('/timetable-generation/plans')); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not load timetables') }); } }, []);
  const loadSchool = React.useCallback(async () => { try { setSchool(await apiRequest<SchoolData>('/timetable-generation/context')); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not load classes and teachers') }); } }, []);
  React.useEffect(() => { const t = setTimeout(() => { void loadPlans(); void loadSchool(); }, 0); return () => clearTimeout(t); }, [loadPlans, loadSchool]);

  const run = async (fn: () => Promise<void>, fallback: string) => { setBusy(true); setMsg(null); try { await fn(); } catch (e) { setMsg({ type: 'err', text: errText(e, fallback) }); } setBusy(false); };
  const openPlan = async (id: number) => { setOpen(await apiRequest<Plan>(`/timetable-generation/plans/${id}`)); };
  const create = (n: string, copyFrom?: number) => run(async () => { const r = await apiRequest<{ id: number }>('/timetable-generation/plans', { method: 'POST', body: JSON.stringify({ name: n, copyFrom }) }); setName(''); await loadPlans(); await openPlan(r.id); }, 'Could not make the timetable');

  if (open && school) return <Editor key={open.id} start={open} school={school} onClose={() => { setOpen(null); void loadPlans(); }} />;
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eaf4ff] text-[#0060e0]"><CalendarCog className="h-5 w-5" /></span>
        <h1 className="text-xl font-bold text-[#0f1d3a]">Timetable Generation</h1>{school && <span className="text-sm text-slate-500">Session {school.year.label}</span>}
      </div>
      <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1">{TABS.map(([k, label]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => { setTab(k); setMsg(null); }} className={`h-8 rounded-md px-4 text-sm font-semibold cursor-pointer ${tab === k ? 'bg-white text-[#0f1d3a] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>{label}</button>)}</div>
      <Notice msg={msg} />
      {tab === 'plans' && (
        <>
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void create(name.trim()); }}>
            <input aria-label="Name of the new timetable" placeholder="Name, e.g. Main timetable" maxLength={100} className={`${inputCls} h-10 w-72`} value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className={btnPrimary} disabled={busy || !name.trim() || !school}><Plus className="h-4 w-4" /> New timetable</button>
          </form>
          <div className={`${card} overflow-x-auto`}><table className="w-full"><thead><tr><th className={th}>Name</th><th className={th}>Periods placed</th><th className={th}>Clashes</th><th className={th}>Published</th><th className={th}>Last change</th><th /></tr></thead>
            <tbody>{plans?.map((p) => (
              <tr key={p.id} className="border-t border-slate-100"><td className={td}><button type="button" disabled={busy || !school} className="font-semibold text-[#0060e0] hover:underline cursor-pointer" onClick={() => void run(() => openPlan(p.id), 'Could not open')}>{p.name}</button></td>
                <td className={td}>{p.placed_periods} of {p.total_periods}</td><td className={`${td} ${p.hard_issues ? 'text-red-600' : ''}`}>{p.hard_issues || (p.placed_periods ? 'None' : '')}</td>
                <td className={td}>{p.published_at ? <>{fmtDateTime(p.published_at)}{p.published_version !== p.version && <span className="block text-xs text-amber-700">Changed since then</span>}</> : 'No'}</td>
                <td className={td}>{fmtDateTime(p.updated_at)}<span className="block text-xs text-slate-500">{p.updated_by_name}</span></td>
                <td className={td}><div className="flex justify-end gap-1.5">
                  <button type="button" title="Make a copy" aria-label={`Copy ${p.name}`} className={`${btnSecondary} h-8 px-2.5`} disabled={busy || !school} onClick={() => void create(`${p.name} copy`.slice(0, 100), p.id)}><Copy className="h-4 w-4" /></button>
                  <button type="button" title="Delete" aria-label={`Delete ${p.name}`} className={`${btnSecondary} h-8 px-2.5`} disabled={busy} onClick={() => { if (window.confirm(`Delete "${p.name}"? The published Class Timetable is not changed.`)) void run(async () => { await apiRequest(`/timetable-generation/plans/${p.id}`, { method: 'DELETE' }); await loadPlans(); }, 'Could not delete'); }}><Trash2 className="h-4 w-4" /></button></div></td></tr>))}
              {plans?.length === 0 && <tr><td colSpan={6} className={`${td} py-8 text-center text-slate-500`}>No timetable yet. Give a name above to start.</td></tr>}
              {!plans && !msg && <tr><td colSpan={6} className={`${td} py-8 text-center text-slate-500`}>Loading</td></tr>}</tbody></table></div>
        </>
      )}
      {tab === 'cover' && <CoverTab />}
      {tab === 'backups' && <BackupsTab />}
      {tab === 'activity' && <ActivityTab />}
    </div>
  );
}
