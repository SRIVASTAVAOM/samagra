'use client';

/**
 * Promote Class: move students from one academic year/class/section to the next
 * academic year with their fee category, choose once where the previous year's
 * balance is collected, see who was not promoted, and keep the class order.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUp, ArrowDown, Printer, Download } from 'lucide-react';
import { feeApi, inr, title } from '@/lib/feeApi';
import {
  Btn, Empty, Field, Notice, PageHeader, Panel, Select, Tabs, Tag, cx, useDialog, useToast, ToastProvider, DialogProvider,
} from '@/components/fees/ui';

interface Year { id: string; label: string; start_date: string; is_current: boolean }
interface Category { id: number; name: string }
interface Cls { id: string; name: string; sort_order: number | null; nextClassId: string | null; sections: { id: string; name: string }[] }
interface Row {
  enrollment_id: number; student_id: string; adm_no: string; name: string; father_name: string | null; roll_number: string | null;
  section: string | null; fee_category_id: number | null; category: string | null; exit_status: string | null; balance: string;
  target_enrollment_id: number | null; target_class: string | null; target_section: string | null;
}
type Tab = 'promote' | 'not' | 'order';
const PASSED_OUT = 'PASSED_OUT';

export default function PromoteClassPage() {
  return (
    <ToastProvider>
      <DialogProvider>
        <PromoteClass />
      </DialogProvider>
    </ToastProvider>
  );
}

function PromoteClass() {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('promote');
  const [years, setYears] = useState<Year[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [classes, setClasses] = useState<Cls[]>([]);
  const [orderSet, setOrderSet] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadClasses = useCallback(async () => {
    const c = await feeApi<{ classes: Cls[]; orderSet: boolean }>('GET', '/promotion/classes');
    setClasses(c.classes); setOrderSet(c.orderSet);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const s = await feeApi<any>('GET', '/setup/context');
        setYears([...s.years].sort((a: Year, b: Year) => String(a.start_date).localeCompare(String(b.start_date))));
        setCategories(s.categories);
        await loadClasses();
      } catch (e: any) {
        setError(e.statusCode === 404 ? 'Promote Class is not available on the server yet. Deploy the latest backend, then reload this page.' : e.message);
      }
    })();
  }, [loadClasses]);

  return (
    <>
      <PageHeader title="Promote Class" sub="Move students to the next class for the new academic year, with their fee category and last year's balance." />
      {error ? <Notice kind="error">{error}</Notice> : (
        <>
          <Tabs<Tab> value={tab} onChange={setTab} items={[['promote', 'Promote Students'], ['not', 'Not Promoted List'], ['order', 'Class Order']]} />
          {tab === 'promote' && (
            years.length < 2
              ? <Notice kind="warn">At least two academic years are needed. Add the next academic year in School Profile first.</Notice>
              : <PromoteTab years={years} categories={categories} classes={classes} orderSet={orderSet} openOrder={() => setTab('order')} />
          )}
          {tab === 'not' && years.length >= 2 && <NotPromotedTab years={years} classes={classes} />}
          {tab === 'order' && <ClassOrderTab classes={classes} onSaved={async () => { await loadClasses(); toast('Class order saved'); }} />}
        </>
      )}
    </>
  );
}

/** Default From = year before the current one, To = current one. */
function useYearPair(years: Year[]) {
  const cur = Math.max(0, years.findIndex((y) => y.is_current));
  const toIdx = cur > 0 ? cur : Math.min(1, years.length - 1);
  const [fromId, setFromId] = useState(years[toIdx - 1]?.id ?? '');
  const [toId, setToId] = useState(years[toIdx]?.id ?? '');
  const changeFrom = (id: string) => {
    setFromId(id);
    const i = years.findIndex((y) => y.id === id);
    if (years[i + 1]) setToId(years[i + 1].id);
  };
  return { fromId, toId, setFromId: changeFrom, setToId };
}

function PromoteTab({ years, categories, classes, orderSet, openOrder }: {
  years: Year[]; categories: Category[]; classes: Cls[]; orderSet: boolean; openOrder: () => void;
}) {
  const toast = useToast();
  const ask = useDialog();
  const { fromId, toId, setFromId, setToId } = useYearPair(years);
  const [fromClass, setFromClass] = useState('');
  const [fromSection, setFromSection] = useState('');
  const [toClass, setToClass] = useState('');
  const [toSection, setToSection] = useState('');
  const [balanceIn, setBalanceIn] = useState<'OLD' | 'NEW' | ''>('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [sel, setSel] = useState<Record<number, boolean>>({});
  const [cat, setCat] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);

  const fromYear = years.find((y) => y.id === fromId);
  const toYear = years.find((y) => y.id === toId);
  const fc = classes.find((c) => c.id === fromClass);
  const tc = classes.find((c) => c.id === toClass);
  const passedOut = toClass === PASSED_OUT;

  // Next class follows the saved class order; the last class suggests Passed Out
  const pickFromClass = (id: string) => {
    setFromClass(id); setFromSection(''); setToSection(''); setRows(null);
    const c = classes.find((x) => x.id === id);
    setToClass(c ? (c.nextClassId ?? (orderSet ? PASSED_OUT : '')) : '');
  };

  const load = useCallback(async () => {
    if (!fromId || !toId || !fromClass) return;
    try {
      const q = new URLSearchParams({ fromSessionId: fromId, toSessionId: toId, classId: fromClass, ...(fromSection ? { sectionId: fromSection } : {}) });
      const r = await feeApi<Row[]>('GET', `/promotion/students?${q}`);
      setRows(r);
      setSel(Object.fromEntries(r.filter(canPick).map((x) => [x.enrollment_id, true])));
      setCat(Object.fromEntries(r.map((x) => [x.enrollment_id, x.fee_category_id ? String(x.fee_category_id) : ''])));
    } catch (e: any) { setRows(null); toast(e.message, true); }
  }, [fromId, toId, fromClass, fromSection, toast]);

  useEffect(() => { setRows(null); }, [fromId, toId]);

  const picked = (rows ?? []).filter((r) => sel[r.enrollment_id] && canPick(r));
  const pickedBalance = picked.reduce((a, r) => a + Number(r.balance), 0);
  const pickable = (rows ?? []).filter(canPick);
  const allOn = pickable.length > 0 && pickable.every((r) => sel[r.enrollment_id]);
  const needsBalanceChoice = !passedOut && pickedBalance > 0;
  const ready = picked.length > 0 && !!toClass && (!needsBalanceChoice || !!balanceIn) && !busy;

  const promote = async () => {
    if (!ready || !fromYear || !toYear) return;
    const target = passedOut ? 'Passed Out' : `${tc?.name}${toSection ? ' ' + tc?.sections.find((s) => s.id === toSection)?.name : ''} (${toYear.label})`;
    const ok = await ask({
      heading: passedOut ? 'Mark as Passed Out' : 'Promote students',
      text: (
        <div className="space-y-1.5">
          <p>{passedOut ? 'Mark' : 'Promote'} <b>{picked.length}</b> student{picked.length === 1 ? '' : 's'} of {fc?.name} ({fromYear.label}) {passedOut ? 'as' : 'to'} <b>{target}</b>?</p>
          {needsBalanceChoice && (
            <p>Last year balance of <b>{inr(pickedBalance)}</b> will be collected in <b>{balanceIn === 'NEW' ? toYear.label : fromYear.label}</b>{balanceIn === 'NEW' ? ', shown as Last Year Balance' : ''}. This choice cannot be changed later.</p>
          )}
        </div>
      ),
      confirm: passedOut ? 'Mark Passed Out' : 'Promote',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r: any = await feeApi('POST', '/promotion/promote', {
        fromSessionId: fromId, toSessionId: toId, fromClassId: fromClass,
        toClassId: passedOut ? null : toClass, toSectionId: passedOut ? null : (toSection || null),
        lastYearBalanceIn: balanceIn || 'OLD',
        students: picked.map((s) => ({ enrollmentId: s.enrollment_id, feeCategoryId: cat[s.enrollment_id] ? Number(cat[s.enrollment_id]) : null })),
      });
      toast(passedOut ? `${r.passedOut} student(s) marked Passed Out` : `${r.promoted} student(s) promoted to ${target}`);
      await load();
    } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      {!orderSet && (
        <Notice kind="warn">
          Class order is not set yet, so the next class cannot be suggested. <button type="button" className="underline font-medium" onClick={openOrder}>Set the class order</button> once, or choose the To class yourself.
        </Notice>
      )}
      <Panel title="Promote from → to">
        <div className="grid gap-4 lg:grid-cols-2">
          <fieldset className="grid gap-3 sm:grid-cols-3 rounded-xl border border-[#F0F1FA] p-3">
            <legend className="px-1 text-xs font-semibold text-slate-500">From</legend>
            <Field label="Academic year">
              <Select value={fromId} onChange={(e) => setFromId(e.target.value)}>
                {years.slice(0, -1).map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}
              </Select>
            </Field>
            <Field label="Class">
              <Select value={fromClass} onChange={(e) => pickFromClass(e.target.value)}>
                <option value="">Select class</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Section">
              <Select value={fromSection} onChange={(e) => { setFromSection(e.target.value); setRows(null); }} disabled={!fc}>
                <option value="">All sections</option>
                {fc?.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
          </fieldset>
          <fieldset className="grid gap-3 sm:grid-cols-3 rounded-xl border border-[#F0F1FA] p-3">
            <legend className="px-1 text-xs font-semibold text-slate-500">To</legend>
            <Field label="Academic year">
              <Select value={toId} onChange={(e) => setToId(e.target.value)}>
                {years.filter((y) => fromYear && y.start_date > fromYear.start_date).map((y) => <option key={y.id} value={y.id}>{y.label}{y.is_current ? ' (current)' : ''}</option>)}
              </Select>
            </Field>
            <Field label="Class">
              <Select value={toClass} onChange={(e) => { setToClass(e.target.value); setToSection(''); }}>
                <option value="">Select class</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                <option value={PASSED_OUT}>Passed Out (leaving school)</option>
              </Select>
            </Field>
            <Field label="Section">
              <Select value={toSection} onChange={(e) => setToSection(e.target.value)} disabled={!tc}>
                <option value="">No section</option>
                {tc?.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
          </fieldset>
        </div>

        {!passedOut && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
            <div className="text-sm font-semibold text-slate-800">Last year balance will be collected in</div>
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              {([['OLD', fromYear?.label ?? 'From year', 'Balance stays and is collected in the previous year.'],
                 ['NEW', toYear?.label ?? 'To year', 'Shown and collected in the new year as Last Year Balance. Receipt in the new year series.']] as const).map(([v, l, hint]) => (
                <label key={v} className="flex items-start gap-2 cursor-pointer max-w-sm">
                  <input type="radio" name="balance-in" className="mt-1" checked={balanceIn === v} onChange={() => setBalanceIn(v)} />
                  <span><b>{l}</b><span className="block text-xs text-slate-500">{hint}</span></span>
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">The balance shows in both years and is counted only once. This is chosen once per promotion.</p>
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <Btn kind="primary" disabled={!fromClass || !toId} onClick={load}>Show students</Btn>
        </div>
      </Panel>

      {rows && (
        <Panel title={`Students of ${fc?.name ?? ''} (${fromYear?.label ?? ''})`} bodyClass="p-0" actions={
          <span className="text-sm text-slate-600">{picked.length} selected{pickedBalance > 0 && <> · balance {inr(pickedBalance)}</>}</span>
        }>
          {!rows.length ? <Empty>No students in this class for {fromYear?.label}. Add them to fees for that year first.</Empty> : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                  <th className="pl-4 py-2 w-8"><input type="checkbox" aria-label="Select all" checked={allOn}
                    onChange={(e) => setSel(Object.fromEntries(pickable.map((r) => [r.enrollment_id, e.target.checked])))} /></th>
                  <th className="px-3 py-2 font-medium">Adm. no</th>
                  <th className="px-3 py-2 font-medium">Student</th>
                  <th className="px-3 py-2 font-medium">Father</th>
                  <th className="px-3 py-2 font-medium">Section</th>
                  <th className="px-3 py-2 font-medium">Category {passedOut ? '' : '(new year)'}</th>
                  <th className="px-3 py-2 font-medium text-right">Balance</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const can = canPick(r);
                  return (
                    <tr key={r.enrollment_id} className={cx('border-b border-slate-100 last:border-0', !can && 'text-slate-400')}>
                      <td className="pl-4 py-1.5">{can && <input type="checkbox" aria-label={`Select ${r.name}`} checked={!!sel[r.enrollment_id]} onChange={(e) => setSel({ ...sel, [r.enrollment_id]: e.target.checked })} />}</td>
                      <td className="px-3 py-1.5 font-medium">{r.adm_no}</td>
                      <td className="px-3 py-1.5">{r.name}</td>
                      <td className="px-3 py-1.5 text-slate-600">{r.father_name}</td>
                      <td className="px-3 py-1.5">{r.section ?? ''}</td>
                      <td className="px-3 py-1">
                        {can && !passedOut ? (
                          <Select aria-label={`Category for ${r.name}`} className="py-1 min-w-36" value={cat[r.enrollment_id] ?? ''} onChange={(e) => setCat({ ...cat, [r.enrollment_id]: e.target.value })}>
                            <option value="">General</option>
                            {categories.filter((c) => c.name !== 'GENERAL').map((c) => <option key={c.id} value={c.id}>{title(c.name)}</option>)}
                          </Select>
                        ) : title(r.category)}
                      </td>
                      <td className={cx('px-3 py-1.5 text-right tabular-nums', can && Number(r.balance) > 0 && 'text-red-700 font-medium')}>{Number(r.balance) ? inr(r.balance) : ''}</td>
                      <td className="px-4 py-1.5">
                        {r.target_enrollment_id ? <Tag tone="ok">Already in {r.target_class}{r.target_section ? ` ${r.target_section}` : ''}</Tag>
                          : r.exit_status ? <Tag tone="bad">{title(r.exit_status.replace('_', ' '))}</Tag> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {rows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F0F1FA] px-4 py-3">
              <p className="text-xs text-slate-500">
                {needsBalanceChoice && !balanceIn ? 'Choose where the last year balance will be collected.' : 'Students already in the new year, or who have left (TC/Left/Passed Out), cannot be selected.'}
              </p>
              <Btn kind="primary" size="lg" disabled={!ready} onClick={promote}>
                {busy ? 'Saving…' : passedOut ? `Mark ${picked.length} Passed Out` : `Promote ${picked.length} student${picked.length === 1 ? '' : 's'}`}
              </Btn>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}

function canPick(r: Row) {
  return !r.target_enrollment_id && !r.exit_status;
}

function NotPromotedTab({ years, classes }: { years: Year[]; classes: Cls[] }) {
  const toast = useToast();
  const { fromId, toId, setFromId, setToId } = useYearPair(years);
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [rows, setRows] = useState<any[] | null>(null);
  const fromYear = years.find((y) => y.id === fromId);
  const toYear = years.find((y) => y.id === toId);
  const cls = classes.find((c) => c.id === classId);

  const load = useCallback(async () => {
    if (!fromId || !toId) return;
    try {
      const q = new URLSearchParams({ fromSessionId: fromId, toSessionId: toId, ...(classId ? { classId } : {}), ...(sectionId ? { sectionId } : {}) });
      setRows(await feeApi<any[]>('GET', `/promotion/not-promoted?${q}`));
    } catch (e: any) { setRows(null); toast(e.message, true); }
  }, [fromId, toId, classId, sectionId, toast]);

  useEffect(() => { load(); }, [load]);

  const status = (r: any) => r.exit_status ? title(String(r.exit_status).replace('_', ' ')) : 'Not promoted';
  const total = useMemo(() => (rows ?? []).reduce((a, r) => a + Number(r.balance), 0), [rows]);

  const exportCsv = () => {
    if (!rows?.length) return;
    const head = ['Adm. no', 'Student', 'Father', 'Phone', 'Class', 'Section', 'Category', 'Status', 'Balance'];
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [head.map(esc).join(','), ...rows.map((r) => [r.adm_no, r.name, r.father_name, r.phone, r.class_name, r.section, title(r.category), status(r), Number(r.balance)].map(esc).join(','))];
    const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = `not-promoted-${fromYear?.label ?? ''}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <Panel className="no-print">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="From academic year">
            <Select value={fromId} onChange={(e) => setFromId(e.target.value)}>
              {years.slice(0, -1).map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}
            </Select>
          </Field>
          <Field label="To academic year">
            <Select value={toId} onChange={(e) => setToId(e.target.value)}>
              {years.filter((y) => fromYear && y.start_date > fromYear.start_date).map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}
            </Select>
          </Field>
          <Field label="Class">
            <Select value={classId} onChange={(e) => { setClassId(e.target.value); setSectionId(''); }}>
              <option value="">All classes</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Section">
            <Select value={sectionId} onChange={(e) => setSectionId(e.target.value)} disabled={!cls}>
              <option value="">All sections</option>
              {cls?.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
        </div>
      </Panel>

      <Panel title={`Not promoted from ${fromYear?.label ?? ''} to ${toYear?.label ?? ''}`} bodyClass="p-0" actions={
        <div className="no-print flex gap-2">
          <Btn size="sm" onClick={() => window.print()} disabled={!rows?.length}><Printer size={13} className="inline -mt-0.5 mr-1" aria-hidden="true" />Print</Btn>
          <Btn size="sm" onClick={exportCsv} disabled={!rows?.length}><Download size={13} className="inline -mt-0.5 mr-1" aria-hidden="true" />Excel</Btn>
        </div>
      }>
        {!rows ? <Empty>Loading…</Empty> : !rows.length ? <Empty>All students have been promoted.</Empty> : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                <th className="px-4 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">Adm. no</th>
                <th className="px-3 py-2 font-medium">Student</th>
                <th className="px-3 py-2 font-medium">Father</th>
                <th className="px-3 py-2 font-medium">Phone</th>
                <th className="px-3 py-2 font-medium">Class</th>
                <th className="px-3 py-2 font-medium">Category</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium text-right">Balance</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.enrollment_id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-1.5 text-slate-500">{i + 1}</td>
                  <td className="px-3 py-1.5 font-medium">{r.adm_no}</td>
                  <td className="px-3 py-1.5">{r.name}</td>
                  <td className="px-3 py-1.5 text-slate-600">{r.father_name}</td>
                  <td className="px-3 py-1.5 text-slate-600">{r.phone}</td>
                  <td className="px-3 py-1.5">{r.class_name}{r.section ? ` ${r.section}` : ''}</td>
                  <td className="px-3 py-1.5">{title(r.category)}</td>
                  <td className="px-3 py-1.5"><Tag tone={r.exit_status ? 'bad' : 'hold'}>{status(r)}</Tag></td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{Number(r.balance) ? inr(r.balance) : ''}</td>
                </tr>
              ))}
              <tr className="font-semibold border-t border-slate-200">
                <td className="px-4 py-2" colSpan={8}>{rows.length} student{rows.length === 1 ? '' : 's'}</td>
                <td className="px-4 py-2 text-right tabular-nums">{inr(total)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}

function ClassOrderTab({ classes, onSaved }: { classes: Cls[]; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const [list, setList] = useState<Cls[]>(classes);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setList(classes); }, [classes]);

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    setList(next);
  };
  const save = async () => {
    setBusy(true);
    try { await feeApi('PUT', '/promotion/class-order', { classIds: list.map((c) => c.id) }); await onSaved(); }
    catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };

  return (
    <Panel title="Class order" actions={<Btn kind="primary" onClick={save} disabled={busy || !list.length}>{busy ? 'Saving…' : 'Save order'}</Btn>}>
      <p className="text-sm text-slate-500 mb-3">Arrange classes from the lowest to the highest. Students of a class are promoted to the class below it; the last class is promoted as Passed Out. This order is also used in class lists and fee reports.</p>
      {!list.length ? <Empty>No classes yet.</Empty> : (
        <ol className="max-w-md divide-y divide-slate-100 rounded-xl border border-[#F0F1FA]">
          {list.map((c, i) => (
            <li key={c.id} className="flex items-center gap-3 px-3 py-2">
              <span className="w-6 text-right text-xs text-slate-400 tabular-nums">{i + 1}</span>
              <span className="flex-1 text-sm font-medium text-slate-800">{c.name}</span>
              <span className="text-xs text-slate-400">{i < list.length - 1 ? `→ ${list[i + 1].name}` : '→ Passed Out'}</span>
              <button type="button" aria-label={`Move ${c.name} up`} disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowUp size={15} /></button>
              <button type="button" aria-label={`Move ${c.name} down`} disabled={i === list.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowDown size={15} /></button>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
