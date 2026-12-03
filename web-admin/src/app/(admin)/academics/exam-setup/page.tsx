'use client';

/**
 * Academics → Exams → Exam Setup (masters of the exam module)
 *   Class Groups: classes, grading scales, terms (attendance rule), tests (max marks),
 *                 report card columns (as is / best of / average / sum, "out of"),
 *                 subjects (scholastic / co-scholastic, order, tests not taken),
 *                 report card types and the final (annual) result rule.
 *   Grading Scales, Signatures (principal, coordinators per class, class teacher per section), Remarks Bank.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, Upload, Copy } from 'lucide-react';
import { API_BASE_URL, ApiError } from '@/lib/api';
import { docUpload } from '@/lib/docApi';
import {
  Btn, Empty, Field, Input, Notice, PageHeader, Panel, Select, Tabs, Tag, cx, useDialog, useToast, ToastProvider, DialogProvider,
} from '@/components/fees/ui';

// ---------------------------------------------------------------------------
// Types and API
// ---------------------------------------------------------------------------
type Method = 'AS_IS' | 'BEST_OF' | 'AVERAGE' | 'SUM';
interface Test { key: string; name: string; maxMarks: number }
interface Column { key: string; label: string; outOf: number; method: Method; tests: string[] }
interface Term { key: string; name: string; weight: number; attendance: { mode: 'AUTO' | 'MANUAL'; from?: string | null; to?: string | null }; tests: Test[]; columns: Column[] }
interface Subj { key: string; subjectId: string | null; name: string; kind: 'SCHOLASTIC' | 'CO_SCHOLASTIC'; skipTests: string[] }
interface ReportType { key: string; title: string; terms: string[]; showFinal: boolean }
interface Structure { terms: Term[]; subjects: Subj[]; reportTypes: ReportType[]; final: { method: 'AVERAGE' | 'SUM' | 'WEIGHTED' | 'LAST_TERM'; label: string } }
interface Group { id: number; updated_at: string; name: string; scholastic_scale_id: number | null; co_scholastic_scale_id: number | null; structure: Structure; class_ids: string[] }
interface Band { grade: string; min?: number | null; max?: number | null; description?: string }
interface Scale { id: number; name: string; kind: 'SCHOLASTIC' | 'CO_SCHOLASTIC'; bands: Band[] }
interface Sig { id: number; role: 'PRINCIPAL' | 'COORDINATOR' | 'CLASS_TEACHER'; name: string; asset_id: number | null }
interface SigMap { class_id: string; section_id: string | null; role: 'COORDINATOR' | 'CLASS_TEACHER'; signature_id: number }
interface Ctx {
  session: { id: string; label: string }; sessions: { id: string; label: string; is_current: boolean }[];
  classes: { id: string; name: string; sections: { id: string; name: string }[] }[]; subjects: { id: string; name: string; code: string }[];
  scales: Scale[]; groups: Group[]; signatures: Sig[]; signatureMap: SigMap[]; remarks: { id: number; text: string }[];
}

const token = () => { try { return localStorage.getItem('school_erp_token') ?? ''; } catch { return ''; } };
async function api<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE_URL}/exam-setup${path}`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(j.error || `Request failed (${res.status})`, res.status, j.details);
  return (j.data !== undefined ? j.data : j) as T;
}
const newKey = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}`;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const METHOD_LABEL: Record<Method, string> = { AS_IS: 'As it is', BEST_OF: 'Best of', AVERAGE: 'Average', SUM: 'Sum' };
const FINAL_LABEL = { AVERAGE: 'Average of terms', SUM: 'Sum of terms', WEIGHTED: 'Weighted (term %)', LAST_TERM: 'Last term only' } as const;

function move<T>(list: T[], i: number, d: -1 | 1): T[] {
  const j = i + d; if (j < 0 || j >= list.length) return list;
  const n = [...list]; [n[i], n[j]] = [n[j], n[i]]; return n;
}

export default function ExamSetupPage() {
  return (
    <ToastProvider>
      <DialogProvider>
        <ExamSetup />
      </DialogProvider>
    </ToastProvider>
  );
}

type TabKey = 'groups' | 'scales' | 'signatures' | 'remarks';

function ExamSetup() {
  const toast = useToast();
  const [tab, setTab] = useState<TabKey>('groups');
  const [sessionId, setSessionId] = useState<string>('');
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (sid?: string) => {
    try {
      const c = await api<Ctx>('GET', `/context${sid ? `?sessionId=${sid}` : ''}`);
      setCtx(c); setSessionId(c.session.id); setError(null);
    } catch (e: unknown) {
      const err = e as ApiError;
      setError(err.statusCode === 404 ? 'Exam Setup is not available on the server yet. Deploy the latest backend, then reload this page.' : err.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (error) return (<><PageHeader title="Exam Setup" /><Notice kind="error">{error}</Notice></>);
  if (!ctx) return (<><PageHeader title="Exam Setup" /><Panel><Empty>Loading…</Empty></Panel></>);

  return (
    <>
      <PageHeader title="Exam Setup" sub="Masters of the exam module: class groups and their tests, report card columns, grading, signatures and remarks.">
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <span>Session</span>
          <Select className="w-40" value={sessionId} onChange={(e) => load(e.target.value)}>
            {ctx.sessions.map((s) => <option key={s.id} value={s.id}>{s.label}{s.is_current ? ' (current)' : ''}</option>)}
          </Select>
        </label>
      </PageHeader>
      <Tabs<TabKey> value={tab} onChange={setTab} items={[['groups', 'Class Groups & Tests'], ['scales', 'Grading Scales'], ['signatures', 'Signatures'], ['remarks', 'Remarks Bank']]} />
      {tab === 'groups' && <GroupsTab ctx={ctx} reload={() => load(sessionId)} toast={toast} />}
      {tab === 'scales' && <ScalesTab ctx={ctx} reload={() => load(sessionId)} />}
      {tab === 'signatures' && <SignaturesTab ctx={ctx} reload={() => load(sessionId)} />}
      {tab === 'remarks' && <RemarksTab ctx={ctx} reload={() => load(sessionId)} />}
    </>
  );
}

// ===========================================================================
// Class groups
// ===========================================================================
function GroupsTab({ ctx, reload, toast }: { ctx: Ctx; reload: () => Promise<void>; toast: (t: string, e?: boolean) => void }) {
  const ask = useDialog();
  const [picked, setSelected] = useState<number | null>(ctx.groups[0]?.id ?? null);
  // Falls back to the first group when the chosen one is gone (deleted or another session)
  const group = ctx.groups.find((g) => g.id === picked) ?? ctx.groups[0] ?? null;
  const selected = group?.id ?? null;

  const create = async () => {
    const v = await ask({
      heading: 'New class group', confirm: 'Create',
      text: 'A class group is a set of classes with the same tests and report card, e.g. VI - VIII.',
      fields: [
        { name: 'name', label: 'Group name', required: true, placeholder: 'e.g. VI - VIII' },
        { name: 'template', label: 'Start from', type: 'select', value: 'CBSE', options: [['CBSE', 'CBSE template (PT, Notebook, Subject Enrichment, Exam)'], ['EMPTY', 'Empty']] },
      ],
    });
    if (!v) return;
    try {
      const g = await api<Group>('POST', '/groups', { sessionId: ctx.session.id, name: v.name.trim(), template: v.template });
      toast(`Class group ${g.name} created`); await reload(); setSelected(g.id);
    } catch (e: unknown) { toast((e as Error).message, true); }
  };

  const copy = async () => {
    const others = ctx.sessions.filter((s) => s.id !== ctx.session.id);
    if (!others.length) { toast('Add another session in Masters → Session first', true); return; }
    const v = await ask({
      heading: 'Copy class groups', confirm: 'Copy',
      text: `Copy all class groups of ${ctx.session.label} with their tests, columns, subjects and report cards. Groups with the same name in the other session are skipped. Attendance dates are cleared.`,
      fields: [{ name: 'to', label: 'Copy to session', type: 'select', value: others[0].id, options: others.map((s) => [s.id, s.label]) }],
    });
    if (!v) return;
    try {
      const r = await api<{ copied: number; skipped: string[] }>('POST', '/groups/copy', { fromSessionId: ctx.session.id, toSessionId: v.to });
      toast(`${r.copied} group(s) copied${r.skipped.length ? `; skipped: ${r.skipped.join(', ')}` : ''}`);
    } catch (e: unknown) { toast((e as Error).message, true); }
  };

  const inGroup = new Map<string, string>();
  for (const g of ctx.groups) for (const c of g.class_ids) inGroup.set(c, g.name);
  const unassigned = ctx.classes.filter((c) => !inGroup.has(c.id));

  return (
    <div className="grid gap-4 xl:grid-cols-[260px_minmax(0,1fr)] items-start">
      <Panel title="Class groups" bodyClass="p-3" actions={<Btn size="sm" onClick={create}><Plus size={13} className="inline -mt-0.5" aria-hidden="true" /> New</Btn>}>
        {!ctx.groups.length ? <Empty>No class groups in {ctx.session.label} yet.</Empty> : (
          <ul className="space-y-1">
            {ctx.groups.map((g) => (
              <li key={g.id}>
                <button type="button" onClick={() => setSelected(g.id)}
                  className={cx('w-full rounded-lg px-3 py-2 text-left text-sm cursor-pointer', selected === g.id ? 'bg-[#4B49AC] text-white' : 'hover:bg-[#F5F7FF]')}>
                  <div className="font-medium">{g.name}</div>
                  <div className={cx('text-xs', selected === g.id ? 'text-white/80' : 'text-slate-500')}>
                    {g.class_ids.map((id) => ctx.classes.find((c) => c.id === id)?.name).filter(Boolean).join(', ') || 'No classes'}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
        {unassigned.length > 0 && ctx.groups.length > 0 && (
          <p className="mt-3 px-1 text-xs text-amber-700">Not in any group: {unassigned.map((c) => c.name).join(', ')}</p>
        )}
        <div className="mt-3 border-t border-[#F0F1FA] pt-3">
          <Btn size="sm" onClick={copy} disabled={!ctx.groups.length}><Copy size={13} className="inline -mt-0.5 mr-1" aria-hidden="true" />Copy to another session</Btn>
        </div>
      </Panel>
      {group ? <GroupEditor key={`${group.id}-${group.updated_at}`} ctx={ctx} group={group} inGroup={inGroup} reload={reload} toast={toast} />
        : <Panel><Empty>Create a class group to set up tests and report cards.</Empty></Panel>}
    </div>
  );
}

function GroupEditor({ ctx, group, inGroup, reload, toast }: { ctx: Ctx; group: Group; inGroup: Map<string, string>; reload: () => Promise<void>; toast: (t: string, e?: boolean) => void }) {
  const ask = useDialog();
  const [name, setName] = useState(group.name);
  const [classIds, setClassIds] = useState<string[]>(group.class_ids);
  const [sch, setSch] = useState<number | null>(group.scholastic_scale_id);
  const [co, setCo] = useState<number | null>(group.co_scholastic_scale_id);
  const [s, setS] = useState<Structure>(clone(group.structure));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const upd = (fn: (x: Structure) => void) => { setS((cur) => { const n = clone(cur); fn(n); return n; }); setDirty(true); };
  const allTests = s.terms.flatMap((t) => t.tests.map((x) => ({ ...x, term: t.name })));

  const save = async () => {
    setBusy(true);
    try {
      await api('PUT', `/groups/${group.id}`, { name: name.trim(), classIds, scholasticScaleId: sch, coScholasticScaleId: co, structure: s });
      toast(`${name.trim()} saved`); setDirty(false); await reload();
    } catch (e: unknown) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!(await ask({ heading: `Delete ${group.name}?`, text: 'The class group and its test setup will be deleted.', confirm: 'Delete', danger: true }))) return;
    try { await api('DELETE', `/groups/${group.id}`); toast(`${group.name} deleted`); await reload(); } catch (e: unknown) { toast((e as Error).message, true); }
  };

  // Removing a term or test also removes it from columns, subjects and report cards
  const removeTerm = (ti: number) => upd((x) => {
    const t = x.terms[ti]; const keys = new Set(t.tests.map((k) => k.key));
    x.terms.splice(ti, 1);
    x.subjects.forEach((sb) => { sb.skipTests = sb.skipTests.filter((k) => !keys.has(k)); });
    x.reportTypes.forEach((r) => { r.terms = r.terms.filter((k) => k !== t.key); });
  });
  const removeTest = (ti: number, i: number) => upd((x) => {
    const k = x.terms[ti].tests[i].key;
    x.terms[ti].tests.splice(i, 1);
    x.terms[ti].columns.forEach((c) => { c.tests = c.tests.filter((t) => t !== k); });
    x.subjects.forEach((sb) => { sb.skipTests = sb.skipTests.filter((t) => t !== k); });
  });

  return (
    <div className="space-y-4 min-w-0">
      <div className="sticky top-16 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 shadow-[0_2px_10px_rgba(75,73,172,0.08)]">
        <div className="flex items-center gap-2 text-sm">
          <b>{group.name}</b>{dirty ? <Tag tone="hold">Unsaved changes</Tag> : <Tag tone="ok">Saved</Tag>}
        </div>
        <div className="flex gap-2">
          <Btn kind="danger" size="sm" onClick={remove}>Delete group</Btn>
          <Btn kind="primary" onClick={save} disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save'}</Btn>
        </div>
      </div>

      <Panel title="Group">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Group name"><Input value={name} maxLength={80} onChange={(e) => { setName(e.target.value); setDirty(true); }} /></Field>
          <Field label="Grading for marks (scholastic)">
            <Select value={sch ?? ''} onChange={(e) => { setSch(e.target.value ? Number(e.target.value) : null); setDirty(true); }}>
              <option value="">None</option>
              {ctx.scales.filter((x) => x.kind === 'SCHOLASTIC').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </Field>
          <Field label="Grading for co-scholastic">
            <Select value={co ?? ''} onChange={(e) => { setCo(e.target.value ? Number(e.target.value) : null); setDirty(true); }}>
              <option value="">None</option>
              {ctx.scales.filter((x) => x.kind === 'CO_SCHOLASTIC').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </Field>
        </div>
        <div className="mt-3">
          <div className="mb-1 text-xs font-semibold text-slate-600">Classes in this group</div>
          <div className="flex flex-wrap gap-2">
            {ctx.classes.map((c) => {
              const other = inGroup.get(c.id);
              const taken = !!other && other !== group.name;
              const on = classIds.includes(c.id);
              return (
                <label key={c.id} title={taken ? `In ${other}` : undefined}
                  className={cx('flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm', taken ? 'border-slate-200 text-slate-400' : on ? 'border-[#4B49AC] bg-[#F5F7FF] text-[#4B49AC]' : 'border-slate-200 cursor-pointer')}>
                  <input type="checkbox" disabled={taken} checked={on} onChange={(e) => { setClassIds(e.target.checked ? [...classIds, c.id] : classIds.filter((x) => x !== c.id)); setDirty(true); }} />
                  {c.name}{taken && <span className="text-[10px]">({other})</span>}
                </label>
              );
            })}
          </div>
        </div>
      </Panel>

      {s.terms.map((t, ti) => (
        <TermEditor key={t.key} term={t} index={ti} count={s.terms.length} weighted={s.final.method === 'WEIGHTED'}
          set={(fn) => upd((x) => fn(x.terms[ti]))} moveTerm={(d) => upd((x) => { x.terms = move(x.terms, ti, d); })}
          removeTerm={() => removeTerm(ti)} removeTest={(i) => removeTest(ti, i)} />
      ))}
      {s.terms.length < 4 && (
        <Btn onClick={() => upd((x) => { x.terms.push({ key: newKey('term'), name: `Term ${['I', 'II', 'III', 'IV'][x.terms.length]}`, weight: 0, attendance: { mode: 'MANUAL', from: null, to: null }, tests: [], columns: [] }); })}>
          <Plus size={13} className="inline -mt-0.5" aria-hidden="true" /> Add term
        </Btn>
      )}

      <SubjectsEditor s={s} upd={upd} subjects={ctx.subjects} allTests={allTests} />
      <ReportTypesEditor s={s} upd={upd} />
      <ReportPreview s={s} />
    </div>
  );
}

function TermEditor({ term: t, index, count, weighted, set, moveTerm, removeTerm, removeTest }: {
  term: Term; index: number; count: number; weighted: boolean; set: (fn: (t: Term) => void) => void;
  moveTerm: (d: -1 | 1) => void; removeTerm: () => void; removeTest: (i: number) => void;
}) {
  const ask = useDialog();
  return (
    <Panel title={<span>{t.name || 'Term'}</span>} actions={
      <div className="flex items-center gap-1">
        <button type="button" aria-label="Move term up" disabled={index === 0} onClick={() => moveTerm(-1)} className="p-1 text-slate-500 disabled:opacity-30"><ArrowUp size={14} /></button>
        <button type="button" aria-label="Move term down" disabled={index === count - 1} onClick={() => moveTerm(1)} className="p-1 text-slate-500 disabled:opacity-30"><ArrowDown size={14} /></button>
        {count > 1 && <Btn size="sm" kind="danger" onClick={async () => { if (await ask({ heading: `Remove ${t.name}?`, text: 'Its tests and columns are removed too.', confirm: 'Remove', danger: true })) removeTerm(); }}>Remove term</Btn>}
      </div>
    }>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Term name"><Input value={t.name} maxLength={40} onChange={(e) => set((x) => { x.name = e.target.value; })} /></Field>
        {weighted && <Field label="Weight in final result (%)"><Input type="number" min={0} max={100} value={t.weight} onChange={(e) => set((x) => { x.weight = Number(e.target.value) || 0; })} /></Field>}
        <Field label="Attendance on report card">
          <Select value={t.attendance.mode} onChange={(e) => set((x) => { x.attendance.mode = e.target.value as 'AUTO' | 'MANUAL'; })}>
            <option value="MANUAL">Entered by class teacher</option>
            <option value="AUTO">From attendance records (dates)</option>
          </Select>
        </Field>
        {t.attendance.mode === 'AUTO' && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="From"><Input type="date" value={t.attendance.from ?? ''} onChange={(e) => set((x) => { x.attendance.from = e.target.value || null; })} /></Field>
            <Field label="To"><Input type="date" value={t.attendance.to ?? ''} onChange={(e) => set((x) => { x.attendance.to = e.target.value || null; })} /></Field>
          </div>
        )}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold text-slate-800">Tests</div>
              <div className="text-xs text-slate-500">Marks are entered for these, out of the max marks.</div>
            </div>
            <Btn size="sm" onClick={() => set((x) => { x.tests.push({ key: newKey('t'), name: '', maxMarks: 10 }); })}><Plus size={13} className="inline -mt-0.5" aria-hidden="true" /> Test</Btn>
          </div>
          {!t.tests.length ? <p className="text-sm text-slate-500">No tests yet.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500"><th className="pb-1 font-medium">Test name</th><th className="pb-1 font-medium w-28">Max marks</th><th className="w-20" /></tr></thead>
              <tbody>
                {t.tests.map((x, i) => (
                  <tr key={x.key}>
                    <td className="py-1 pr-2"><Input value={x.name} maxLength={40} placeholder="e.g. PT-I" onChange={(e) => set((tt) => { tt.tests[i].name = e.target.value; })} /></td>
                    <td className="py-1 pr-2"><Input type="number" min={1} max={1000} value={x.maxMarks} onChange={(e) => set((tt) => { tt.tests[i].maxMarks = Number(e.target.value) || 0; })} /></td>
                    <td className="py-1 whitespace-nowrap">
                      <button type="button" aria-label="Up" disabled={i === 0} onClick={() => set((tt) => { tt.tests = move(tt.tests, i, -1); })} className="p-1 text-slate-500 disabled:opacity-30"><ArrowUp size={13} /></button>
                      <button type="button" aria-label="Down" disabled={i === t.tests.length - 1} onClick={() => set((tt) => { tt.tests = move(tt.tests, i, 1); })} className="p-1 text-slate-500 disabled:opacity-30"><ArrowDown size={13} /></button>
                      <button type="button" aria-label={`Remove ${x.name}`} onClick={() => removeTest(i)} className="p-1 text-slate-400 hover:text-red-600"><Trash2 size={13} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold text-slate-800">Report card columns</div>
              <div className="text-xs text-slate-500">What the report card shows, made from the tests.</div>
            </div>
            <Btn size="sm" disabled={!t.tests.length} onClick={() => set((x) => { x.columns.push({ key: newKey('c'), label: '', outOf: x.tests[0]?.maxMarks ?? 10, method: 'AS_IS', tests: x.tests[0] ? [x.tests[0].key] : [] }); })}>
              <Plus size={13} className="inline -mt-0.5" aria-hidden="true" /> Column
            </Btn>
          </div>
          {!t.columns.length ? <p className="text-sm text-slate-500">No columns yet.</p> : (
            <div className="space-y-2">
              {t.columns.map((c, i) => (
                <div key={c.key} className="rounded-xl border border-[#F0F1FA] p-2.5">
                  <div className="grid grid-cols-[minmax(0,1.4fr)_5.5rem_minmax(0,1.2fr)_auto] gap-2 items-end">
                    <Field label="Column heading"><Input value={c.label} maxLength={60} placeholder="e.g. Periodic Test" onChange={(e) => set((x) => { x.columns[i].label = e.target.value; })} /></Field>
                    <Field label="Out of"><Input type="number" min={1} max={1000} value={c.outOf} onChange={(e) => set((x) => { x.columns[i].outOf = Number(e.target.value) || 0; })} /></Field>
                    <Field label="How">
                      <Select value={c.method} onChange={(e) => set((x) => { const m = e.target.value as Method; x.columns[i].method = m; if (m === 'AS_IS') x.columns[i].tests = x.columns[i].tests.slice(0, 1); })}>
                        {(Object.keys(METHOD_LABEL) as Method[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
                      </Select>
                    </Field>
                    <div className="pb-1 whitespace-nowrap">
                      <button type="button" aria-label="Up" disabled={i === 0} onClick={() => set((x) => { x.columns = move(x.columns, i, -1); })} className="p-1 text-slate-500 disabled:opacity-30"><ArrowUp size={13} /></button>
                      <button type="button" aria-label="Down" disabled={i === t.columns.length - 1} onClick={() => set((x) => { x.columns = move(x.columns, i, 1); })} className="p-1 text-slate-500 disabled:opacity-30"><ArrowDown size={13} /></button>
                      <button type="button" aria-label={`Remove ${c.label}`} onClick={() => set((x) => { x.columns.splice(i, 1); })} className="p-1 text-slate-400 hover:text-red-600"><Trash2 size={13} /></button>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-xs text-slate-500">{c.method === 'AS_IS' ? 'Test:' : 'Tests:'}</span>
                    {t.tests.map((x) => {
                      const on = c.tests.includes(x.key);
                      return (
                        <label key={x.key} className={cx('flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs cursor-pointer', on ? 'border-[#4B49AC] bg-[#F5F7FF] text-[#4B49AC]' : 'border-slate-200')}>
                          <input type={c.method === 'AS_IS' ? 'radio' : 'checkbox'} name={`col-${c.key}`} checked={on}
                            onChange={(e) => set((tt) => { const col = tt.columns[i]; col.tests = col.method === 'AS_IS' ? [x.key] : e.target.checked ? [...col.tests, x.key] : col.tests.filter((k) => k !== x.key); })} />
                          {x.name || 'Unnamed'} ({x.maxMarks})
                        </label>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500">{explain(c, t.tests)}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Panel>
  );
}

function explain(c: Column, tests: Test[]) {
  const used = c.tests.map((k) => tests.find((t) => t.key === k)).filter(Boolean) as Test[];
  if (!used.length) return 'Choose the test(s) for this column.';
  const conv = (t: Test) => (t.maxMarks === c.outOf ? `${t.name}` : `${t.name} (${t.maxMarks}) shown out of ${c.outOf}`);
  if (c.method === 'AS_IS') return `Shows ${conv(used[0])}.`;
  if (c.method === 'BEST_OF') return `Each test is made out of ${c.outOf}; the highest of ${used.map((t) => t.name).join(', ')} is shown.`;
  if (c.method === 'AVERAGE') return `Each test is made out of ${c.outOf}; the average of ${used.map((t) => t.name).join(', ')} is shown.`;
  const tot = used.reduce((a, t) => a + t.maxMarks, 0);
  return `${used.map((t) => t.name).join(' + ')} (total ${tot})${tot === c.outOf ? '' : ` shown out of ${c.outOf}`}.`;
}

function SubjectsEditor({ s, upd, subjects, allTests }: { s: Structure; upd: (fn: (x: Structure) => void) => void; subjects: Ctx['subjects']; allTests: (Test & { term: string })[] }) {
  const [pick, setPick] = useState('');
  const [area, setArea] = useState('');
  const used = new Set(s.subjects.map((x) => x.subjectId).filter(Boolean));
  const free = subjects.filter((x) => !used.has(x.id));
  const rows = (kind: Subj['kind']) => s.subjects.map((x, i) => ({ x, i })).filter(({ x }) => x.kind === kind);
  const renderRows = (kind: Subj['kind']) => {
    const list = rows(kind);
    if (!list.length) return <p className="text-sm text-slate-500">None yet.</p>;
    return (
      <ul className="divide-y divide-slate-100 rounded-xl border border-[#F0F1FA]">
        {list.map(({ x, i }, n) => (
          <li key={x.key} className="px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="w-5 text-right text-xs text-slate-400">{n + 1}</span>
              <Input className="py-1" value={x.name} maxLength={80} onChange={(e) => upd((st) => { st.subjects[i].name = e.target.value; })} aria-label="Name on report card" />
              <Select className="w-40 py-1" value={x.kind} aria-label="Type" onChange={(e) => upd((st) => { st.subjects[i].kind = e.target.value as Subj['kind']; })}>
                <option value="SCHOLASTIC">Scholastic</option><option value="CO_SCHOLASTIC">Co-scholastic</option>
              </Select>
              <button type="button" aria-label="Up" disabled={n === 0} onClick={() => upd((st) => { const j = list[n - 1].i; [st.subjects[i], st.subjects[j]] = [st.subjects[j], st.subjects[i]]; })} className="p-1 text-slate-500 disabled:opacity-30"><ArrowUp size={13} /></button>
              <button type="button" aria-label="Down" disabled={n === list.length - 1} onClick={() => upd((st) => { const j = list[n + 1].i; [st.subjects[i], st.subjects[j]] = [st.subjects[j], st.subjects[i]]; })} className="p-1 text-slate-500 disabled:opacity-30"><ArrowDown size={13} /></button>
              <button type="button" aria-label={`Remove ${x.name}`} onClick={() => upd((st) => { st.subjects.splice(i, 1); })} className="p-1 text-slate-400 hover:text-red-600"><Trash2 size={13} /></button>
            </div>
            {kind === 'SCHOLASTIC' && allTests.length > 0 && (
              <div className="mt-1.5 ml-7 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-slate-500">Tests not taken in this subject:</span>
                {allTests.map((t) => {
                  const on = x.skipTests.includes(t.key);
                  return (
                    <label key={t.key} className={cx('flex items-center gap-1 rounded-full border px-2 py-0.5 cursor-pointer', on ? 'border-amber-400 bg-amber-50 text-amber-800' : 'border-slate-200 text-slate-600')}>
                      <input type="checkbox" checked={on} onChange={(e) => upd((st) => { const sb = st.subjects[i]; sb.skipTests = e.target.checked ? [...sb.skipTests, t.key] : sb.skipTests.filter((k) => k !== t.key); })} />
                      {t.name || 'Unnamed'}{allTests.filter((z) => z.name === t.name).length > 1 ? ` (${t.term})` : ''}
                    </label>
                  );
                })}
              </div>
            )}
          </li>
        ))}
      </ul>
    );
  };
  return (
    <Panel title="Subjects">
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <div className="mb-1 text-sm font-semibold text-slate-800">Scholastic <span className="font-normal text-slate-500">— marks, added to total and %</span></div>
          {renderRows('SCHOLASTIC')}
          <div className="mt-2 flex gap-2">
            <Select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Add a subject">
              <option value="">Add a subject from the Subject master…</option>
              {free.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.code})</option>)}
            </Select>
            <Btn size="sm" disabled={!pick} onClick={() => { const sb = subjects.find((x) => x.id === pick); if (sb) upd((st) => { st.subjects.push({ key: newKey('s'), subjectId: sb.id, name: sb.name, kind: 'SCHOLASTIC', skipTests: [] }); }); setPick(''); }}>Add</Btn>
          </div>
        </div>
        <div>
          <div className="mb-1 text-sm font-semibold text-slate-800">Co-scholastic <span className="font-normal text-slate-500">— grade only, not added to total</span></div>
          {renderRows('CO_SCHOLASTIC')}
          <div className="mt-2 flex gap-2">
            <Input value={area} maxLength={80} placeholder="e.g. Art Education" onChange={(e) => setArea(e.target.value)} />
            <Btn size="sm" disabled={!area.trim()} onClick={() => { upd((st) => { st.subjects.push({ key: newKey('s'), subjectId: null, name: area.trim(), kind: 'CO_SCHOLASTIC', skipTests: [] }); }); setArea(''); }}>Add</Btn>
          </div>
        </div>
      </div>
    </Panel>
  );
}

function ReportTypesEditor({ s, upd }: { s: Structure; upd: (fn: (x: Structure) => void) => void }) {
  return (
    <Panel title="Report cards and final result" actions={
      <Btn size="sm" onClick={() => upd((x) => { x.reportTypes.push({ key: newKey('r'), title: '', terms: x.terms.map((t) => t.key), showFinal: false }); })}><Plus size={13} className="inline -mt-0.5" aria-hidden="true" /> Report card</Btn>
    }>
      <div className="space-y-2">
        {s.reportTypes.map((r, i) => (
          <div key={r.key} className="flex flex-wrap items-end gap-3 rounded-xl border border-[#F0F1FA] p-2.5">
            <Field label="Report card heading" className="min-w-64 flex-1"><Input value={r.title} maxLength={80} placeholder="e.g. Annual Report" onChange={(e) => upd((x) => { x.reportTypes[i].title = e.target.value; })} /></Field>
            <div className="pb-2 text-sm">
              <div className="mb-1 text-xs font-semibold text-slate-600">Terms shown</div>
              <div className="flex flex-wrap gap-2">
                {s.terms.map((t) => (
                  <label key={t.key} className="flex items-center gap-1.5"><input type="checkbox" checked={r.terms.includes(t.key)}
                    onChange={(e) => upd((x) => { const rt = x.reportTypes[i]; rt.terms = e.target.checked ? x.terms.map((z) => z.key).filter((k) => k === t.key || rt.terms.includes(k)) : rt.terms.filter((k) => k !== t.key); })} />{t.name}</label>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-1.5 pb-2 text-sm"><input type="checkbox" checked={r.showFinal} onChange={(e) => upd((x) => { x.reportTypes[i].showFinal = e.target.checked; })} />Show final result</label>
            <button type="button" aria-label={`Remove ${r.title}`} onClick={() => upd((x) => { x.reportTypes.splice(i, 1); })} className="mb-2 p-1 text-slate-400 hover:text-red-600"><Trash2 size={14} /></button>
          </div>
        ))}
        {!s.reportTypes.length && <p className="text-sm text-slate-500">Add at least one report card, e.g. Mid Term Progress Report.</p>}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3 border-t border-[#F0F1FA] pt-4">
        <Field label="Final (annual) result from terms">
          <Select value={s.final.method} onChange={(e) => upd((x) => { x.final.method = e.target.value as Structure['final']['method']; })}>
            {(Object.keys(FINAL_LABEL) as (keyof typeof FINAL_LABEL)[]).map((m) => <option key={m} value={m}>{FINAL_LABEL[m]}</option>)}
          </Select>
        </Field>
        <Field label="Final column heading"><Input value={s.final.label} maxLength={40} onChange={(e) => upd((x) => { x.final.label = e.target.value; })} /></Field>
        {s.final.method === 'WEIGHTED' && (
          <p className="self-end pb-2 text-xs text-slate-500">Set each term&apos;s weight above. Now: {s.terms.map((t) => `${t.name} ${t.weight}%`).join(' + ')} = {s.terms.reduce((a, t) => a + (t.weight || 0), 0)}%</p>
        )}
      </div>
    </Panel>
  );
}

/** Scholastic table header of each report card, as it will print. */
function ReportPreview({ s }: { s: Structure }) {
  const scholastic = s.subjects.filter((x) => x.kind === 'SCHOLASTIC');
  return (
    <Panel title="Report card table preview">
      {!s.reportTypes.length ? <Empty>No report cards.</Empty> : s.reportTypes.map((r) => {
        const terms = s.terms.filter((t) => r.terms.includes(t.key));
        return (
          <div key={r.key} className="mb-5 last:mb-0">
            <div className="mb-1.5 text-sm font-semibold text-slate-800">{r.title || 'Untitled report card'}</div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  {terms.length > 1 && (
                    <tr>
                      <th className="border border-slate-300 bg-slate-50" />
                      {terms.map((t) => <th key={t.key} colSpan={t.columns.length + 2} className="border border-slate-300 bg-slate-50 px-2 py-1">{t.name}</th>)}
                      {r.showFinal && <th className="border border-slate-300 bg-slate-50" colSpan={2} />}
                    </tr>
                  )}
                  <tr>
                    <th className="border border-slate-300 bg-slate-100 px-2 py-1 text-left">Subjects</th>
                    {terms.map((t) => (
                      <React.Fragment key={t.key}>
                        {t.columns.map((c) => <th key={c.key} className="border border-slate-300 bg-slate-100 px-2 py-1">{c.label || '—'}<br />({c.outOf})</th>)}
                        <th className="border border-slate-300 bg-slate-100 px-2 py-1">Marks Obtained<br />({t.columns.reduce((a, c) => a + (c.outOf || 0), 0)})</th>
                        <th className="border border-slate-300 bg-slate-100 px-2 py-1">Grade</th>
                      </React.Fragment>
                    ))}
                    {r.showFinal && <><th className="border border-slate-300 bg-slate-100 px-2 py-1">{s.final.label || 'Overall'}</th><th className="border border-slate-300 bg-slate-100 px-2 py-1">Grade</th></>}
                  </tr>
                </thead>
                <tbody>
                  {(scholastic.length ? scholastic : [{ key: 'x', name: '(add subjects)', skipTests: [] as string[] }]).map((sb) => (
                    <tr key={sb.key}>
                      <td className="border border-slate-300 px-2 py-1 font-medium">{sb.name}</td>
                      {terms.map((t) => (
                        <React.Fragment key={t.key}>
                          {t.columns.map((c) => <td key={c.key} className={cx('border border-slate-300', c.tests.length > 0 && c.tests.every((k) => sb.skipTests.includes(k)) && 'bg-slate-100')} />)}
                          <td className="border border-slate-300" /><td className="border border-slate-300" />
                        </React.Fragment>
                      ))}
                      {r.showFinal && <><td className="border border-slate-300" /><td className="border border-slate-300" /></>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
      <p className="mt-2 text-xs text-slate-500">Grey cells are tests the subject does not take. Total and percentage use scholastic subjects only.</p>
    </Panel>
  );
}

// ===========================================================================
// Grading scales
// ===========================================================================
function ScalesTab({ ctx, reload }: { ctx: Ctx; reload: () => Promise<void> }) {
  const toast = useToast();
  const ask = useDialog();
  const [editing, setEditing] = useState<(Omit<Scale, 'id'> & { id: number | null }) | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      const body = { name: editing.name.trim(), kind: editing.kind, bands: editing.bands.map((b) => ({ grade: b.grade.trim(), description: b.description ?? '', ...(editing.kind === 'SCHOLASTIC' ? { min: b.min ?? null, max: b.max ?? null } : {}) })) };
      if (editing.id) await api('PUT', `/scales/${editing.id}`, body); else await api('POST', '/scales', body);
      toast('Grading scale saved'); setEditing(null); await reload();
    } catch (e: unknown) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const remove = async (s: Scale) => {
    if (!(await ask({ heading: `Delete ${s.name}?`, confirm: 'Delete', danger: true }))) return;
    try { await api('DELETE', `/scales/${s.id}`); toast('Deleted'); await reload(); } catch (e: unknown) { toast((e as Error).message, true); }
  };
  const setBand = (i: number, patch: Partial<Band>) => setEditing((e) => (e ? { ...e, bands: e.bands.map((b, j) => (j === i ? { ...b, ...patch } : b)) } : e));
  const num = (v: string) => (v === '' ? null : Number(v));

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start">
      <Panel title="Grading scales" bodyClass="p-0" actions={
        <div className="flex gap-2">
          <Btn size="sm" onClick={() => setEditing({ id: null, name: '', kind: 'SCHOLASTIC', bands: [{ grade: 'A', min: 0, max: 100 }] })}>New marks scale</Btn>
          <Btn size="sm" onClick={() => setEditing({ id: null, name: '', kind: 'CO_SCHOLASTIC', bands: [{ grade: 'A', description: '' }] })}>New grade scale</Btn>
        </div>
      }>
        <ul className="divide-y divide-slate-100">
          {ctx.scales.map((s) => (
            <li key={s.id} className="flex items-start justify-between gap-3 px-5 py-3">
              <div>
                <div className="font-medium text-slate-800">{s.name} <Tag tone={s.kind === 'SCHOLASTIC' ? 'info' : 'neutral'}>{s.kind === 'SCHOLASTIC' ? 'Marks' : 'Co-scholastic'}</Tag></div>
                <div className="mt-1 text-xs text-slate-500">
                  {s.bands.map((b) => (s.kind === 'SCHOLASTIC' ? `${b.grade} ${b.min}–${b.max}` : `${b.grade}${b.description ? ` ${b.description}` : ''}`)).join(' · ')}
                </div>
              </div>
              <div className="flex gap-1.5">
                <Btn size="sm" onClick={() => setEditing(clone(s))}>Edit</Btn>
                <Btn size="sm" kind="danger" onClick={() => remove(s)}>Delete</Btn>
              </div>
            </li>
          ))}
        </ul>
      </Panel>
      {editing && (
        <Panel title={editing.id ? `Edit ${editing.name}` : 'New grading scale'} actions={<Btn size="sm" onClick={() => setEditing(null)}>Close</Btn>}>
          <Field label="Scale name"><Input value={editing.name} maxLength={80} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
          <p className="mt-2 text-xs text-slate-500">{editing.kind === 'SCHOLASTIC' ? 'Grade by percentage of marks. Ranges must cover 0 to 100 without overlap; use decimals like 90.99 so 90.5 gets a grade.' : 'Grades given directly by the teacher (no marks).'}</p>
          <table className="mt-3 w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-500"><th className="font-medium pb-1">Grade</th>{editing.kind === 'SCHOLASTIC' && <><th className="font-medium pb-1">From %</th><th className="font-medium pb-1">To %</th></>}<th className="font-medium pb-1">Description</th><th /></tr></thead>
            <tbody>
              {editing.bands.map((b, i) => (
                <tr key={i}>
                  <td className="py-1 pr-2 w-20"><Input value={b.grade} maxLength={10} onChange={(e) => setBand(i, { grade: e.target.value })} /></td>
                  {editing.kind === 'SCHOLASTIC' && <>
                    <td className="py-1 pr-2 w-24"><Input type="number" step="0.01" min={0} max={100} value={b.min ?? ''} onChange={(e) => setBand(i, { min: num(e.target.value) })} /></td>
                    <td className="py-1 pr-2 w-24"><Input type="number" step="0.01" min={0} max={100} value={b.max ?? ''} onChange={(e) => setBand(i, { max: num(e.target.value) })} /></td>
                  </>}
                  <td className="py-1 pr-2"><Input value={b.description ?? ''} maxLength={80} onChange={(e) => setBand(i, { description: e.target.value })} /></td>
                  <td><button type="button" aria-label="Remove grade" onClick={() => setEditing({ ...editing, bands: editing.bands.filter((_, j) => j !== i) })} className="p-1 text-slate-400 hover:text-red-600"><Trash2 size={13} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 flex justify-between">
            <Btn size="sm" onClick={() => setEditing({ ...editing, bands: [...editing.bands, { grade: '', min: null, max: null, description: '' }] })}><Plus size={13} className="inline -mt-0.5" aria-hidden="true" /> Grade</Btn>
            <Btn kind="primary" onClick={save} disabled={busy || !editing.name.trim()}>{busy ? 'Saving…' : 'Save scale'}</Btn>
          </div>
        </Panel>
      )}
    </div>
  );
}

// ===========================================================================
// Signatures
// ===========================================================================
const ROLE_LABEL = { PRINCIPAL: 'Principal', COORDINATOR: 'Coordinator', CLASS_TEACHER: 'Class Teacher' } as const;

function SignatureImage({ assetId }: { assetId: number | null }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!assetId) return;
    let live = true; let url = '';
    fetch(`${API_BASE_URL}/documents/assets/${assetId}/file`, { headers: { Authorization: `Bearer ${token()}` } })
      .then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b && live) { url = URL.createObjectURL(b); setSrc(url); } }).catch(() => undefined);
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [assetId]);
  if (!assetId) return <span className="text-xs text-slate-400">No image (prints blank)</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="Signature" className="h-10 max-w-[140px] object-contain" /> : <span className="text-xs text-slate-400">Loading…</span>;
}

function SignaturesTab({ ctx, reload }: { ctx: Ctx; reload: () => Promise<void> }) {
  const toast = useToast();
  const ask = useDialog();
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<{ id: number | null; role: Sig['role']; name: string; assetId: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const mapOf = (classId: string, sectionId: string | null, role: SigMap['role']) => ctx.signatureMap.find((m) => m.class_id === classId && m.section_id === sectionId && m.role === role)?.signature_id ?? '';

  const upload = async (f: File | undefined) => {
    if (!f || !form) return;
    if (!['image/png', 'image/jpeg'].includes(f.type)) { toast('Use a PNG or JPG image', true); return; }
    const fd = new FormData(); fd.append('kind', 'SIGNATURE'); fd.append('file', f);
    try { const a = await docUpload<{ id: number }>('/assets', fd); setForm({ ...form, assetId: Number(a.id) }); toast('Image uploaded'); }
    catch (e: unknown) { toast((e as Error).message, true); } finally { if (fileRef.current) fileRef.current.value = ''; }
  };
  const save = async () => {
    if (!form) return;
    setBusy(true);
    try {
      if (form.id) await api('PUT', `/signatures/${form.id}`, { name: form.name.trim(), assetId: form.assetId });
      else await api('POST', '/signatures', { role: form.role, name: form.name.trim(), assetId: form.assetId });
      toast('Signature saved'); setForm(null); await reload();
    } catch (e: unknown) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const remove = async (s: Sig) => {
    if (!(await ask({ heading: `Delete ${s.name}?`, text: 'Classes using this signature will print a blank line.', confirm: 'Delete', danger: true }))) return;
    try { await api('DELETE', `/signatures/${s.id}`); toast('Deleted'); await reload(); } catch (e: unknown) { toast((e as Error).message, true); }
  };
  const setMap = async (role: SigMap['role'], classId: string, sectionId: string | null, v: string) => {
    try { await api('PUT', '/signature-map', { role, classId, sectionId, signatureId: v ? Number(v) : null }); await reload(); }
    catch (e: unknown) { toast((e as Error).message, true); }
  };
  const byRole = (r: Sig['role']) => ctx.signatures.filter((s) => s.role === r);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start">
        <Panel title="Signatures" bodyClass="p-0" actions={
          <div className="flex gap-2">
            {(['PRINCIPAL', 'COORDINATOR', 'CLASS_TEACHER'] as const).map((r) => (
              <Btn key={r} size="sm" disabled={r === 'PRINCIPAL' && byRole('PRINCIPAL').length > 0} onClick={() => setForm({ id: null, role: r, name: r === 'PRINCIPAL' ? 'Principal' : '', assetId: null })}>+ {ROLE_LABEL[r]}</Btn>
            ))}
          </div>
        }>
          {!ctx.signatures.length ? <Empty>No signatures yet. Without one, the report card prints a blank line for signing.</Empty> : (
            <ul className="divide-y divide-slate-100">
              {ctx.signatures.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  <div><div className="text-sm font-medium">{s.name}</div><div className="text-xs text-slate-500">{ROLE_LABEL[s.role]}</div></div>
                  <SignatureImage assetId={s.asset_id} />
                  <div className="flex gap-1.5">
                    <Btn size="sm" onClick={() => setForm({ id: s.id, role: s.role, name: s.name, assetId: s.asset_id })}>Edit</Btn>
                    <Btn size="sm" kind="danger" onClick={() => remove(s)}>Delete</Btn>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {form && (
          <Panel title={`${form.id ? 'Edit' : 'New'} ${ROLE_LABEL[form.role].toLowerCase()} signature`} actions={<Btn size="sm" onClick={() => setForm(null)}>Close</Btn>}>
            <Field label="Name" hint={form.role === 'CLASS_TEACHER' ? 'e.g. Mrs. Sharma' : form.role === 'COORDINATOR' ? 'e.g. Middle Wing Coordinator' : undefined}>
              <Input value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <div className="mt-3 flex items-center justify-between gap-3">
              <SignatureImage assetId={form.assetId} />
              <div className="flex gap-2">
                {form.assetId && <Btn size="sm" kind="danger" onClick={() => setForm({ ...form, assetId: null })}>Remove image</Btn>}
                <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
                <Btn size="sm" onClick={() => fileRef.current?.click()}><Upload size={13} className="inline -mt-0.5 mr-1" aria-hidden="true" />Upload image</Btn>
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-500">PNG with a transparent background prints best. Without an image the report card prints a blank line.</p>
            <div className="mt-4 flex justify-end"><Btn kind="primary" onClick={save} disabled={busy || !form.name.trim()}>{busy ? 'Saving…' : 'Save'}</Btn></div>
          </Panel>
        )}
      </div>

      <Panel title="Who signs each class" bodyClass="p-0">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-slate-500 border-b border-slate-200">
            <th className="px-5 py-2 font-medium">Class</th><th className="px-3 py-2 font-medium">Coordinator</th><th className="px-3 py-2 font-medium">Class teacher (by section)</th>
          </tr></thead>
          <tbody>
            {ctx.classes.map((c) => (
              <tr key={c.id} className="border-b border-slate-100 last:border-0 align-top">
                <td className="px-5 py-2 font-medium">{c.name}</td>
                <td className="px-3 py-1.5 w-64">
                  <Select className="py-1" value={mapOf(c.id, null, 'COORDINATOR')} onChange={(e) => setMap('COORDINATOR', c.id, null, e.target.value)}>
                    <option value="">Blank</option>
                    {byRole('COORDINATOR').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </Select>
                </td>
                <td className="px-3 py-1.5">
                  <div className="flex flex-wrap gap-2">
                    {c.sections.map((sec) => (
                      <label key={sec.id} className="flex items-center gap-1.5 text-xs">
                        <span className="font-semibold text-slate-600">{sec.name}</span>
                        <Select className="w-44 py-1" value={mapOf(c.id, sec.id, 'CLASS_TEACHER')} onChange={(e) => setMap('CLASS_TEACHER', c.id, sec.id, e.target.value)}>
                          <option value="">Blank</option>
                          {byRole('CLASS_TEACHER').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </Select>
                      </label>
                    ))}
                    {!c.sections.length && <span className="text-xs text-slate-400">No sections</span>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

// ===========================================================================
// Remarks bank
// ===========================================================================
function RemarksTab({ ctx, reload }: { ctx: Ctx; reload: () => Promise<void> }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [edit, setEdit] = useState<Record<number, string>>({});
  const act = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); toast(msg); await reload(); } catch (e: unknown) { toast((e as Error).message, true); } };
  return (
    <Panel title="Remarks bank" className="max-w-3xl">
      <p className="mb-3 text-sm text-slate-500">Ready remarks that class teachers can pick for the report card. They can still type their own.</p>
      <div className="flex gap-2">
        <Input value={text} maxLength={300} placeholder="e.g. Excellent performance. Keep it up." onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && text.trim().length >= 2) act(() => api('POST', '/remarks', { text: text.trim() }).then(() => setText('')), 'Remark added'); }} />
        <Btn kind="primary" disabled={text.trim().length < 2} onClick={() => act(() => api('POST', '/remarks', { text: text.trim() }).then(() => setText('')), 'Remark added')}>Add</Btn>
      </div>
      <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-[#F0F1FA]">
        {ctx.remarks.map((r) => (
          <li key={r.id} className="flex items-center gap-2 px-3 py-2">
            {edit[r.id] !== undefined ? (
              <>
                <Input value={edit[r.id]} maxLength={300} onChange={(e) => setEdit({ ...edit, [r.id]: e.target.value })} />
                <Btn size="sm" kind="primary" onClick={() => act(() => api('PUT', `/remarks/${r.id}`, { text: edit[r.id].trim() }).then(() => setEdit(({ [r.id]: _, ...rest }) => rest)), 'Remark saved')}>Save</Btn>
                <Btn size="sm" onClick={() => setEdit(({ [r.id]: _, ...rest }) => rest)}>Cancel</Btn>
              </>
            ) : (
              <>
                <span className="flex-1 text-sm">{r.text}</span>
                <Btn size="sm" onClick={() => setEdit({ ...edit, [r.id]: r.text })}>Edit</Btn>
                <Btn size="sm" kind="danger" onClick={() => act(() => api('DELETE', `/remarks/${r.id}`), 'Remark deleted')}>Delete</Btn>
              </>
            )}
          </li>
        ))}
        {!ctx.remarks.length && <li className="px-3 py-4 text-center text-sm text-slate-500">No remarks yet.</li>}
      </ul>
    </Panel>
  );
}
