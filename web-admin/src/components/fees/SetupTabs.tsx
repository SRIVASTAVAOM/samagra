'use client';

/** The tabs of Fee Setup. */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { feeApi, inr, fmtDate, title } from '@/lib/feeApi';
import { useFees } from './FeeContext';
import { Btn, Empty, Field, Input, Notice, Panel, Select, Tag, cx, useDialog, useToast } from './ui';

const MONTHS = ['APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC', 'JAN', 'FEB', 'MAR'];
const HEAD_TYPES: Record<string, string> = { RECURRING: 'Every month', ONE_TIME: 'Once a year', MISC: 'As needed', TRANSPORT: 'Transport (from stop fare)', FINE: 'Late fee (automatic)' };

/** Re-syncs student fees for the year after a setup change and reports the outcome. */
function useSyncDues() {
  const { yearId } = useFees();
  const toast = useToast();
  return useCallback(async (what: string, classId?: string) => {
    try {
      const r: any = await feeApi('POST', '/dues/generate', { sessionId: yearId, ...(classId ? { classId } : {}) });
      const changed = r.inserted + r.updated + r.voided;
      const parts = [`${what}.`];
      if (r.students) parts.push(changed ? `Fees updated for students (${r.inserted} added, ${r.updated} changed, ${r.voided} removed).` : 'Student fees were already up to date.');
      if (r.conflicts.length) parts.push(`${r.conflicts.length} item${r.conflicts.length === 1 ? '' : 's'} already paid were left unchanged.`);
      toast(parts.join(' '), r.conflicts.length > 0);
    } catch (e: any) { toast(e.message, true); }
  }, [yearId, toast]);
}

// ---------------------------------------------------------------------------
export function MonthsTab() {
  const { yearId, year, periods, reload } = useFees();
  const toast = useToast();
  const [dueDay, setDueDay] = useState('10');
  const [noBus, setNoBus] = useState<string[]>(['JUN']);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      await feeApi('POST', `/years/${yearId}/periods/monthly`, { dueDay: Number(dueDay), noTransportMonths: noBus });
      toast('Billing months created'); await reload();
    } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };
  const patch = async (id: number, body: any) => {
    try { await feeApi('PATCH', `/periods/${id}`, body); await reload(); toast('Saved'); } catch (e: any) { toast(e.message, true); }
  };

  if (!periods.length) {
    return (
      <Panel title={`Billing months for ${year?.label ?? ''}`}>
        <p className="text-sm text-slate-600 mb-4">
          One billing month is created for each month of the academic year ({fmtDate(year?.start_date)} to {fmtDate(year?.end_date)}).
          A late fee applies after the due date of each month.
        </p>
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Fees due on day" hint="of each month"><Input type="number" min={1} max={28} value={dueDay} onChange={(e) => setDueDay(e.target.value)} className="w-24" /></Field>
          <fieldset>
            <legend className="text-xs font-medium text-slate-600 mb-1">No transport fee in</legend>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {MONTHS.map((m) => (
                <label key={m} className="flex items-center gap-1 text-sm">
                  <input type="checkbox" checked={noBus.includes(m)} onChange={(e) => setNoBus(e.target.checked ? [...noBus, m] : noBus.filter((x) => x !== m))} />{title(m)}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <Btn kind="primary" className="mt-4" disabled={busy} onClick={create}>Create billing months</Btn>
      </Panel>
    );
  }
  return (
    <Panel title={`Billing months for ${year?.label ?? ''}`} bodyClass="p-0">
      <table className="w-full text-sm">
        <thead><tr className="bg-[#F5F7FF] text-[11px] uppercase tracking-wide text-slate-500 whitespace-nowrap text-left">
          <th className="px-4 py-2.5 font-semibold">Month</th><th className="px-3 py-2.5 font-semibold">Due date</th><th className="px-4 py-2.5 font-semibold">Transport fee</th>
        </tr></thead>
        <tbody>
          {periods.map((p) => (
            <tr key={p.id} className="border-b border-[#F0F1FA] last:border-0 hover:bg-[#FAFBFF]">
              <td className="px-4 py-2">{p.name}</td>
              <td className="px-3 py-1.5"><Input type="date" className="w-44!" defaultValue={p.due_date} onBlur={(e) => { if (e.target.value && e.target.value !== p.due_date) patch(p.id, { dueDate: e.target.value }); }} /></td>
              <td className="px-4 py-2">
                <label className="flex items-center gap-2"><input type="checkbox" checked={p.transport_applicable} onChange={(e) => patch(p.id, { transportApplicable: e.target.checked })} />
                  {p.transport_applicable ? 'Charged' : 'Not charged'}</label>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-4 py-3 text-xs text-slate-500">After changing transport months, use “Update student fees” in Fee structure.</p>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
export function HeadsTab() {
  const { setup, reload } = useFees();
  const toast = useToast();
  const ask = useDialog();
  const [f, setF] = useState({ code: '', name: '', headType: 'RECURRING', priority: '100', isRefundable: false });

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await feeApi('POST', '/heads', { code: f.code.trim(), name: f.name.trim(), headType: f.headType, priority: Number(f.priority) || 100, isRefundable: f.isRefundable });
      setF({ code: '', name: '', headType: 'RECURRING', priority: '100', isRefundable: false });
      toast('Fee head added'); reload();
    } catch (err: any) { toast(err.message, true); }
  };
  const edit = async (h: any) => {
    const v = await ask({ heading: `Edit ${h.name}`, confirm: 'Save', fields: [
      { name: 'name', label: 'Name', value: h.name, required: true },
      ...(h.is_system ? [] : [{ name: 'priority', label: 'Order of payment (lower is settled first)', type: 'number' as const, value: String(h.priority) }]),
      { name: 'refundable', label: 'Refundable', type: 'select', value: h.is_refundable ? 'Y' : 'N', options: [['N', 'No'], ['Y', 'Yes (caution money, security deposit)']] },
      { name: 'active', label: 'Status', type: 'select', value: h.is_active ? 'Y' : 'N', options: [['Y', 'In use'], ['N', 'Not in use']] },
    ] });
    if (!v) return;
    try {
      await feeApi('PATCH', `/heads/${h.id}`, { name: v.name, ...(v.priority ? { priority: Number(v.priority) } : {}), isRefundable: v.refundable === 'Y', isActive: v.active === 'Y' });
      toast('Saved'); reload();
    } catch (err: any) { toast(err.message, true); }
  };

  return (
    <div className="grid gap-4 [&>*:last-child]:max-w-xl xl:[&>*:last-child]:max-w-none xl:grid-cols-[minmax(0,1fr)_20rem] items-start">
      <Panel title="Fee heads" bodyClass="p-0">
        <table className="w-full text-sm">
          <thead><tr className="bg-[#F5F7FF] text-[11px] uppercase tracking-wide text-slate-500 whitespace-nowrap text-left">
            <th className="px-4 py-2.5 font-semibold">Name</th><th className="px-3 py-2.5 font-semibold">Code</th><th className="px-3 py-2.5 font-semibold">Charged</th>
            <th className="px-3 py-2.5 font-semibold text-right">Order</th><th className="px-4 py-2" />
          </tr></thead>
          <tbody>
            {setup?.heads.map((h) => (
              <tr key={h.id} className={cx('border-b border-slate-100 last:border-0', !h.is_active && 'text-slate-400')}>
                <td className="px-4 py-2 font-medium text-slate-800">{h.name} {h.is_refundable && <Tag tone="info">Refundable</Tag>} {!h.is_active && <Tag>Not in use</Tag>}</td>
                <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{h.code}</td>
                <td className="px-3 py-2 whitespace-nowrap text-slate-600">{HEAD_TYPES[h.head_type] ?? h.head_type}</td>
                <td className="px-3 py-2 text-right">{h.priority}</td>
                <td className="px-4 py-2 text-right"><Btn size="sm" onClick={() => edit(h)}>Edit</Btn></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="px-4 py-3 text-xs text-slate-500">When an amount is entered at the counter, fees are settled by due date and then by this order.</p>
      </Panel>
      <Panel title="Add a fee head">
        <form className="space-y-3" onSubmit={add}>
          <Field label="Name"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, code: f.code || '' })} placeholder="e.g. Tuition Fee" /></Field>
          <Field label="Short code" hint="Letters, numbers and _ only"><Input required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} placeholder="TUITION" /></Field>
          <Field label="Charged">
            <Select value={f.headType} onChange={(e) => setF({ ...f, headType: e.target.value })}>
              <option value="RECURRING">Every month (tuition, computer)</option>
              <option value="ONE_TIME">Once a year (admission, annual)</option>
              <option value="MISC">As needed (exam, ID card)</option>
            </Select>
          </Field>
          <Field label="Order of payment"><Input type="number" min={1} max={899} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isRefundable} onChange={(e) => setF({ ...f, isRefundable: e.target.checked })} /> Refundable (caution money, security)</label>
          <Btn type="submit" kind="primary">Add fee head</Btn>
        </form>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------
export function StructureTab() {
  const { setup, yearId, year, periods } = useFees();
  const toast = useToast();
  const ask = useDialog();
  const sync = useSyncDues();
  const heads = (setup?.heads ?? []).filter((h) => ['RECURRING', 'ONE_TIME', 'MISC'].includes(h.head_type) && h.is_active);
  const classes = setup?.classes ?? [];
  const [rows, setRows] = useState<any[]>([]);
  const [viewClass, setViewClass] = useState('');
  const [f, setF] = useState({ headId: '', classIds: [] as string[], appliesTo: 'ALL', every: 'Y', periodId: '', amount: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!yearId) return;
    try { setRows(await feeApi<any[]>('GET', `/fee-structure?sessionId=${yearId}`)); } catch (e: any) { toast(e.message, true); }
  }, [yearId, toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!viewClass && classes[0]) setViewClass(classes[0].id); }, [classes, viewClass]);
  useEffect(() => { if (!f.headId && heads[0]) setF((x) => ({ ...x, headId: String(heads[0].id) })); }, [heads, f.headId]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.classIds.length) { toast('Select at least one class.', true); return; }
    setBusy(true);
    try {
      const body: any = { sessionId: yearId, classIds: f.classIds, headId: Number(f.headId), appliesTo: f.appliesTo };
      if (f.every === 'Y') body.amountEveryPeriod = Number(f.amount); else body.amounts = [{ periodId: Number(f.periodId), amount: Number(f.amount) }];
      const r: any = await feeApi('POST', '/fee-structure', body);
      await load();
      await sync(r.removed && !r.upserted ? 'Removed from the structure' : 'Fee structure saved');
      setF((x) => ({ ...x, amount: '' }));
    } catch (err: any) { toast(err.message, true); } finally { setBusy(false); }
  };

  const copy = async () => {
    const others = (setup?.years ?? []).filter((y) => y.id !== yearId);
    if (!others.length) { toast('There is no other academic year to copy from.', true); return; }
    const v = await ask({ heading: `Copy fee structure into ${year?.label}`, text: 'Months are matched by name. Amounts already set in this year are kept.', confirm: 'Copy',
      fields: [
        { name: 'from', label: 'Copy from', type: 'select', value: others[0].id, options: others.map((y) => [y.id, y.label]) },
        { name: 'pct', label: 'Increase by (%)', type: 'number', value: '0' },
      ] });
    if (!v) return;
    try {
      const r: any = await feeApi('POST', '/fee-structure/copy', { fromSessionId: v.from, toSessionId: yearId, increasePercent: Number(v.pct) || 0 });
      await load(); await sync(`${r.copied} amounts copied`);
    } catch (err: any) { toast(err.message, true); }
  };

  // Grid for the class being viewed: head rows x month columns
  const grid = useMemo(() => {
    const m = new Map<string, { head: string; applies: string; byPeriod: Record<number, number>; total: number }>();
    for (const r of rows.filter((x) => x.class_id === viewClass)) {
      const k = `${r.head_id}-${r.applies_to}`;
      const e = m.get(k) ?? { head: r.head_name, applies: r.applies_to, byPeriod: {} as Record<number, number>, total: 0 };
      e.byPeriod[r.period_id] = Number(r.amount); e.total += Number(r.amount); m.set(k, e);
    }
    return [...m.values()];
  }, [rows, viewClass]);

  if (!periods.length) return <Notice kind="warn">Create the billing months first.</Notice>;
  if (!classes.length) return <Notice kind="warn">No classes found. Add classes in the academic setup first.</Notice>;
  if (!heads.length) return <Notice kind="warn">Add fee heads first (for example Tuition Fee).</Notice>;

  return (
    <div className="space-y-4">
      <Panel title="Set a fee" actions={<><Btn size="sm" onClick={copy}>Copy from another year</Btn><Btn size="sm" onClick={() => sync('Checked')}>Update student fees</Btn></>}>
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-3 md:grid-cols-4">
            <Field label="Fee head">
              <Select value={f.headId} onChange={(e) => setF({ ...f, headId: e.target.value })}>
                {heads.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </Select>
            </Field>
            <Field label="Applies to">
              <Select value={f.appliesTo} onChange={(e) => setF({ ...f, appliesTo: e.target.value })}>
                <option value="ALL">All students</option><option value="NEW">New admissions only</option><option value="OLD">Continuing students only</option>
              </Select>
            </Field>
            <Field label="Charged">
              <Select value={f.every} onChange={(e) => setF({ ...f, every: e.target.value, periodId: e.target.value === 'N' ? String(periods[0]?.id ?? '') : '' })}>
                <option value="Y">Every month</option><option value="N">In one month</option>
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              {f.every === 'N' && (
                <Field label="Month">
                  <Select value={f.periodId} onChange={(e) => setF({ ...f, periodId: e.target.value })}>{periods.map((p) => <option key={p.id} value={p.id}>{title(p.code)}</option>)}</Select>
                </Field>
              )}
              <Field label="Amount (₹)" className={f.every === 'Y' ? 'col-span-2' : ''} hint="0 removes it"><Input required type="number" min={0} step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
            </div>
          </div>
          <fieldset>
            <legend className="text-xs font-medium text-slate-600 mb-1">Classes <button type="button" className="ml-2 text-indigo-600 font-normal hover:underline" onClick={() => setF({ ...f, classIds: f.classIds.length === classes.length ? [] : classes.map((c) => c.id) })}>{f.classIds.length === classes.length ? 'Clear' : 'Select all'}</button></legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {classes.map((c) => (
                <label key={c.id} className="flex items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={f.classIds.includes(c.id)} onChange={(e) => setF({ ...f, classIds: e.target.checked ? [...f.classIds, c.id] : f.classIds.filter((x) => x !== c.id) })} />{c.name}
                </label>
              ))}
            </div>
          </fieldset>
          <Btn type="submit" kind="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Btn>
        </form>
      </Panel>

      <Panel title="Fee structure by class" actions={
        <Select value={viewClass} onChange={(e) => setViewClass(e.target.value)} className="w-40" aria-label="Class">{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
      } bodyClass="p-0">
        {!grid.length ? <Empty>No fees set for this class yet.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="bg-[#F5F7FF] text-[11px] uppercase tracking-wide text-slate-500 whitespace-nowrap">
                <th className="px-4 py-2.5 text-left font-semibold">Fee head</th>
                {periods.map((p) => <th key={p.id} className="px-2 py-2 text-right font-medium">{title(p.code)}</th>)}
                <th className="px-4 py-2.5 text-right font-semibold">Year</th>
              </tr></thead>
              <tbody>
                {grid.map((g, i) => (
                  <tr key={i} className="border-b border-[#F0F1FA] last:border-0 hover:bg-[#FAFBFF]">
                    <td className="px-4 py-2 whitespace-nowrap">{g.head}{g.applies !== 'ALL' && <span className="text-xs text-slate-500"> ({g.applies === 'NEW' ? 'new admissions' : 'continuing'})</span>}</td>
                    {periods.map((p) => <td key={p.id} className="px-2 py-2 text-right tabular-nums">{g.byPeriod[p.id] ? g.byPeriod[p.id].toLocaleString('en-IN') : <span className="text-slate-300">–</span>}</td>)}
                    <td className="px-4 py-2 text-right tabular-nums font-medium">{inr(g.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------
export function StudentsTab() {
  const { setup, yearId, year } = useFees();
  const toast = useToast();
  const [classId, setClassId] = useState('');
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<any[] | null>(null);
  const loadMissing = useCallback(() => {
    if (yearId) feeApi<any>('GET', `/reports/health?sessionId=${yearId}`).then((h) => setMissing(h.studentsNotEnrolled)).catch(() => setMissing(null));
  }, [yearId]);
  useEffect(() => { loadMissing(); }, [loadMissing]);

  const syncNow = async () => {
    setBusy(true);
    try {
      const r: any = await feeApi('POST', '/enrollments/sync', { sessionId: yearId, ...(classId ? { classId } : {}) });
      toast(`${r.added} student${r.added === 1 ? '' : 's'} added, ${r.updated} moved to a new class. ${r.dues.inserted} fee items created.`);
      loadMissing();
    } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <Panel title={`Students for ${year?.label ?? ''}`}>
        <p className="text-sm text-slate-600 mb-3">
          Syncing creates the fees of this session&apos;s students from the fee structure. Students of another session are not added here: they come in by
          Admission or Promote Class. Only a student who is in no session yet is added to this one. In the current session, a class or section changed in
          Student List is followed too, unless the student already has receipts.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Class">
            <Select value={classId} onChange={(e) => setClassId(e.target.value)} className="w-44">
              <option value="">All classes</option>{(setup?.classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Btn kind="primary" disabled={busy} onClick={syncNow}>{busy ? 'Syncing…' : 'Sync students &amp; fees'}</Btn>
        </div>
      </Panel>
      <Panel title="Students not in any session" bodyClass="p-0">
        {!missing ? <Empty>Checking…</Empty> : !missing.length ? <Empty>Every active student is in a session.</Empty> : (
          <table className="w-full text-sm"><tbody>
            {missing.slice(0, 200).map((m: any) => (
              <tr key={m.adm_no} className="border-b border-[#F0F1FA] last:border-0 hover:bg-[#FAFBFF]"><td className="px-4 py-1.5 w-32">{m.adm_no}</td><td className="px-4 py-1.5">{m.name}</td></tr>
            ))}
          </tbody></table>
        )}
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------
export function ConcessionsTab() {
  const { setup, yearId, periods, reload } = useFees();
  const toast = useToast();
  const ask = useDialog();
  const sync = useSyncDues();
  const [rules, setRules] = useState<any[]>([]);
  const heads = (setup?.heads ?? []).filter((h) => h.head_type !== 'FINE' && h.is_active);
  const cats = (setup?.categories ?? []).filter((c) => c.name !== 'GENERAL');
  const [f, setF] = useState({ categoryId: '', headId: '', periodId: '', concType: 'PERCENT', value: '' });

  const load = useCallback(async () => {
    if (yearId) try { setRules(await feeApi<any[]>('GET', `/category-rules?sessionId=${yearId}`)); } catch (e: any) { toast(e.message, true); }
  }, [yearId, toast]);
  useEffect(() => { load(); }, [load]);

  const addCat = async () => {
    const v = await ask({ heading: 'Add a fee category', text: 'For example Staff Ward, Sibling, RTE.', confirm: 'Add',
      fields: [{ name: 'name', label: 'Name', required: true }, { name: 'desc', label: 'Description' }] });
    if (!v) return;
    try { await feeApi('POST', '/categories', { name: v.name.trim(), description: v.desc || undefined }); toast('Category added'); reload(); } catch (e: any) { toast(e.message, true); }
  };
  const addRule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await feeApi('POST', '/category-rules', { sessionId: yearId, categoryId: Number(f.categoryId), headId: Number(f.headId), ...(f.periodId ? { periodId: Number(f.periodId) } : {}), concType: f.concType, value: Number(f.value) });
      setF({ ...f, value: '' }); await load(); await sync('Concession rule saved');
    } catch (err: any) { toast(err.message, true); }
  };
  const del = async (r: any) => {
    const ok = await ask({ heading: 'Remove concession rule', text: `${title(r.category_name)}: ${r.conc_type === 'PERCENT' ? `${Number(r.value)}%` : inr(r.value)} on ${r.head_name}. Fees already paid keep their concession.`, danger: true, confirm: 'Remove' });
    if (!ok) return;
    try { await feeApi('DELETE', `/category-rules/${r.id}`); await load(); await sync('Rule removed'); } catch (err: any) { toast(err.message, true); }
  };

  return (
    <div className="grid gap-4 [&>*:last-child]:max-w-xl xl:[&>*:last-child]:max-w-none xl:grid-cols-[minmax(0,1fr)_22rem] items-start">
      <div className="space-y-4">
        <Panel title="Category concessions" bodyClass="p-0">
          {!rules.length ? <Empty>No category concessions yet.</Empty> : (
            <table className="w-full text-sm">
              <thead><tr className="bg-[#F5F7FF] text-[11px] uppercase tracking-wide text-slate-500 whitespace-nowrap text-left">
                <th className="px-4 py-2.5 font-semibold">Category</th><th className="px-3 py-2.5 font-semibold">Fee head</th><th className="px-3 py-2.5 font-semibold">Months</th>
                <th className="px-3 py-2.5 font-semibold text-right">Concession</th><th className="px-4 py-2" />
              </tr></thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id} className="border-b border-[#F0F1FA] last:border-0 hover:bg-[#FAFBFF]">
                    <td className="px-4 py-2">{title(r.category_name)}</td><td className="px-3 py-2">{r.head_name}</td>
                    <td className="px-3 py-2">{r.period_code ? title(r.period_code) : 'All'}</td>
                    <td className="px-3 py-2 text-right">{r.conc_type === 'PERCENT' ? `${Number(r.value)}%` : `${inr(r.value)} / month`}</td>
                    <td className="px-4 py-2 text-right"><Btn size="sm" kind="danger" onClick={() => del(r)}>Remove</Btn></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="px-4 py-3 text-xs text-slate-500">Students get these automatically through their fee category (set on Fee Collection). One-off concessions for a single student are given on Fee Collection.</p>
        </Panel>
        <Panel title="Fee categories" actions={<Btn size="sm" onClick={addCat}>Add category</Btn>}>
          <div className="flex flex-wrap gap-2">{(setup?.categories ?? []).map((c) => <Tag key={c.id}>{title(c.name)}</Tag>)}</div>
        </Panel>
      </div>
      <Panel title="Add a concession rule">
        {!cats.length ? <p className="text-sm text-slate-500">Add a fee category first.</p> : (
          <form className="space-y-3" onSubmit={addRule}>
            <Field label="Category"><Select required value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}><option value="">Select</option>{cats.map((c) => <option key={c.id} value={c.id}>{title(c.name)}</option>)}</Select></Field>
            <Field label="Fee head"><Select required value={f.headId} onChange={(e) => setF({ ...f, headId: e.target.value })}><option value="">Select</option>{heads.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</Select></Field>
            <Field label="Month"><Select value={f.periodId} onChange={(e) => setF({ ...f, periodId: e.target.value })}><option value="">Every month</option>{periods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Type"><Select value={f.concType} onChange={(e) => setF({ ...f, concType: e.target.value })}><option value="PERCENT">Percent</option><option value="FLAT">Fixed ₹</option></Select></Field>
              <Field label={f.concType === 'PERCENT' ? 'Percent' : 'Amount (₹)'}><Input required type="number" min={0.01} max={f.concType === 'PERCENT' ? 100 : undefined} step="0.01" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field>
            </div>
            <Btn type="submit" kind="primary">Save rule</Btn>
          </form>
        )}
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------
export function TransportTab() {
  const { yearId, periods } = useFees();
  const toast = useToast();
  const ask = useDialog();
  const [t, setT] = useState<any>(null);
  const load = useCallback(async () => { if (yearId) try { setT(await feeApi('GET', `/transport?sessionId=${yearId}`)); } catch (e: any) { toast(e.message, true); } }, [yearId, toast]);
  useEffect(() => { load(); }, [load]);

  const addBus = async () => {
    const v = await ask({ heading: 'Add a bus', confirm: 'Add', fields: [
      { name: 'no', label: 'Bus number', required: true, placeholder: 'UP65 AB 1234' }, { name: 'driver', label: 'Driver name' },
      { name: 'phone', label: 'Driver phone' }, { name: 'cap', label: 'Seats', type: 'number' },
    ] });
    if (!v) return;
    try { await feeApi('POST', '/transport/buses', { busNo: v.no, driverName: v.driver || undefined, driverPhone: v.phone || undefined, capacity: v.cap ? Number(v.cap) : undefined }); toast('Bus added'); load(); }
    catch (e: any) { toast(e.message, true); }
  };
  const addRoute = async () => {
    const v = await ask({ heading: 'Add a route', text: 'Add the stops on the next screen.', confirm: 'Add', fields: [
      { name: 'name', label: 'Route name', required: true, placeholder: 'Route 1 - Lanka' },
      { name: 'bus', label: 'Bus', type: 'select', value: '', options: [['', 'No bus yet'], ...(t?.buses ?? []).map((b: any) => [String(b.id), b.bus_no] as [string, string])] },
    ] });
    if (!v) return;
    try { await feeApi('POST', '/transport/routes', { sessionId: yearId, name: v.name, ...(v.bus ? { busId: Number(v.bus) } : {}) }); toast('Route added'); load(); }
    catch (e: any) { toast(e.message, true); }
  };
  const addStop = async (r: any) => {
    const v = await ask({ heading: `Add a stop on ${title(r.name)}`, confirm: 'Add', fields: [{ name: 'name', label: 'Stop', required: true }, { name: 'fare', label: 'Monthly fare (₹)', type: 'number', required: true }] });
    if (!v) return;
    try { await feeApi('POST', `/transport/routes/${r.id}/stops`, { name: v.name, monthlyFare: Number(v.fare) }); toast('Stop added'); load(); } catch (e: any) { toast(e.message, true); }
  };
  const fare = async (s: any) => {
    const v = await ask({ heading: `Fare for ${title(s.name)}`, text: `${s.students} student${s.students === 1 ? '' : 's'} use this stop. Their unpaid transport fees change to the new fare.`, confirm: 'Save',
      fields: [{ name: 'fare', label: 'Monthly fare (₹)', type: 'number', value: String(Number(s.monthly_fare)), required: true }] });
    if (!v) return;
    try {
      const r: any = await feeApi('PATCH', `/transport/stops/${s.id}`, { monthlyFare: Number(v.fare) });
      toast(r.conflicts.length ? `Fare saved. ${r.conflicts.length} months already paid were left unchanged.` : 'Fare saved'); load();
    } catch (e: any) { toast(e.message, true); }
  };

  if (!t) return <Empty>Loading…</Empty>;
  const noBus = periods.filter((p) => !p.transport_applicable).map((p) => title(p.code));
  return (
    <div className="grid gap-4 [&>*:last-child]:max-w-xl xl:[&>*:last-child]:max-w-none xl:grid-cols-[minmax(0,1fr)_20rem] items-start">
      <Panel title="Routes and stops" actions={<Btn size="sm" onClick={addRoute}>Add route</Btn>} bodyClass="p-0">
        {!t.routes.length ? <Empty>No routes yet.</Empty> : t.routes.map((r: any) => (
          <div key={r.id} className="border-b border-[#F0F1FA] last:border-0 hover:bg-[#FAFBFF]">
            <div className="flex items-center justify-between px-4 py-2 bg-slate-50">
              <div className="text-sm font-medium">{title(r.name)}{r.bus_no && <span className="ml-2 font-normal text-slate-500">Bus {r.bus_no}</span>}</div>
              <Btn size="sm" onClick={() => addStop(r)}>Add stop</Btn>
            </div>
            <table className="w-full text-sm"><tbody>
              {t.stops.filter((s: any) => s.route_id === r.id).map((s: any) => (
                <tr key={s.id} className="border-t border-slate-100">
                  <td className="px-4 py-1.5">{title(s.name)}</td>
                  <td className="px-3 py-1.5 text-slate-500">{s.students} student{s.students === 1 ? '' : 's'}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{inr(s.monthly_fare)} / month</td>
                  <td className="px-4 py-1.5 text-right"><Btn size="sm" onClick={() => fare(s)}>Change fare</Btn></td>
                </tr>
              ))}
            </tbody></table>
          </div>
        ))}
        <p className="px-4 py-3 text-xs text-slate-500">
          Students are given a stop from Fee Collection → Transport. {noBus.length ? `No transport fee in ${noBus.join(', ')} (change in Billing months).` : ''}
        </p>
      </Panel>
      <Panel title="Buses" actions={<Btn size="sm" onClick={addBus}>Add bus</Btn>} bodyClass="p-0">
        {!t.buses.length ? <Empty>No buses yet.</Empty> : (
          <table className="w-full text-sm"><tbody>
            {t.buses.map((b: any) => (
              <tr key={b.id} className="border-b border-[#F0F1FA] last:border-0 hover:bg-[#FAFBFF]">
                <td className="px-4 py-2 font-medium">{b.bus_no}</td>
                <td className="px-4 py-2 text-slate-600">{b.driver_name}{b.driver_phone ? `, ${b.driver_phone}` : ''}</td>
              </tr>
            ))}
          </tbody></table>
        )}
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------
export function LateFeeTab() {
  const { yearId, year } = useFees();
  const toast = useToast();
  const [f, setF] = useState({ fineType: 'PER_DAY', amount: '10', graceDays: '5', maxAmount: '', isActive: true });
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!yearId) return;
    feeApi<any>('GET', `/fine-rule?sessionId=${yearId}`).then((r) => {
      if (r) setF({ fineType: r.fine_type, amount: String(Number(r.amount)), graceDays: String(r.grace_days), maxAmount: r.max_amount === null ? '' : String(Number(r.max_amount)), isActive: r.is_active });
      setLoaded(true);
    }).catch((e) => toast(e.message, true));
  }, [yearId, toast]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await feeApi('PUT', '/fine-rule', { sessionId: yearId, fineType: f.fineType, amount: Number(f.amount), graceDays: Number(f.graceDays) || 0, maxAmount: f.maxAmount ? Number(f.maxAmount) : null, isActive: f.isActive });
      toast('Late fee rule saved');
    } catch (err: any) { toast(err.message, true); }
  };
  if (!loaded) return <Empty>Loading…</Empty>;
  const ex = f.fineType === 'PER_DAY' ? `₹${f.amount} for every day late` : f.fineType === 'PER_MONTH' ? `₹${f.amount} for every 30 days late` : `₹${f.amount} once`;
  return (
    <Panel title={`Late fee for ${year?.label ?? ''}`} className="max-w-xl">
      <form className="space-y-3" onSubmit={save}>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> Charge a late fee</label>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Charged">
            <Select value={f.fineType} onChange={(e) => setF({ ...f, fineType: e.target.value })} disabled={!f.isActive}>
              <option value="PER_DAY">Per day late</option><option value="PER_MONTH">Per month late</option><option value="FLAT">Fixed, once</option>
            </Select>
          </Field>
          <Field label="Amount (₹)"><Input type="number" min={0} step="0.01" value={f.amount} disabled={!f.isActive} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <Field label="Grace days" hint="after the due date"><Input type="number" min={0} value={f.graceDays} disabled={!f.isActive} onChange={(e) => setF({ ...f, graceDays: e.target.value })} /></Field>
          <Field label="Maximum per month (₹)" hint="leave empty for no limit"><Input type="number" min={0} step="0.01" value={f.maxAmount} disabled={!f.isActive} onChange={(e) => setF({ ...f, maxAmount: e.target.value })} /></Field>
        </div>
        {f.isActive && <p className="text-sm text-slate-600">Each month paid after its due date plus {f.graceDays || 0} grace days is charged {ex}{f.maxAmount ? `, up to ₹${f.maxAmount}` : ''}. The late fee is added once per month at the counter and can be waived with a reason.</p>}
        <Btn type="submit" kind="primary">Save</Btn>
      </form>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
export function OfficeTab() {
  const { setup, reload } = useFees();
  const toast = useToast();
  const [bank, setBank] = useState('');
  const [prefix, setPrefix] = useState(setup?.school.receipt_prefix ?? 'R');
  const addBank = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await feeApi('POST', '/banks', { name: bank.trim() }); setBank(''); toast('Bank added'); reload(); } catch (err: any) { toast(err.message, true); }
  };
  const savePrefix = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await feeApi('PUT', '/settings', { receiptPrefix: prefix.trim() }); toast('Saved'); reload(); } catch (err: any) { toast(err.message, true); }
  };
  const year = setup?.years.find((y) => y.is_current) ?? setup?.years[0];
  const sample = `${(prefix || 'R').toUpperCase()}/${year ? `${String(year.start_date).slice(0, 4)}-${String(year.end_date).slice(2, 4)}` : '2026-27'}/000001`;
  return (
    <div className="grid gap-4 md:grid-cols-2 items-start">
      <Panel title="Banks" bodyClass="p-0">
        <form onSubmit={addBank} className="flex gap-2 p-4 border-b border-slate-100">
          <Input required value={bank} onChange={(e) => setBank(e.target.value)} placeholder="e.g. State Bank of India" aria-label="Bank name" />
          <Btn type="submit" kind="primary">Add</Btn>
        </form>
        {!setup?.banks.length ? <Empty>No banks yet. Banks are needed to accept cheques and drafts.</Empty> : (
          <ul className="text-sm">{setup.banks.map((b) => <li key={b.id} className="px-4 py-2 border-b border-slate-100 last:border-0">{title(b.name)}</li>)}</ul>
        )}
      </Panel>
      <Panel title="Receipt numbers">
        <form onSubmit={savePrefix} className="space-y-3">
          <Field label="Prefix" hint={`Receipts look like ${sample}. Numbers restart every academic year.`}>
            <Input value={prefix} maxLength={10} onChange={(e) => setPrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))} className="w-32" />
          </Field>
          <Btn type="submit" kind="primary">Save</Btn>
        </form>
        <p className="text-xs text-slate-500 mt-4">School name, address and phone on the receipt come from School Contact &amp; Settings.</p>
      </Panel>
    </div>
  );
}
