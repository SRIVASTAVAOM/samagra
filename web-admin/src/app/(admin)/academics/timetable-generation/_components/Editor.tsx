'use client';

import React from 'react';
import { ArrowLeft, Save, Undo2 } from 'lucide-react';
import { useUnsavedWarning } from '@/components/common/useUnsavedWarning';
import { apiRequest } from '@/lib/api';
import type { Names } from '@/lib/timetableEngine';
import GenerateTab from './GenerateTab';
import PrintTab from './PrintTab';
import PublishTab from './PublishTab';
import RulesTab from './RulesTab';
import SetupTab from './SetupTab';
import WorkloadTab from './WorkloadTab';
import { btnPrimary, btnSecondary, Doc, errText, Msg, Notice, Plan, SchoolData } from './shared';

type Tab = 'setup' | 'workload' | 'rules' | 'generate' | 'print' | 'publish';
const TABS: Array<[Tab, string]> = [['setup', '1. Days and periods'], ['workload', '2. Workload'], ['rules', '3. Conditions'], ['generate', '4. Generate'], ['print', '5. Print'], ['publish', '6. Publish']];
const docOf = (p: Plan): Doc => ({ name: p.name, setup: p.setup, lessons: p.lessons, placements: p.placements });

export default function Editor({ start, school, onClose }: { start: Plan; school: SchoolData; onClose: () => void }) {
  const [plan, setPlan] = React.useState(start);
  const [state, setState] = React.useState<{ doc: Doc; past: Doc[] }>(() => ({ doc: docOf(start), past: [] }));
  const [saved, setSaved] = React.useState<Doc>(state.doc);
  const [tab, setTab] = React.useState<Tab>(start.placements.length ? 'generate' : start.lessons.length ? 'workload' : 'setup');
  const [msg, setMsg] = React.useState<Msg>(null);
  const [saving, setSaving] = React.useState(false), [busy, setBusy] = React.useState(false);
  const { doc, past } = state;
  const dirty = doc !== saved;
  useUnsavedWarning(dirty);

  const change = React.useCallback((fn: (d: Doc) => Doc) => { setMsg(null); setState((s) => { const next = fn(s.doc); return next === s.doc ? s : { doc: next, past: [...s.past.slice(-29), s.doc] }; }); }, []);
  const names = React.useMemo(() => { const n: Names = {}; for (const x of [...school.sections, ...school.subjects, ...school.teachers]) n[x.id] = x.name; return n; }, [school]);

  const save = async () => {
    if (!doc.name.trim()) { setMsg({ type: 'err', text: 'Give the timetable a name' }); return; }
    const sent = doc;
    setSaving(true); setMsg(null);
    try {
      const r = await apiRequest<{ version: number; hardIssues: number }>(`/timetable-generation/plans/${plan.id}`, { method: 'PUT', body: JSON.stringify({ version: plan.version, ...sent }) });
      setPlan((p) => ({ ...p, version: r.version })); setSaved(sent);
      setMsg({ type: 'ok', text: r.hardIssues ? `Saved with ${r.hardIssues} mistakes. Correct them before publishing.` : 'Saved' });
    } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not save') }); }
    setSaving(false);
  };
  const props = { doc, change, school, names };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-label="Back to all timetables" className="rounded-lg p-2 hover:bg-slate-100 cursor-pointer" disabled={busy} onClick={() => { if (!dirty || window.confirm('You have changes that are not saved. Leave without saving?')) onClose(); }}><ArrowLeft className="h-5 w-5" /></button>
        <input aria-label="Timetable name" maxLength={100} value={doc.name} onChange={(e) => change((d) => ({ ...d, name: e.target.value }))} className="min-w-0 flex-1 rounded-lg border border-transparent px-2 py-1 text-xl font-bold text-[#0f1d3a] outline-none hover:border-slate-200 focus:border-[#0060e0]" />
        {dirty && <span className="text-xs font-semibold text-amber-700">Not saved</span>}
        <button type="button" className={btnSecondary} disabled={!past.length || busy || saving} onClick={() => { setMsg(null); setState((s) => (s.past.length ? { doc: s.past[s.past.length - 1], past: s.past.slice(0, -1) } : s)); }}><Undo2 className="h-4 w-4" /> Undo</button>
        <button type="button" className={btnPrimary} disabled={!dirty || busy || saving} onClick={() => void save()}><Save className="h-4 w-4" /> {saving ? 'Saving' : 'Save'}</button>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {TABS.map(([k, label]) => <button key={k} type="button" aria-pressed={tab === k} disabled={busy} onClick={() => { setTab(k); setMsg(null); }} className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold cursor-pointer disabled:cursor-default disabled:opacity-50 ${tab === k ? 'border-[#0060e0] text-[#0060e0]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{label}</button>)}
      </div>
      <Notice msg={msg} />
      {tab === 'setup' && <SetupTab {...props} />}
      {tab === 'workload' && <WorkloadTab {...props} />}
      {tab === 'rules' && <RulesTab {...props} />}
      {tab === 'generate' && <GenerateTab {...props} busy={busy} setBusy={setBusy} />}
      {tab === 'print' && <PrintTab {...props} />}
      {tab === 'publish' && <PublishTab {...props} plan={plan} dirty={dirty} onPublished={() => setPlan((p) => ({ ...p, published_at: new Date().toISOString(), published_version: p.version }))} />}
    </div>
  );
}
