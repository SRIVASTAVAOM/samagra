'use client';

/**
 * Academics → Exams → Marks Entry (admins and teachers).
 *
 *  Enter Marks  one test of a class-section: students x subjects grid, Save, Excel, lock (admin)
 *  Term Data    attendance (manual terms), co-scholastic grades and remarks (admin, class teacher)
 *  Status       how much is entered per class, section and test
 *  Change Log   who changed what and when
 *
 * Values: whole or .5 from 0 to the test's max marks, or AB for absent; blank = not entered.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, LockOpen, Save, Upload } from 'lucide-react';
import { API_BASE_URL, ApiError, clearSession } from '@/lib/api';
import {
  Btn, Empty, Field, Notice, PageHeader, Panel, Select, Tabs, Tag, cx, useDialog, useToast, ToastProvider, DialogProvider,
} from '@/components/fees/ui';

interface Test { key: string; name: string; maxMarks: number }
interface Term { key: string; name: string; attendance: 'AUTO' | 'MANUAL'; tests: Test[] }
interface SectionOpt { id: string; name: string; role: 'ADMIN' | 'CLASS_TEACHER' | 'SUBJECT_TEACHER' }
interface ClassOpt { id: string; name: string; groupId: number | null; configured: boolean; locked: string[]; sections: SectionOpt[]; terms: Term[] }
interface Context { sessions: { id: string; label: string; is_current: boolean }[]; sessionId: string | null; isAdmin: boolean; classes: ClassOpt[] }
interface Student { id: string; adm_no: string; roll_no: string | null; name: string }
interface Sheet {
  className: string; sectionName: string; term: { key: string; name: string }; test: Test;
  subjects: { key: string; name: string; editable: boolean }[]; students: Student[];
  marks: Record<string, Record<string, number | 'AB'>>; locked: { at: string; by: string } | null;
  status?: { code: string; message: string }[]; configured: boolean; canEdit: boolean; reason: string | null; canLock: boolean;
}
type Tab = 'marks' | 'term' | 'status' | 'log';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const dateTime = (v: string) => new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
}).format(new Date(v));

function token() { try { return localStorage.getItem('school_erp_token'); } catch { return null; } }

async function api<T = unknown>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const res = await fetch(`${API_BASE_URL}/marks${path}`, {
    method,
    headers: { ...(isForm ? {} : { 'Content-Type': 'application/json' }), Authorization: `Bearer ${token() ?? ''}` },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) { clearSession(); window.location.assign('/login'); }
    throw new ApiError(json.error || `Request failed (${res.status})`, res.status, json.details);
  }
  return (json.data !== undefined ? json.data : json) as T;
}

/** Same rule as the server: '' blank, AB, or 0..max in steps of .5. Returns an error text or null. */
function checkCell(raw: string, max: number): string | null {
  const s = raw.trim();
  if (s === '' || s.toUpperCase() === 'AB') return null;
  if (!/^\d+(\.\d+)?$/.test(s)) return 'Use a number, or AB for absent';
  const n = Number(s);
  if (n * 2 !== Math.trunc(n * 2)) return 'Whole or .5 only';
  if (n > max) return `More than the maximum ${max}`;
  return null;
}
const shown = (v: number | 'AB' | undefined) => (v === undefined ? '' : String(v));

export default function MarksEntryPage() {
  return (
    <ToastProvider>
      <DialogProvider>
        <MarksEntry />
      </DialogProvider>
    </ToastProvider>
  );
}

function MarksEntry() {
  const ask = useDialog();
  const [ctx, setCtx] = useState<Context | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState('');
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [tab, setTab] = useState<Tab>('marks');
  const dirtyRef = useRef(false);

  const loadCtx = useCallback((sid?: string, resetSelection = false) => api<Context>('GET', `/context${sid ? `?sessionId=${sid}` : ''}`).then((c) => {
    setCtx(c); setError(null);
    setSessionId(c.sessionId ?? '');
    const first = c.classes[0];
    setClassId((cur) => resetSelection ? first?.id ?? '' : (c.classes.some((x) => x.id === cur) ? cur : first?.id ?? ''));
    if (resetSelection) setSectionId('');
  }).catch((e: unknown) => {
    setError(e instanceof ApiError && e.statusCode === 404 ? 'Marks Entry is not available on the server yet. Deploy the latest backend, then reload this page.' : errText(e));
  }), []);
  useEffect(() => { loadCtx(); }, [loadCtx]);

  const cls = ctx?.classes.find((c) => c.id === classId);
  const sec = cls?.sections.find((s) => s.id === sectionId) ?? null;
  // Section follows the class
  const effectiveSection = sec ? sec.id : cls?.sections[0]?.id ?? '';

  // Leaving with unsaved marks
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (dirtyRef.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, []);
  const guard = async (fn: () => void) => {
    if (dirtyRef.current) {
      const ok = await ask({ heading: 'Unsaved marks', text: 'You have marks that are not saved. Leave them?', confirm: 'Leave without saving', danger: true });
      if (!ok) return;
      dirtyRef.current = false;
    }
    fn();
  };

  if (error) return (<><PageHeader title="Marks Entry" /><Notice kind="error">{error}</Notice></>);
  if (!ctx) return (<><PageHeader title="Marks Entry" /><Empty>Loading…</Empty></>);

  return (
    <>
      <PageHeader title="Marks Entry" sub="Enter marks test-wise for a class and section. Use AB for absent. Marks can be whole or .5, up to the test's maximum." />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Session">
          <Select value={sessionId} onChange={(e) => { const v = e.target.value; guard(() => { setSessionId(v); setClassId(''); setSectionId(''); void loadCtx(v, true); }); }}>
            {ctx.sessions.map((s) => <option key={s.id} value={s.id}>{s.label}{s.is_current ? ' (current)' : ''}</option>)}
          </Select>
        </Field>
        <Field label="Class">
          <Select value={classId} onChange={(e) => { const v = e.target.value; guard(() => { setClassId(v); setSectionId(''); }); }} disabled={!ctx.classes.length}>
            {!ctx.classes.length && <option value="">No class</option>}
            {ctx.classes.map((c) => <option key={c.id} value={c.id}>{c.name}{c.configured ? '' : ' (No Exam Setup)'}</option>)}
          </Select>
        </Field>
        <Field label="Section">
          <Select value={effectiveSection} onChange={(e) => { const v = e.target.value; guard(() => setSectionId(v)); }} disabled={!cls}>
            {cls?.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
        {cls && (
          <span className="pb-2 text-xs text-slate-500">
            {cls.sections.find((s) => s.id === effectiveSection)?.role === 'CLASS_TEACHER' ? 'You are the class teacher'
              : cls.sections.find((s) => s.id === effectiveSection)?.role === 'SUBJECT_TEACHER' ? 'You are a subject teacher (your subjects only)' : ''}
          </span>
        )}
      </div>

      {!ctx.classes.length ? (
        <Notice kind="info">
          {ctx.isAdmin
            ? 'No class has an Exam Setup in this session yet. Add classes to a class group in Academics → Exam Setup first.'
            : 'You have no class or section allocation in this session. Ask the admin to check Teacher Allocations.'}
        </Notice>
      ) : (
        <>
          {cls && !cls.configured && (
            <div className="mb-4">
              <Notice kind="info">No Exam Setup is configured for {cls.name} in this session. Add this class to a class group in Academics → Exam Setup before entering marks or term data.</Notice>
            </div>
          )}
          <Tabs<Tab> value={tab} onChange={(t) => guard(() => setTab(t))} items={[['marks', 'Enter Marks'], ['term', 'Term Data'], ['status', 'Status'], ['log', 'Change Log']]} />
          <div className="mt-4">
            {tab === 'marks' && cls?.configured && effectiveSection && (
              <MarksTab key={`${sessionId}|${cls.id}|${effectiveSection}`} sessionId={sessionId} cls={cls} sectionId={effectiveSection}
                setDirty={(d) => { dirtyRef.current = d; }} guard={guard} onLockChange={() => loadCtx(sessionId)} />
            )}
            {tab === 'term' && cls?.configured && effectiveSection && (
              <TermTab key={`${sessionId}|${cls.id}|${effectiveSection}`} sessionId={sessionId} cls={cls} sectionId={effectiveSection} setDirty={(d) => { dirtyRef.current = d; }} guard={guard} />
            )}
            {tab === 'marks' && cls && !cls.configured && <Notice kind="info">Marks cannot be entered until {cls.name} has an Exam Setup in this session.</Notice>}
            {tab === 'term' && cls && !cls.configured && <Notice kind="info">Term data is unavailable until {cls.name} has an Exam Setup in this session.</Notice>}
            {tab === 'status' && (
              <StatusTab sessionId={sessionId} onOpen={(c, s) => { setClassId(c); setSectionId(s); setTab('marks'); }} />
            )}
            {tab === 'log' && cls && <LogTab key={`${sessionId}|${cls.id}`} sessionId={sessionId} classId={cls.id} className={cls.name} />}
          </div>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
function MarksTab({ sessionId, cls, sectionId, setDirty, guard, onLockChange }: {
  sessionId: string; cls: ClassOpt; sectionId: string; setDirty: (d: boolean) => void; guard: (fn: () => void) => Promise<void>; onLockChange: () => void;
}) {
  const toast = useToast();
  const ask = useDialog();
  const tests = cls.terms.flatMap((t) => t.tests.map((x) => ({ ...x, termName: t.name })));
  const [testKey, setTestKey] = useState(tests[0]?.key ?? '');
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({}); // "studentId|subjectKey" -> text
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLTableElement>(null);

  const q = `sessionId=${sessionId}&classId=${cls.id}&sectionId=${sectionId}&testKey=${testKey}`;
  const apply = useCallback((p: Promise<Sheet>) => p.then((s) => { setSheet(s); setEdits({}); setErr(null); }).catch((e: unknown) => { setSheet(null); setErr(errText(e)); }), []);
  useEffect(() => { if (testKey) apply(api<Sheet>('GET', `/sheet?${q}`)); }, [apply, q, testKey]);
  const reload = () => apply(api<Sheet>('GET', `/sheet?${q}`));

  const original = (sid: string, sk: string) => shown(sheet?.marks[sid]?.[sk]);
  const value = (sid: string, sk: string) => edits[`${sid}|${sk}`] ?? original(sid, sk);
  const changed = useMemo(() => Object.entries(edits).filter(([k, v]) => {
    const [sid, sk] = k.split('|');
    return v.trim().toUpperCase() !== original(sid, sk).toUpperCase();
  }), [edits, sheet]); // eslint-disable-line react-hooks/exhaustive-deps
  const invalid = sheet ? changed.filter(([, v]) => checkCell(v, sheet.test.maxMarks)).length : 0;
  useEffect(() => { setDirty(changed.length > 0); }, [changed.length, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);

  const locked = !!sheet?.locked;
  const save = async () => {
    if (!sheet || !changed.length || invalid) return;
    setBusy(true);
    try {
      const entries = changed.map(([k, v]) => {
        const [studentId, subjectKey] = k.split('|');
        const t = v.trim();
        return { studentId, subjectKey, value: t === '' ? null : t.toUpperCase() === 'AB' ? 'AB' : t };
      });
      const r = await api<{ changed: number }>('PUT', '/sheet', { sessionId, classId: cls.id, sectionId, testKey, entries });
      toast(`${r.changed} mark${r.changed === 1 ? '' : 's'} saved`);
      setDirty(false);
      await reload();
    } catch (e) { toast(errText(e), true); } finally { setBusy(false); }
  };

  const toggleLock = async () => {
    if (!sheet) return;
    const lock = !sheet.locked;
    const ok = await ask({
      heading: lock ? `Lock ${sheet.test.name} for ${cls.name}` : `Unlock ${sheet.test.name} for ${cls.name}`,
      text: lock ? 'Nobody (teachers or admin) can change these marks in any section of this class until you unlock.' : 'Teachers can change these marks again.',
      confirm: lock ? 'Lock' : 'Unlock', danger: lock,
    });
    if (!ok) return;
    setBusy(true);
    try { await api('POST', '/lock', { sessionId, classId: cls.id, testKey, locked: lock }); toast(lock ? 'Locked' : 'Unlocked'); onLockChange(); await reload(); }
    catch (e) { toast(errText(e), true); } finally { setBusy(false); }
  };

  const download = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/marks/excel?${q}`, { headers: { Authorization: `Bearer ${token() ?? ''}` } });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Download failed');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = `Marks ${cls.name} ${sheet?.sectionName ?? ''} ${sheet?.test.name ?? ''}.xlsx`.replace(/[^A-Za-z0-9 ._-]/g, ''); a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) { toast(errText(e), true); }
  };
  const uploadFile = async (f: File) => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('sessionId', sessionId); fd.append('classId', cls.id); fd.append('sectionId', sectionId); fd.append('testKey', testKey);
      fd.append('file', f);
      const r = await api<{ changed: number; rows: number }>('POST', '/excel', fd);
      toast(`Excel imported: ${r.changed} mark${r.changed === 1 ? '' : 's'} changed`);
      await reload();
    } catch (e) {
      await ask({ heading: 'Excel not imported', text: <span className="whitespace-pre-wrap">{errText(e)}</span>, confirm: 'OK', cancel: null });
    } finally { setBusy(false); }
  };

  // Enter / arrows move between cells of the grid
  const move = (e: React.KeyboardEvent<HTMLInputElement>, r: number, c: number) => {
    const d = e.key === 'Enter' || e.key === 'ArrowDown' ? [1, 0] : e.key === 'ArrowUp' ? [-1, 0] : null;
    if (!d) return;
    e.preventDefault();
    const next = grid.current?.querySelector<HTMLInputElement>(`input[data-r="${r + d[0]}"][data-c="${c + d[1]}"]`);
    next?.focus(); next?.select();
  };

  if (!tests.length) return <Notice kind="info">No tests in the Exam Setup of {cls.name} yet.</Notice>;

  const editableCount = sheet?.subjects.filter((s) => s.editable).length ?? 0;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="Test">
          <Select value={testKey} onChange={(e) => { const v = e.target.value; guard(() => setTestKey(v)); }}>
            {cls.terms.map((t) => (
              <optgroup key={t.key} label={t.name}>
                {t.tests.map((x) => <option key={x.key} value={x.key}>{x.name} (max {x.maxMarks}){cls.locked.includes(x.key) ? ' · locked' : ''}</option>)}
              </optgroup>
            ))}
          </Select>
        </Field>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {sheet?.canLock && (
            <Btn onClick={toggleLock} disabled={busy || changed.length > 0} title={changed.length ? 'Save or discard changes first' : undefined}>
              {locked ? <><LockOpen size={15} className="mr-1 inline" />Unlock</> : <><Lock size={15} className="mr-1 inline" />Lock</>}
            </Btn>
          )}
          <Btn onClick={download} disabled={busy || !sheet || !editableCount}><Download size={15} className="mr-1 inline" />Excel</Btn>
          <Btn onClick={() => fileRef.current?.click()} disabled={busy || !sheet || locked || !editableCount}><Upload size={15} className="mr-1 inline" />Upload Excel</Btn>
          <input ref={fileRef} type="file" accept=".xlsx" className="hidden" aria-label="Marks Excel file"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) guard(() => { void uploadFile(f); }); }} />
          <Btn kind="primary" onClick={save} disabled={busy || locked || !sheet?.canEdit || !changed.length || invalid > 0}>
            <Save size={15} className="mr-1 inline" />{busy ? 'Saving…' : `Save${changed.length ? ` (${changed.length})` : ''}`}
          </Btn>
        </div>
      </div>

      {err && <Notice kind="error">{err}</Notice>}
      {locked && sheet?.locked && (
        <div className="mb-3"><Notice kind="warn">{sheet.test.name} is locked for {cls.name} by {sheet.locked.by} on {dateTime(sheet.locked.at)}. Marks cannot be changed until the admin unlocks it.</Notice></div>
      )}
      {!locked && sheet?.status?.filter((item) => item.code !== 'LOCKED').map((item) => (
        <div className="mb-3" key={item.code}><Notice kind="warn">{item.message}</Notice></div>
      ))}
      {invalid > 0 && <div className="mb-3"><Notice kind="error">{invalid} cell{invalid === 1 ? '' : 's'} marked red {invalid === 1 ? 'is' : 'are'} not valid. Fix {invalid === 1 ? 'it' : 'them'} to save.</Notice></div>}

      {sheet && (
        <Panel title={`${sheet.className} ${sheet.sectionName} · ${sheet.term.name} · ${sheet.test.name} (max ${sheet.test.maxMarks})`} bodyClass="p-0">
          {!sheet.students.length ? <Empty>No active students are enrolled in this class-section for the selected session.</Empty> : !sheet.subjects.length ? <Empty>No subject to enter in this test.</Empty> : (
            <div className="max-h-[65vh] overflow-auto">
              <table ref={grid} className="w-full border-collapse text-sm">
                <thead className="sticky top-0 z-10 bg-white">
                  <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                    <th className="px-3 py-2 font-medium w-14">Roll</th>
                    <th className="px-3 py-2 font-medium w-28">Adm No</th>
                    <th className="px-3 py-2 font-medium min-w-48">Student</th>
                    {sheet.subjects.map((s) => (
                      <th key={s.key} className="px-2 py-2 font-medium text-center min-w-24">
                        {s.name}<div className="text-[10px] font-normal text-slate-400">max {sheet.test.maxMarks}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sheet.students.map((st, r) => (
                    <tr key={st.id} className="border-b border-slate-100 last:border-0 hover:bg-[#FAFBFF]">
                      <td className="px-3 py-1.5 tabular-nums text-slate-500">{st.roll_no ?? ''}</td>
                      <td className="px-3 py-1.5 font-mono text-xs text-slate-500">{st.adm_no}</td>
                      <td className="px-3 py-1.5 font-medium">{st.name}</td>
                      {sheet.subjects.map((s, c) => {
                        const k = `${st.id}|${s.key}`;
                        const v = value(st.id, s.key);
                        const bad = checkCell(v, sheet.test.maxMarks);
                        const isChanged = edits[k] !== undefined && v.trim().toUpperCase() !== original(st.id, s.key).toUpperCase();
                        return (
                          <td key={s.key} className="px-2 py-1 text-center">
                            <input
                              data-r={r} data-c={c}
                              aria-label={`${st.name} ${s.name}`}
                              value={v}
                              disabled={locked || !sheet.canEdit || !s.editable}
                              title={bad ?? (s.editable ? sheet.reason ?? undefined : 'You cannot enter this subject')}
                              inputMode="decimal"
                              onChange={(e) => setEdits((x) => ({ ...x, [k]: e.target.value.slice(0, 6) }))}
                              onKeyDown={(e) => move(e, r, c)}
                              onFocus={(e) => e.currentTarget.select()}
                              className={cx('w-16 rounded-md border px-1.5 py-1 text-center tabular-nums focus:outline-none focus:ring-2 disabled:bg-slate-50 disabled:text-slate-500',
                                bad ? 'border-rose-400 bg-rose-50 text-rose-700 focus:ring-rose-200'
                                  : isChanged ? 'border-amber-400 bg-amber-50 focus:ring-amber-200'
                                    : v.toUpperCase() === 'AB' ? 'border-slate-200 text-rose-600 font-semibold focus:ring-[#7978E9]/20'
                                      : 'border-slate-200 focus:ring-[#7978E9]/20')}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 text-xs text-slate-500">
                    <td colSpan={3} className="px-3 py-2">Entered</td>
                    {sheet.subjects.map((s) => (
                      <td key={s.key} className="px-2 py-2 text-center tabular-nums">
                        {sheet.students.filter((st) => value(st.id, s.key).trim() !== '').length}/{sheet.students.length}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </Panel>
      )}
      <p className="mt-2 text-xs text-slate-500">Enter or ↓ goes to the next student, ↑ to the previous one. Yellow = changed, not saved yet. Red = not valid.</p>
    </>
  );
}

// ---------------------------------------------------------------------------
interface TermSheet {
  className: string; sectionName: string; term: { key: string; name: string; attendance: { mode: 'AUTO' | 'MANUAL'; from?: string | null; to?: string | null } };
  canEdit: boolean; students: Student[]; coSubjects: { key: string; name: string }[]; grades: { grade: string; description: string }[];
  remarks: string[]; auto: Record<string, { present: number; total: number }>;
  data: Record<string, { daysPresent: number | null; workingDays: number | null; remark: string; grades: Record<string, string> }>;
}
interface Row { daysPresent: string; workingDays: string; remark: string; grades: Record<string, string> }

function TermTab({ sessionId, cls, sectionId, setDirty, guard }: { sessionId: string; cls: ClassOpt; sectionId: string; setDirty: (d: boolean) => void; guard: (fn: () => void) => Promise<void> }) {
  const toast = useToast();
  const [termKey, setTermKey] = useState(cls.terms[0]?.key ?? '');
  const [t, setT] = useState<TermSheet | null>(null);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [saved, setSaved] = useState<Record<string, Row>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [allDays, setAllDays] = useState('');

  const q = `sessionId=${sessionId}&classId=${cls.id}&sectionId=${sectionId}&termKey=${termKey}`;
  const apply = useCallback((p: Promise<TermSheet>) => p.then((s) => {
    const r: Record<string, Row> = {};
    for (const st of s.students) {
      const d = s.data[st.id];
      r[st.id] = { daysPresent: d?.daysPresent == null ? '' : String(d.daysPresent), workingDays: d?.workingDays == null ? '' : String(d.workingDays), remark: d?.remark ?? '', grades: { ...(d?.grades ?? {}) } };
    }
    setT(s); setRows(r); setSaved(JSON.parse(JSON.stringify(r))); setErr(null);
  }).catch((e: unknown) => { setT(null); setErr(errText(e)); }), []);
  useEffect(() => { if (termKey) apply(api<TermSheet>('GET', `/term?${q}`)); }, [apply, q, termKey]);

  const changedIds = useMemo(() => Object.keys(rows).filter((id) => JSON.stringify(rows[id]) !== JSON.stringify(saved[id])), [rows, saved]);
  useEffect(() => { setDirty(changedIds.length > 0); }, [changedIds.length, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);
  const manual = t?.term.attendance.mode === 'MANUAL';
  const set = (id: string, patch: Partial<Row>) => setRows((x) => ({ ...x, [id]: { ...x[id], ...patch } }));

  const save = async () => {
    if (!t || !changedIds.length) return;
    const num = (v: string) => (v.trim() === '' ? null : Number(v));
    const bad = changedIds.find((id) => manual && [rows[id].daysPresent, rows[id].workingDays].some((v) => v.trim() !== '' && (Number.isNaN(Number(v)) || Number(v) < 0)));
    if (bad) { toast('Days must be numbers', true); return; }
    setBusy(true);
    try {
      const entries = changedIds.map((id) => ({
        studentId: id, daysPresent: manual ? num(rows[id].daysPresent) : null, workingDays: manual ? num(rows[id].workingDays) : null,
        remark: rows[id].remark, grades: Object.fromEntries(t.coSubjects.map((s) => [s.key, rows[id].grades[s.key] || null])),
      }));
      const r = await api<{ changed: number }>('PUT', '/term', { sessionId, classId: cls.id, sectionId, termKey, entries });
      toast(`Saved for ${r.changed} student${r.changed === 1 ? '' : 's'}`);
      setDirty(false);
      await apply(api<TermSheet>('GET', `/term?${q}`));
    } catch (e) { toast(errText(e), true); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="Term">
          <Select value={termKey} onChange={(e) => { const v = e.target.value; guard(() => setTermKey(v)); }}>
            {cls.terms.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
          </Select>
        </Field>
        {manual && t?.canEdit && (
          <div className="flex items-end gap-2">
            <Field label="Working days for all">
              <input value={allDays} onChange={(e) => setAllDays(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} className="w-24 rounded-lg border border-[#E4E6F2] px-3 py-2 text-sm" placeholder="e.g. 110" />
            </Field>
            <Btn onClick={() => { if (allDays) setRows((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, { ...v, workingDays: allDays }]))); }} disabled={!allDays}>Fill</Btn>
          </div>
        )}
        <div className="ml-auto">
          {t?.canEdit && <Btn kind="primary" onClick={save} disabled={busy || !changedIds.length}><Save size={15} className="mr-1 inline" />{busy ? 'Saving…' : `Save${changedIds.length ? ` (${changedIds.length})` : ''}`}</Btn>}
        </div>
      </div>
      {err && <Notice kind="error">{err}</Notice>}
      {t && !t.canEdit && <div className="mb-3"><Notice kind="info">Only the class teacher or the admin can enter attendance, grades and remarks. You can view them here.</Notice></div>}
      {t && t.term.attendance.mode === 'AUTO' && <div className="mb-3"><Notice kind="info">Attendance of {t.term.name} is taken from the attendance register ({t.term.attendance.from} to {t.term.attendance.to}).</Notice></div>}
      {t && (
        <Panel title={`${t.className} ${t.sectionName} · ${t.term.name}`} bodyClass="p-0">
          {!t.students.length ? <Empty>No students in this class-section.</Empty> : (
            <div className="max-h-[65vh] overflow-auto">
              <datalist id="remark-bank">{t.remarks.map((r) => <option key={r} value={r} />)}</datalist>
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-white">
                  <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                    <th className="px-3 py-2 font-medium w-14">Roll</th>
                    <th className="px-3 py-2 font-medium min-w-44">Student</th>
                    <th className="px-2 py-2 font-medium text-center">Attendance</th>
                    {t.coSubjects.map((s) => <th key={s.key} className="px-2 py-2 font-medium text-center">{s.name}</th>)}
                    <th className="px-3 py-2 font-medium min-w-64">Remark</th>
                  </tr>
                </thead>
                <tbody>
                  {t.students.map((st) => {
                    const r = rows[st.id];
                    if (!r) return null;
                    const changed = changedIds.includes(st.id);
                    const auto = t.auto[st.id];
                    const overDays = manual && r.daysPresent !== '' && r.workingDays !== '' && Number(r.daysPresent) > Number(r.workingDays);
                    return (
                      <tr key={st.id} className={cx('border-b border-slate-100 last:border-0', changed && 'bg-amber-50/50')}>
                        <td className="px-3 py-1.5 tabular-nums text-slate-500">{st.roll_no ?? ''}</td>
                        <td className="px-3 py-1.5 font-medium">{st.name}<div className="font-mono text-[10px] text-slate-400">{st.adm_no}</div></td>
                        <td className="px-2 py-1.5 text-center whitespace-nowrap">
                          {manual ? (
                            <span className={cx('inline-flex items-center gap-1', overDays && 'text-rose-600')} title={overDays ? 'Days present is more than working days' : undefined}>
                              <input aria-label={`${st.name} days present`} value={r.daysPresent} disabled={!t.canEdit} onChange={(e) => set(st.id, { daysPresent: e.target.value.replace(/[^\d.]/g, '').slice(0, 5) })}
                                className={cx('w-14 rounded-md border px-1.5 py-1 text-center tabular-nums', overDays ? 'border-rose-400 bg-rose-50' : 'border-slate-200')} />
                              /
                              <input aria-label={`${st.name} working days`} value={r.workingDays} disabled={!t.canEdit} onChange={(e) => set(st.id, { workingDays: e.target.value.replace(/[^\d.]/g, '').slice(0, 5) })}
                                className="w-14 rounded-md border border-slate-200 px-1.5 py-1 text-center tabular-nums" />
                            </span>
                          ) : <span className="tabular-nums text-slate-600">{auto ? `${auto.present}/${auto.total}` : '—'}</span>}
                        </td>
                        {t.coSubjects.map((s) => (
                          <td key={s.key} className="px-2 py-1.5 text-center">
                            <select aria-label={`${st.name} ${s.name}`} value={r.grades[s.key] ?? ''} disabled={!t.canEdit}
                              onChange={(e) => set(st.id, { grades: { ...r.grades, [s.key]: e.target.value } })}
                              className="rounded-md border border-slate-200 bg-white px-1.5 py-1 text-sm">
                              <option value="">—</option>
                              {t.grades.map((g) => <option key={g.grade} value={g.grade} title={g.description}>{g.grade}</option>)}
                            </select>
                          </td>
                        ))}
                        <td className="px-3 py-1.5">
                          <input aria-label={`${st.name} remark`} list="remark-bank" value={r.remark} maxLength={500} disabled={!t.canEdit}
                            onChange={(e) => set(st.id, { remark: e.target.value })} placeholder={t.canEdit ? 'Type or pick a remark' : ''}
                            className="w-full rounded-md border border-slate-200 px-2 py-1" />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
interface StatusRow { classId: string; className: string; sectionId: string; sectionName: string; students: number; tests: { termName: string; key: string; name: string; expected: number; filled: number; locked: boolean }[] }

function StatusTab({ sessionId, onOpen }: { sessionId: string; onOpen: (classId: string, sectionId: string) => void }) {
  const [rows, setRows] = useState<StatusRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<StatusRow[]>('GET', `/status?sessionId=${sessionId}`).then((r) => { if (live) setRows(r); }).catch((e: unknown) => { if (live) setErr(errText(e)); });
    return () => { live = false; };
  }, [sessionId]);
  if (err) return <Notice kind="error">{err}</Notice>;
  if (!rows) return <Empty>Loading…</Empty>;
  if (!rows.length) return <Empty>Nothing to show.</Empty>;
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <Panel key={`${r.classId}|${r.sectionId}`} title={`${r.className} ${r.sectionName} · ${r.students} student${r.students === 1 ? '' : 's'}`}
          actions={<Btn size="sm" onClick={() => onOpen(r.classId, r.sectionId)}>Open</Btn>}>
          <div className="flex flex-wrap gap-2">
            {r.tests.map((t) => {
              const pct = t.expected ? Math.round((t.filled / t.expected) * 100) : 0;
              return (
                <div key={t.key} className="min-w-40 rounded-lg border border-[#F0F1FA] px-3 py-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">{t.name}{t.locked && <Lock size={12} className="text-amber-600" aria-label="Locked" />}</div>
                  <div className="text-[10px] text-slate-400">{t.termName}</div>
                  <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className={cx('h-1.5 rounded-full', pct >= 100 ? 'bg-emerald-500' : pct > 0 ? 'bg-amber-400' : 'bg-slate-200')} style={{ width: `${Math.min(pct, 100)}%` }} /></div>
                  <div className="mt-1 text-xs tabular-nums text-slate-600">{t.filled}/{t.expected} {pct >= 100 ? <Tag tone="ok">Done</Tag> : null}</div>
                </div>
              );
            })}
          </div>
        </Panel>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
const LOG_LABEL: Record<string, [string, 'ok' | 'bad' | 'info' | 'neutral' | 'hold']> = {
  MARKS: ['Marks', 'info'], IMPORT: ['Excel', 'info'], TERM: ['Term data', 'neutral'], LOCK: ['Locked', 'bad'], UNLOCK: ['Unlocked', 'ok'],
};

function LogTab({ sessionId, classId, className }: { sessionId: string; classId: string; className: string }) {
  const [logs, setLogs] = useState<{ id: number; action: string; message: string; changed_at: string; changed_by_name: string }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<typeof logs>('GET', `/logs?sessionId=${sessionId}&classId=${classId}`).then((r) => { if (live) setLogs(r); }).catch((e: unknown) => { if (live) setErr(errText(e)); });
    return () => { live = false; };
  }, [sessionId, classId]);
  if (err) return <Notice kind="error">{err}</Notice>;
  return (
    <Panel title={`Change log · ${className}`} bodyClass="p-0">
      {!logs ? <Empty>Loading…</Empty> : !logs.length ? <Empty>No changes yet.</Empty> : (
        <div className="max-h-[65vh] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white">
              <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                <th className="px-4 py-2 font-medium">Date &amp; time</th>
                <th className="px-3 py-2 font-medium">Changed by</th>
                <th className="px-3 py-2 font-medium">Action</th>
                <th className="px-4 py-2 font-medium">Change</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => {
                const [label, tone] = LOG_LABEL[l.action] ?? [l.action, 'neutral'];
                return (
                  <tr key={l.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-2 whitespace-nowrap tabular-nums text-slate-600">{dateTime(l.changed_at)}</td>
                    <td className="px-3 py-2">{l.changed_by_name}</td>
                    <td className="px-3 py-2"><Tag tone={tone}>{label}</Tag></td>
                    <td className="px-4 py-2">{l.message}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
