'use client';

/**
 * Students → Generate Transfer Certificate
 *   Generate: pick a student, check the data filled from the ERP, correct or
 *   complete it, choose the TC month and number, preview, issue, print.
 *   Issued TCs: session-wise list; print, download, duplicate copy, cancel.
 *   Number settings: prefix and format of the TC number series.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, Printer, Search } from 'lucide-react';
import { docApi, docBlob, type Layout } from '@/lib/docApi';
import { feeApi, inr, todayISO, fmtDate } from '@/lib/feeApi';
import {
  Btn, Empty, Field, Input, Notice, PageHeader, Panel, Select, Tabs, Tag, cx, useDialog, useToast, ToastProvider, DialogProvider,
} from '@/components/fees/ui';

type Tab = 'generate' | 'issued' | 'numbering';
interface Found { id: string; admission_number: string; name: string; father_name: string | null; class_name: string | null; section: string | null; tc_no: string | null }
interface FieldDef { key: string; label: string; group: string; source: 'auto' | 'manual' }
interface Prefill {
  values: Record<string, string>;
  student: { id: string; name: string; admission_number: string; is_active: boolean };
  enrollment: { id: number; session_name: string; class_name: string; section: string | null; exit_status: string | null } | null;
  periods: { id: number; code: string; name: string }[];
  balances: { session_name: string; balance: number }[];
  templateSaved: boolean; layout: Layout | null; issued: { id: number; doc_no: string } | null; suggestedNo: string;
}

async function openPdf(path: string, download?: string) {
  const blob = await docBlob('GET', path);
  const url = URL.createObjectURL(blob);
  if (download) {
    const a = document.createElement('a');
    a.href = url; a.download = `${download.replace(/[^A-Za-z0-9 _-]/g, '-')}.pdf`;
    document.body.appendChild(a); a.click(); a.remove();
  } else {
    window.open(url, '_blank', 'noopener');
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function TransferCertificatePage() {
  return (
    <ToastProvider>
      <DialogProvider>
        <TcScreen />
      </DialogProvider>
    </ToastProvider>
  );
}

function TcScreen() {
  const [tab, setTab] = useState<Tab>('generate');
  const [refresh, setRefresh] = useState(0);
  return (
    <>
      <PageHeader title="Generate Transfer Certificate" sub="Issue TCs from the school's saved template. Issued TCs never change, even if the template is edited later." />
      <Tabs<Tab> value={tab} onChange={setTab} items={[['generate', 'Generate TC'], ['issued', 'Issued TCs'], ['numbering', 'TC number settings']]} />
      {tab === 'generate' && <GenerateTab onIssued={() => { setRefresh((n) => n + 1); setTab('issued'); }} />}
      {tab === 'issued' && <IssuedTab key={refresh} />}
      {tab === 'numbering' && <NumberingTab />}
    </>
  );
}

// ---------------------------------------------------------------------------
function GenerateTab({ onIssued }: { onIssued: () => void }) {
  const toast = useToast();
  const ask = useDialog();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [p, setP] = useState<Prefill | null>(null);
  const [catalog, setCatalog] = useState<FieldDef[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [month, setMonth] = useState('');
  const [docNo, setDocNo] = useState('');
  const [issueDate, setIssueDate] = useState(todayISO());
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    docApi<{ type: string; fields: FieldDef[] }[]>('GET', '/types').then((t) => setCatalog(t.find((x) => x.type === 'TC')?.fields ?? [])).catch(() => setCatalog([]));
  }, []);

  useEffect(() => {
    if (q.trim().length < 2) return;
    let live = true;
    const t = setTimeout(() => {
      docApi<Found[]>('GET', `/tc/students?q=${encodeURIComponent(q.trim())}`).then((r) => { if (live) setFound(r); }).catch((e) => { if (live) toast(e.message, true); });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, toast]);

  const pick = async (s: Found) => {
    setQ(''); setFound(null); setPreview(null);
    try {
      const r = await docApi<Prefill>('GET', `/tc/prefill/${s.id}`);
      setP(r); setValues(r.values); setMonth(''); setDocNo(r.suggestedNo); setIssueDate(todayISO());
    } catch (e: unknown) { toast((e as Error).message, true); }
  };

  // Fields this template prints (flow rows + {{placeholders}}), except the system ones
  const rows = useMemo(() => {
    if (!p?.layout) return [] as { key: string; label: string; source: 'auto' | 'manual' }[];
    const L = p.layout;
    const keys: { key: string; label: string }[] = L.flow.fields.filter((f) => f.visible).map((f) => ({ key: f.key, label: f.label }));
    for (const it of L.items) for (const m of (it.text ?? '').matchAll(/\{\{\s*([a-z0-9_]+)\s*\}\}/g)) {
      if (!keys.some((k) => k.key === m[1])) keys.push({ key: m[1], label: catalog.find((c) => c.key === m[1])?.label ?? L.customFields.find((c) => c.key === m[1])?.label ?? m[1] });
    }
    return keys.filter((k) => !['tc_no', 'issue_date'].includes(k.key) && !k.key.startsWith('school_'))
      .map((k) => ({ ...k, source: catalog.find((c) => c.key === k.key)?.source ?? 'manual' }));
  }, [p, catalog]);

  const missing = rows.filter((r) => !values[r.key]?.trim());
  const needMonth = !!p?.enrollment && (p?.periods.length ?? 0) > 0;
  const owed = (p?.balances ?? []).reduce((a, b) => a + b.balance, 0);
  const body = () => ({ studentId: p!.student.id, values, issueDate, docNo: docNo.trim() || undefined, ...(needMonth ? { exitPeriodId: Number(month) } : {}) });

  const doPreview = async () => {
    if (!p) return;
    setBusy(true);
    try {
      const blob = await docBlob('POST', '/tc/preview', body());
      setPreview((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(blob); });
    } catch (e: unknown) { toast((e as Error).message, true); } finally { setBusy(false); }
  };

  const issue = async () => {
    if (!p) return;
    const ok = await ask({
      heading: 'Issue Transfer Certificate',
      text: (
        <div className="space-y-1.5">
          <p>Issue TC <b>{docNo || p.suggestedNo}</b> to <b>{values.student_name || p.student.name}</b> ({p.student.admission_number})?</p>
          {needMonth && <p>Unpaid fees from <b>{p.periods.find((x) => String(x.id) === month)?.name}</b> onward become zero; dues before it stay payable.</p>}
          <p>The student&apos;s status becomes <b>TC Issued</b> and the student app login is switched off.</p>
          {missing.length > 0 && <p className="text-amber-700">{missing.length} field{missing.length === 1 ? ' is' : 's are'} empty and will print blank.</p>}
        </div>
      ),
      confirm: 'Issue TC',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await docApi<{ id: number; docNo: string; feeConflicts: number }>('POST', '/tc/issue', body());
      toast(`TC ${r.docNo} issued`);
      if (r.feeConflicts) toast(`${r.feeConflicts} fee item(s) after the TC month already have payments and were kept. Check them in Fee Collection.`, true);
      await openPdf(`/tc/issued/${r.id}/pdf`);
      setP(null); setPreview(null);
      onIssued();
    } catch (e: unknown) { toast((e as Error).message, true); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <Panel bodyClass="p-3">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <Input autoFocus className="pl-9 py-2 text-base" placeholder="Search student by name, admission number or father's name" value={q}
            onChange={(e) => { setQ(e.target.value); if (e.target.value.trim().length < 2) setFound(null); }} aria-label="Search student" />
        </div>
        {found && (found.length ? (
          <table className="mt-2 w-full text-sm">
            <tbody>
              {found.map((s) => (
                <tr key={s.id} tabIndex={0} onClick={() => pick(s)} onKeyDown={(e) => { if (e.key === 'Enter') pick(s); }}
                  className="cursor-pointer border-b border-slate-100 last:border-0 hover:bg-indigo-50 focus:bg-indigo-50 focus:outline-none">
                  <td className="px-3 py-2 font-medium">{s.admission_number}</td>
                  <td className="px-3 py-2">{s.name}</td>
                  <td className="px-3 py-2 text-slate-600">{s.father_name}</td>
                  <td className="px-3 py-2">{s.class_name}{s.section ? ` ${s.section}` : ''}</td>
                  <td className="px-3 py-2 text-right">{s.tc_no && <Tag tone="bad">TC Issued · {s.tc_no}</Tag>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>No student matches “{q}”.</Empty>)}
      </Panel>

      {p && (
        <>
          <section className="rounded-2xl bg-white px-5 py-4 shadow-[0_4px_24px_rgba(75,73,172,0.06)]">
            <div className="text-lg font-semibold text-slate-900">{p.student.name}</div>
            <div className="text-sm text-slate-600">
              Adm. no {p.student.admission_number}
              {p.enrollment && <> · {p.enrollment.class_name}{p.enrollment.section ? ` ${p.enrollment.section}` : ''} · {p.enrollment.session_name}</>}
            </div>
          </section>

          {!p.templateSaved ? (
            <Notice kind="warn">The TC template is not saved yet. <Link className="underline font-medium" href="/masters/document-templates">Open Document Templates</Link>, design the TC and save it once.</Notice>
          ) : p.issued ? (
            <Notice kind="warn">TC <b>{p.issued.doc_no}</b> is already issued to this student. Print or cancel it from the Issued TCs tab.</Notice>
          ) : (
            <>
              {owed > 0 && (
                <Notice kind="warn">
                  <b>Fee balance:</b> {p.balances.map((b) => `${b.session_name}: ${inr(b.balance)}`).join(' · ')}.
                  {' '}Dues before the TC month stay payable; unpaid dues from the TC month onward become zero.
                </Notice>
              )}
              {!p.enrollment && <Notice kind="info">This student has no fee record, so no TC month is needed.</Notice>}

              <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start">
                <Panel title="TC details">
                  <div className="grid gap-3 sm:grid-cols-3 mb-4">
                    {needMonth && (
                      <Field label="TC month (fees zero from)">
                        <Select value={month} onChange={(e) => setMonth(e.target.value)}>
                          <option value="">Select month</option>
                          {p.periods.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </Select>
                      </Field>
                    )}
                    <Field label="TC No." hint={docNo === p.suggestedNo ? 'Next in the series' : 'Typed number'}>
                      <Input value={docNo} maxLength={60} onChange={(e) => setDocNo(e.target.value)} />
                    </Field>
                    <Field label="Date of issue">
                      <Input type="date" value={issueDate} max={todayISO()} onChange={(e) => setIssueDate(e.target.value || todayISO())} />
                    </Field>
                  </div>
                  {missing.length > 0 && <div className="mb-3"><Notice kind="info">{missing.length} field{missing.length === 1 ? ' is' : 's are'} empty. Fill what should print on the TC.</Notice></div>}
                  <div className="space-y-2.5">
                    {rows.map((r) => {
                      const v = values[r.key] ?? '';
                      const long = v.length > 50 || ['subjects', 'remarks', 'last_exam_result', 'address'].includes(r.key);
                      const changed = (p.values[r.key] ?? '') !== v && r.source === 'auto';
                      return (
                        <label key={r.key} className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] sm:items-start sm:gap-3">
                          <span className="pt-2 text-xs font-semibold text-slate-600">
                            {r.label}
                            <span className={cx('ml-1.5 rounded px-1 text-[10px]', r.source === 'auto' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700')}>{r.source === 'auto' ? 'ERP' : 'Manual'}</span>
                            {changed && <span className="ml-1 rounded bg-sky-50 px-1 text-[10px] text-sky-700">Edited</span>}
                          </span>
                          {long ? (
                            <textarea rows={2} maxLength={1000} value={v} onChange={(e) => setValues({ ...values, [r.key]: e.target.value })}
                              className={cx('w-full rounded-lg border px-3 py-2 text-sm focus:border-[#7978E9] focus:outline-none', v.trim() ? 'border-[#E4E6F2]' : 'border-amber-300 bg-amber-50/40')} />
                          ) : (
                            <Input value={v} maxLength={1000} onChange={(e) => setValues({ ...values, [r.key]: e.target.value })} className={v.trim() ? '' : 'border-amber-300 bg-amber-50/40'} />
                          )}
                        </label>
                      );
                    })}
                  </div>
                  <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-[#F0F1FA] pt-4">
                    <Btn onClick={doPreview} disabled={busy}>Preview</Btn>
                    <Btn kind="primary" size="lg" onClick={issue} disabled={busy || (needMonth && !month)}>{busy ? 'Please wait…' : 'Issue TC'}</Btn>
                  </div>
                  {needMonth && !month && <p className="mt-2 text-right text-xs text-slate-500">Choose the TC month to issue.</p>}
                </Panel>
                <div>
                  {preview ? <iframe title="TC preview" src={preview} className="h-[900px] w-full rounded-2xl border border-slate-200 bg-white" />
                    : <Panel><Empty>Click Preview to see the TC as it will print.</Empty></Panel>}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
interface Issued {
  id: number; doc_no: string; issue_date: string; status: 'ISSUED' | 'CANCELLED'; print_count: number; issued_at: string; cancelled_at: string | null;
  cancel_reason: string | null; student_name: string; admission_number: string; class_name: string | null; father_name: string | null;
  version_no: number; issued_by_name: string; cancelled_by_name: string; session_name: string | null; exit_month: string | null;
}

function IssuedTab() {
  const toast = useToast();
  const ask = useDialog();
  const [sessions, setSessions] = useState<{ id: string; label: string; is_current: boolean }[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Issued[] | null>(null);

  useEffect(() => {
    feeApi<{ id: string; label: string; is_current: boolean }[]>('GET', '/sessions')
      .then((s) => { setSessions(s); setSessionId(s.find((x) => x.is_current)?.id ?? ''); })
      .catch(() => setSessions([]));
  }, []);

  const load = useCallback(async () => {
    try {
      const p = new URLSearchParams({ ...(sessionId ? { sessionId } : {}), ...(status ? { status } : {}), ...(q.trim() ? { q: q.trim() } : {}) });
      setRows(await docApi<Issued[]>('GET', `/tc/issued?${p}`));
    } catch (e: unknown) { toast((e as Error).message, true); setRows([]); }
  }, [sessionId, status, q, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const act = async (fn: () => Promise<unknown>) => { try { await fn(); await load(); } catch (e: unknown) { toast((e as Error).message, true); } };

  const cancel = async (r: Issued) => {
    const v = await ask({
      heading: `Cancel TC ${r.doc_no}`, danger: true, confirm: 'Cancel TC',
      text: 'The student becomes active again: status, fees from the TC month and the app login are restored. The cancelled TC stays in this list.',
      fields: [{ name: 'reason', label: 'Reason for cancellation', type: 'textarea', required: true }],
    });
    if (!v) return;
    act(async () => { await docApi('POST', `/tc/issued/${r.id}/cancel`, { reason: v.reason }); toast(`TC ${r.doc_no} cancelled`); });
  };

  return (
    <div className="space-y-4">
      <Panel>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Session">
            <Select value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
              <option value="">All sessions</option>
              {sessions.map((s) => <option key={s.id} value={s.id}>{s.label}{s.is_current ? ' (current)' : ''}</option>)}
            </Select>
          </Field>
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option><option value="ISSUED">Issued</option><option value="CANCELLED">Cancelled</option>
            </Select>
          </Field>
          <Field label="Search"><Input value={q} placeholder="TC No., student or admission no." onChange={(e) => setQ(e.target.value)} /></Field>
        </div>
      </Panel>
      <Panel title="Issued TCs" bodyClass="p-0" actions={rows && <span className="text-sm text-slate-500">{rows.length} TC{rows.length === 1 ? '' : 's'}</span>}>
        {!rows ? <Empty>Loading…</Empty> : !rows.length ? <Empty>No TCs found.</Empty> : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                <th className="px-4 py-2 font-medium">TC No.</th>
                <th className="px-3 py-2 font-medium">Student</th>
                <th className="px-3 py-2 font-medium">Class</th>
                <th className="px-3 py-2 font-medium">Issue date</th>
                <th className="px-3 py-2 font-medium">Fees zero from</th>
                <th className="px-3 py-2 font-medium">Issued by</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 last:border-0 align-top">
                  <td className="px-4 py-2 font-medium whitespace-nowrap">{r.doc_no}<div className="text-[11px] font-normal text-slate-400">{r.session_name} · template v{r.version_no}</div></td>
                  <td className="px-3 py-2">{r.student_name}<div className="text-xs text-slate-500">{r.admission_number}{r.father_name ? ` · ${r.father_name}` : ''}</div></td>
                  <td className="px-3 py-2">{r.class_name}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{fmtDate(r.issue_date)}</td>
                  <td className="px-3 py-2">{r.exit_month ?? ''}</td>
                  <td className="px-3 py-2">{r.issued_by_name}<div className="text-xs text-slate-400">printed {r.print_count}×</div></td>
                  <td className="px-3 py-2">
                    {r.status === 'ISSUED' ? <Tag tone="ok">Issued</Tag> : <><Tag tone="bad">Cancelled</Tag><div className="mt-1 text-xs text-slate-500">{r.cancel_reason}{r.cancelled_by_name ? ` · ${r.cancelled_by_name}` : ''}</div></>}
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Btn size="sm" onClick={() => act(() => openPdf(`/tc/issued/${r.id}/pdf`))}><Printer size={12} className="inline -mt-0.5 mr-1" aria-hidden="true" />Print</Btn>
                      <Btn size="sm" onClick={() => act(() => openPdf(`/tc/issued/${r.id}/pdf?download=1`, `TC ${r.doc_no}`))}><Download size={12} className="inline -mt-0.5 mr-1" aria-hidden="true" />PDF</Btn>
                      {r.status === 'ISSUED' && <Btn size="sm" onClick={() => act(() => openPdf(`/tc/issued/${r.id}/pdf?copy=duplicate`))}>Duplicate</Btn>}
                      {r.status === 'ISSUED' && <Btn size="sm" kind="danger" onClick={() => cancel(r)}>Cancel</Btn>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------
function NumberingTab() {
  const toast = useToast();
  const [s, setS] = useState<{ prefix: string; includeSession: boolean; digits: number; example: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { docApi<NonNullable<typeof s>>('GET', '/tc/number-settings').then(setS).catch((e) => toast(e.message, true)); }, [toast]);
  if (!s) return <Panel><Empty>Loading…</Empty></Panel>;
  const example = [s.prefix || 'TC', ...(s.includeSession ? ['2026-27'] : []), String(1).padStart(s.digits, '0')].join('/');
  const save = async () => {
    setBusy(true);
    try { const r = await docApi<typeof s>('PUT', '/tc/number-settings', { prefix: s.prefix.trim(), includeSession: s.includeSession, digits: s.digits }); setS(r); toast('TC number settings saved'); }
    catch (e: unknown) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  return (
    <Panel title="TC number settings" className="max-w-2xl">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Prefix" hint="Letters, numbers and -"><Input value={s.prefix} maxLength={15} onChange={(e) => setS({ ...s, prefix: e.target.value.toUpperCase() })} /></Field>
        <Field label="Digits"><Select value={s.digits} onChange={(e) => setS({ ...s, digits: Number(e.target.value) })}>{[3, 4, 5, 6].map((d) => <option key={d} value={d}>{d}</option>)}</Select></Field>
        <label className="flex items-center gap-2 pt-6 text-sm text-slate-700"><input type="checkbox" checked={s.includeSession} onChange={(e) => setS({ ...s, includeSession: e.target.checked })} />Include session</label>
      </div>
      <p className="mt-3 text-sm text-slate-600">Format: <b>{example}</b>. Next number now: <b>{s.example}</b></p>
      <p className="mt-1 text-xs text-slate-500">
        {s.includeSession ? 'The series starts again at 1 in every session.' : 'One continuous series across sessions.'} The number is filled in automatically on each TC and can be changed there; a used number cannot be used again.
      </p>
      <div className="mt-4 flex justify-end"><Btn kind="primary" onClick={save} disabled={busy || !s.prefix.trim()}>{busy ? 'Saving…' : 'Save'}</Btn></div>
    </Panel>
  );
}
