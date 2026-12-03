'use client';

/**
 * Fee collection counter: find a student, see the ledger, build the bill
 * (amount or chosen items, late fee and waiver), take one or more payment
 * modes and issue the receipt.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Search, Printer } from 'lucide-react';
import { feeApi, inr, fmtDate, todayISO, title, paise, fromPaise, PAYMENT_MODES, modeLabel } from '@/lib/feeApi';
import { useFees } from '@/components/fees/FeeContext';
import { Btn, Empty, Field, Input, Notice, PageHeader, Panel, Select, Tag, cx, useDialog, useToast } from '@/components/fees/ui';
import { StudentActions } from '@/components/fees/StudentActions';
import type { Due, Ledger } from '@/components/fees/types';

interface Plan { receiptDate: string; items: { dueId: number; amount: number; headCode: string; periodCode: string | null }[]; fineLines: { periodId: number; periodCode: string; daysLate: number; amount: number }[]; feeTotal: number; fineTotal: number; waiver: number; payable: number }
interface PayLine { key: number; mode: string; amount: string; ref: string; bankId: string }

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export default function FeeCounterPage() {
  const { setup, yearId, year, periods } = useFees();
  const [enrollmentId, setEnrollmentId] = useState<number | null>(null);

  useEffect(() => { setEnrollmentId(null); }, [yearId]);

  if (!setup) return <PageHeader title="Fee Collection" />;
  if (!setup.years.length) {
    return (<><PageHeader title="Fee Collection" /><Notice kind="warn">No academic year exists yet. Add one under School Contact &amp; Settings, then set up billing months in Fee Setup.</Notice></>);
  }
  if (year && !periods.length && year.periods === 0) {
    return (<><PageHeader title="Fee Collection" /><Notice kind="warn">Billing months are not set up for {year.label}. <Link className="underline" href="/fees/setup">Open Fee Setup</Link> to add them and the fee structure.</Notice></>);
  }
  return (
    <>
      <PageHeader title="Fee Collection" sub="Search a student by admission number, name, father's name or phone." />
      <TodayStrip />
      <StudentFinder onPick={setEnrollmentId} />
      {enrollmentId && <StudentCounter key={enrollmentId} enrollmentId={enrollmentId} />}
    </>
  );
}

function TodayStrip() {
  const { yearId, shift } = useFees();
  const [d, setD] = useState<any>(null);
  useEffect(() => {
    if (!yearId) return;
    feeApi('GET', `/reports/dashboard?sessionId=${yearId}`).then(setD).catch(() => setD(null));
  }, [yearId, shift?.receipts]);
  if (!d) return null;
  const items: [string, string, string?][] = [
    ['Collected today', inr(d.today.amount), `${d.today.receipts} receipt${d.today.receipts === 1 ? '' : 's'}`],
    ['This month', inr(d.month.amount), `${d.month.receipts} receipts`],
    ['Overdue', inr(d.overdue.amount), `${d.overdue.students} students`],
    ['Cheques to clear', String(d.pendingCheques.n), inr(d.pendingCheques.amount)],
  ];
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
      {items.map(([k, v, s]) => (
        <div key={k} className="bg-white border border-slate-200 rounded-lg px-4 py-3">
          <div className="text-xs text-slate-500">{k}</div>
          <div className="text-lg font-semibold text-slate-900 tabular-nums">{v}</div>
          {s && <div className="text-xs text-slate-500">{s}</div>}
        </div>
      ))}
    </div>
  );
}

function StudentFinder({ onPick }: { onPick: (id: number) => void }) {
  const { yearId, year } = useFees();
  const toast = useToast();
  const ask = useDialog();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 250);
  const [rows, setRows] = useState<any[] | null>(null);
  const seq = useRef(0);

  const search = useCallback(async (term: string) => {
    if (!term.trim() || !yearId) { setRows(null); return [] as any[]; }
    const n = ++seq.current;
    const r = await feeApi<any[]>('GET', `/students?q=${encodeURIComponent(term.trim())}&sessionId=${yearId}&limit=12`);
    if (n === seq.current) setRows(r);
    return r;
  }, [yearId]);

  useEffect(() => { search(dq).catch((e) => toast(e.message, true)); }, [dq, search, toast]);

  const pick = async (r: any) => {
    if (r.enrollment_id) { onPick(r.enrollment_id); setQ(''); setRows(null); return; }
    if (!r.current_class_id) { toast('This student has no class in the Student Directory. Assign a class there first.', true); return; }
    const ok = await ask({ heading: 'Add student to fees', text: `${r.name} (${r.adm_no}) has no fee record for ${year?.label}. Add them in ${r.class_name}${r.section ? ' ' + r.section : ''} and generate their fees?`, confirm: 'Add to fees' });
    if (!ok) return;
    try {
      const res: any = await feeApi('PUT', `/students/${r.id}/enrollment`, { sessionId: yearId, classId: r.current_class_id, sectionId: r.current_section_id ?? null });
      onPick(res.enrollment.id); setQ(''); setRows(null);
    } catch (e: any) { toast(e.message, true); }
  };

  return (
    <Panel className="mb-4" bodyClass="p-3">
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <label htmlFor="fee-q" className="sr-only">Find a student</label>
        <Input id="fee-q" autoFocus autoComplete="off" className="pl-9 py-2 text-base" placeholder="Admission number, student name, father's name or phone"
          value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={async (e) => { if (e.key === 'Enter') { const r = await search(q); if (r.length === 1) pick(r[0]); } }} />
      </div>
      {rows && (
        rows.length ? (
          <div className="overflow-x-auto mt-2">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                <th className="px-3 py-2 font-medium">Adm. no</th><th className="px-3 py-2 font-medium">Student</th><th className="px-3 py-2 font-medium">Father</th>
                <th className="px-3 py-2 font-medium">Class</th><th className="px-3 py-2 font-medium">Category</th><th className="px-3 py-2 font-medium text-right">Outstanding</th>
              </tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} tabIndex={0} onClick={() => pick(r)} onKeyDown={(e) => { if (e.key === 'Enter') pick(r); }}
                    className="border-b border-slate-100 last:border-0 cursor-pointer hover:bg-indigo-50 focus:bg-indigo-50 focus:outline-none">
                    <td className="px-3 py-2 font-medium">{r.adm_no}</td>
                    <td className="px-3 py-2">{r.name}{!r.is_active && <> <Tag tone="bad">Inactive</Tag></>}{r.exit_status && <> <Tag tone="bad">{title(r.exit_status)}</Tag></>}</td>
                    <td className="px-3 py-2 text-slate-600">{r.father_name}</td>
                    <td className="px-3 py-2">{r.class_name}{r.section ? ` ${r.section}` : ''}</td>
                    <td className="px-3 py-2 text-slate-600">{r.enrollment_id ? title(r.category) : <span className="text-amber-700">Not added to fees</span>}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.enrollment_id ? inr(r.balance) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No student matches “{q}”.</Empty>
      )}
    </Panel>
  );
}

function StudentCounter({ enrollmentId }: { enrollmentId: number }) {
  const toast = useToast();
  const [L, setL] = useState<Ledger | null>(null);
  const load = useCallback(async () => {
    try { setL(await feeApi<Ledger>('GET', `/ledger/${enrollmentId}`)); } catch (e: any) { toast(e.message, true); }
  }, [enrollmentId, toast]);
  useEffect(() => { load(); }, [load]);

  const [mode, setMode] = useState<'AUTO' | 'ITEMS'>('AUTO');
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [showSettled, setShowSettled] = useState(false);
  const ask = useDialog();
  const alerted = useRef(false);

  // Last Year Balance popup, once when the student is opened
  useEffect(() => {
    const ly = L?.lastYear;
    if (!L || alerted.current || !ly || ly.total <= 0) return;
    alerted.current = true;
    ask({
      heading: 'Last Year Balance',
      text: (
        <div className="space-y-2">
          <p><b>{L.student.name}</b> ({L.student.adm_no}) has an unpaid balance of <b className="text-red-700">{inr(ly.total, 2)}</b> from previous years.</p>
          <ul className="text-sm">
            {ly.years.map((y) => (
              <li key={y.enrollmentId}>{y.sessionName}: <b>{inr(y.balance, 2)}</b> — {y.collectHere ? 'collect here, shown as Last Year Balance' : `collect in ${y.sessionName} (switch the academic year at the top)`}</li>
            ))}
          </ul>
        </div>
      ),
      confirm: 'OK', cancel: null,
    });
  }, [L, ask]);

  if (!L) return <Panel><Empty>Loading…</Empty></Panel>;
  const st = L.student, t = L.totals;
  return (
    <>
      <section className="bg-white border border-slate-200 rounded-lg px-4 py-3 mb-4 grid gap-3 md:grid-cols-[1.6fr_1fr_1fr_1fr] items-center">
        <div>
          <div className="text-lg font-semibold text-slate-900">{st.name}</div>
          <div className="text-sm text-slate-600">
            Adm. no {st.adm_no} · {st.class_name}{st.section ? ` ${st.section}` : ''}
            {st.category && st.category !== 'GENERAL' && <> · {title(st.category)}</>}
            {st.is_new_admission && <> · New admission</>}
          </div>
          <div className="text-sm text-slate-500">{st.father_name && <>Father: {st.father_name}</>}{st.phone && <> · {st.phone}</>}</div>
          {st.exit_status && <div className="mt-1"><Tag tone="bad">{title(st.exit_status)} from {st.exit_period}</Tag></div>}
        </div>
        <Figure label="Fee for the year" value={inr(t.net)} sub={t.concession ? `after ${inr(t.concession)} concession` : undefined} />
        <Figure label="Paid" value={inr(t.paid)} tone="ok" />
        <Figure label="Outstanding" value={inr(t.balance + (t.carriedForward ?? 0))} tone={t.balance + (t.carriedForward ?? 0) > 0 ? 'due' : 'ok'}
          sub={(t.lastYearBalance ?? 0) > 0 ? `includes ${inr(t.lastYearBalance)} Last Year Balance`
            : (t.carriedForward ?? 0) > 0 ? `${inr(t.carriedForward)} to be collected in ${L.carriedTo?.session_name ?? 'next year'}` : undefined} />
      </section>

      {(L.lastYear?.total ?? 0) > (L.lastYear?.collectHere ?? 0) && (
        <div className="mb-4"><Notice kind="warn">
          Last Year Balance of {inr((L.lastYear!.total) - (L.lastYear!.collectHere))} is collected in {L.lastYear!.years.filter((y) => !y.collectHere).map((y) => y.sessionName).join(', ')}. Switch the academic year at the top to collect it.
        </Notice></div>
      )}
      {L.carriedTo && (t.carriedForward ?? 0) > 0 && (
        <div className="mb-4"><Notice kind="warn">
          Balance of {inr(t.carriedForward)} from this year is collected in {L.carriedTo.session_name} as Last Year Balance. It is shown here but cannot be collected in this year.
        </Notice></div>
      )}

      <StudentActions ledger={L} onChanged={load} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-start">
        <Panel title="Fee ledger" actions={
          <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={showSettled} onChange={(e) => setShowSettled(e.target.checked)} /> Show paid items</label>
        } bodyClass="p-0">
          <LedgerTable L={L} picking={mode === 'ITEMS'} picked={picked} setPicked={setPicked} showSettled={showSettled} onChanged={load} />
        </Panel>
        <div className="space-y-4">
          <CollectPanel L={L} mode={mode} setMode={(m) => { setMode(m); setPicked({}); }} picked={picked} onIssued={async () => { setPicked({}); await load(); }} />
          <ReceiptList L={L} onChanged={load} />
        </div>
      </div>
    </>
  );
}

function Figure({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'ok' | 'due' }) {
  return (
    <div>
      <div className="text-xs text-slate-500">{label}</div>
      <div className={cx('text-xl font-semibold tabular-nums', tone === 'ok' ? 'text-emerald-700' : tone === 'due' ? 'text-red-700' : 'text-slate-900')}>{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

function LedgerTable({ L, picking, picked, setPicked, showSettled, onChanged }: {
  L: Ledger; picking: boolean; picked: Record<number, string>; setPicked: (p: Record<number, string>) => void; showSettled: boolean; onChanged: () => void;
}) {
  const { periods, setup } = useFees();
  const ask = useDialog();
  const toast = useToast();
  const rows = L.dues.filter((d) => showSettled || Number(d.balance) > 0);
  const refundable = new Set((setup?.heads ?? []).filter((h) => h.is_refundable).map((h) => h.id));
  const cols = picking ? 7 : 6;

  const toggle = (d: Due, on: boolean) => {
    const next = { ...picked };
    if (on) next[d.due_id] = String(Number(d.balance)); else delete next[d.due_id];
    setPicked(next);
  };
  // All Last Year Balance items of a year sit under one heading
  const groupKey = (d: Due) => (d.last_year ? `LY:${d.due_session_name}` : d.period_code ?? 'OTHER');
  // This year's due whose balance moved to next year: shown, not collected here
  const movedOut = (d: Due) => !!d.is_carried && !d.last_year;
  const pickMonth = (code: string) => {
    const next = { ...picked };
    for (const d of L.dues) if (groupKey(d) === code && Number(d.balance) > 0 && !movedOut(d)) next[d.due_id] = String(Number(d.balance));
    setPicked(next);
  };

  const removeCharge = async (d: Due) => {
    const v = await ask({ heading: `Remove ${d.head_name}`, text: `Remove this charge of ${inr(d.gross_amount)}?`, danger: true, confirm: 'Remove charge',
      fields: [{ name: 'reason', label: 'Reason', required: true }] });
    if (!v) return;
    try { await feeApi('POST', `/dues/${d.due_id}/void`, { reason: v.reason }); toast('Charge removed'); onChanged(); } catch (e: any) { toast(e.message, true); }
  };
  const refund = async (d: Due) => {
    const max = Number(d.paid) - Number(d.refunded);
    const v = await ask({ heading: `Refund ${d.head_name}`, text: `Up to ${inr(max, 2)} can be refunded.`, confirm: 'Record refund',
      fields: [
        { name: 'amount', label: 'Amount (₹)', type: 'number', value: String(max), required: true },
        { name: 'mode', label: 'Paid back by', type: 'select', value: 'CASH', options: [['CASH', 'Cash'], ['CHEQUE', 'Cheque'], ['NEFT', 'Bank transfer'], ['UPI', 'UPI']] },
        { name: 'ref', label: 'Reference no. (not needed for cash)' },
        { name: 'reason', label: 'Reason', required: true },
      ] });
    if (!v) return;
    try {
      await feeApi('POST', '/refunds', { dueId: d.due_id, amount: Number(v.amount), mode: v.mode, referenceNo: v.ref || undefined, reason: v.reason });
      toast('Refund recorded'); onChanged();
    } catch (e: any) { toast(e.message, true); }
  };

  let last: string | null = null;
  const body: React.ReactNode[] = [];
  if (!rows.length) {
    body.push(<tr key="empty"><td colSpan={cols} className="px-4 py-6 text-center text-sm text-slate-500">{showSettled ? 'No fee items for this year.' : 'Nothing outstanding. All fees for this year are paid.'}</td></tr>);
  }
  for (const d of rows) {
    const key = groupKey(d);
    if (key !== last) {
      const p = d.last_year ? undefined : periods.find((x) => x.code === d.period_code);
      body.push(
        <tr key={`m-${key}`} className={cx('border-y', d.last_year ? 'bg-amber-50 border-amber-100' : 'bg-slate-50 border-slate-100')}>
          <th colSpan={cols} className="px-4 py-1.5 text-left text-xs font-semibold text-slate-700">
            {d.last_year ? <span className="text-amber-800">Last Year Balance ({d.due_session_name})</span> : <>
              {p ? p.name : 'Other charges'}{d.due_date && <span className="ml-2 font-normal text-slate-500">due {fmtDate(p?.due_date ?? d.due_date)}</span>}
            </>}
            {picking && <button type="button" className="ml-3 font-normal text-indigo-600 hover:underline" onClick={() => pickMonth(key)}>{d.last_year ? 'Select all' : 'Select month'}</button>}
          </th>
        </tr>,
      );
      last = key;
    }
    const open = Number(d.balance) > 0 && !movedOut(d);
    const on = picked[d.due_id] !== undefined;
    const canRefund = refundable.has(d.head_id) && Number(d.paid) - Number(d.refunded) > 0;
    body.push(
      <tr key={d.due_id} className={cx('border-b border-slate-100 last:border-0', Number(d.balance) <= 0 && 'text-slate-400')}>
        {picking && <td className="pl-4 w-6">{open && <input type="checkbox" checked={on} onChange={(e) => toggle(d, e.target.checked)} aria-label={`Select ${d.head_name}`} />}</td>}
        <td className="px-4 py-1.5">
          {d.head_name}{d.last_year && d.period_code && <span className="text-slate-500"> · {title(d.period_code)}</span>}
          {d.source === 'FINE' && <> <Tag tone="hold">Late fee</Tag></>}
          {d.source === 'BOUNCE' && <> <Tag tone="bad">Cheque return</Tag></>}
          {d.source === 'MANUAL' && <> <Tag>Added</Tag></>}
          {movedOut(d) && Number(d.balance) > 0 && <> <Tag tone="hold">Collect in {d.collect_session_name}</Tag></>}
          {Number(d.refunded) > 0 && <> <Tag tone="info">Refunded {inr(d.refunded)}</Tag></>}
          {['MANUAL', 'BOUNCE'].includes(d.source) && Number(d.paid) === 0 && <button type="button" className="ml-2 text-xs text-red-600 hover:underline" onClick={() => removeCharge(d)}>Remove</button>}
          {canRefund && <button type="button" className="ml-2 text-xs text-indigo-600 hover:underline" onClick={() => refund(d)}>Refund</button>}
        </td>
        <td className="px-2 py-1.5 text-right tabular-nums">{inr(d.gross_amount)}</td>
        <td className="px-2 py-1.5 text-right tabular-nums">{Number(d.concession) ? inr(d.concession) : ''}</td>
        <td className="px-2 py-1.5 text-right tabular-nums">{Number(d.paid) ? inr(d.paid) : ''}</td>
        <td className="px-4 py-1.5 text-right tabular-nums">{Number(d.balance) > 0 ? <span className={cx('font-medium', open ? 'text-slate-900' : 'text-slate-500')}>{inr(d.balance)}</span> : <Tag tone="ok">Paid</Tag>}</td>
        {picking && (
          <td className="pr-4 py-1 w-28">
            {open && on && <Input type="number" inputMode="decimal" min={0} step="0.01" max={Number(d.balance)} value={picked[d.due_id]}
              aria-label={`Amount for ${d.head_name}`} className="text-right py-1"
              onChange={(e) => { let v = e.target.value; if (Number(v) > Number(d.balance)) v = String(Number(d.balance)); setPicked({ ...picked, [d.due_id]: v }); }} />}
          </td>
        )}
      </tr>,
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-slate-500 border-b border-slate-200">
            {picking && <th className="pl-4"><span className="sr-only">Select</span></th>}
            <th className="px-4 py-2 text-left font-medium">Fee head</th>
            <th className="px-2 py-2 text-right font-medium">Fee</th>
            <th className="px-2 py-2 text-right font-medium">Concession</th>
            <th className="px-2 py-2 text-right font-medium">Paid</th>
            <th className="px-4 py-2 text-right font-medium">Outstanding</th>
            {picking && <th className="pr-4 py-2 text-right font-medium">Collect now</th>}
          </tr>
        </thead>
        <tbody>{body}</tbody>
      </table>
    </div>
  );
}

let lineKey = 1;
function CollectPanel({ L, mode, setMode, picked, onIssued }: { L: Ledger; mode: 'AUTO' | 'ITEMS'; setMode: (m: 'AUTO' | 'ITEMS') => void; picked: Record<number, string>; onIssued: () => Promise<void> }) {
  const { periods, setup, refreshShift } = useFees();
  const toast = useToast();
  const ask = useDialog();
  const [amount, setAmount] = useState('');
  const [upto, setUpto] = useState('');
  const [rDate, setRDate] = useState(todayISO());
  const [waiveOpen, setWaiveOpen] = useState(false);
  const [waive, setWaive] = useState('');
  const [waiveReason, setWaiveReason] = useState('');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [planErr, setPlanErr] = useState<string | null>(null);
  const [lines, setLines] = useState<PayLine[]>([{ key: lineKey++, mode: 'CASH', amount: '', ref: '', bankId: '' }]);
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const allocation = useMemo(() => {
    if (mode === 'ITEMS') {
      const items = Object.entries(picked).map(([id, a]) => ({ dueId: Number(id), amount: Number(a) })).filter((i) => i.amount > 0);
      return items.length ? { mode: 'ITEMS' as const, items } : null;
    }
    const a = Number(amount);
    return a > 0 ? { mode: 'AUTO' as const, amount: a, ...(upto ? { uptoPeriodId: Number(upto) } : {}) } : null;
  }, [mode, picked, amount, upto]);

  const waiver = Number(waive) > 0 ? { amount: Number(waive), reason: waiveReason.trim() || 'pending' } : undefined;
  const planKey = JSON.stringify({ allocation, waiver: waiver?.amount ?? 0, rDate });
  const dKey = useDebounced(planKey, 300);

  useEffect(() => {
    const { allocation: alloc } = JSON.parse(dKey);
    setPlan(null); setPlanErr(null);
    if (!alloc) return;
    const n = ++seq.current;
    feeApi<Plan>('POST', '/collect/preview', { enrollmentId: L.student.enrollment_id, allocation: alloc, receiptDate: rDate, ...(waiver ? { fineWaiver: waiver } : {}) })
      .then((p) => {
        if (n !== seq.current) return;
        setPlan(p);
        if (p.fineTotal === 0) { setWaive(''); setWaiveOpen(false); }
        // a single payment line follows the payable amount
        setLines((ls) => (ls.length === 1 ? [{ ...ls[0], amount: String(p.payable) }] : ls));
      })
      .catch((e) => { if (n === seq.current) setPlanErr(e.message); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dKey]);

  const payable = plan ? paise(plan.payable) : 0;
  const got = lines.reduce((a, l) => a + paise(l.amount), 0);
  const left = payable - got;
  const missingRef = lines.find((l) => paise(l.amount) > 0 && ((['CHEQUE', 'DD'].includes(l.mode) && (!l.ref.trim() || !l.bankId)) || (['UPI', 'CARD', 'NEFT'].includes(l.mode) && !l.ref.trim())));
  const needReason = Number(waive) > 0 && !waiveReason.trim();
  const canIssue = !!plan && payable > 0 && left === 0 && !missingRef && !needReason && !busy;

  const setLine = (k: number, patch: Partial<PayLine>) => setLines((ls) => ls.map((l) => {
    if (l.key !== k) return l;
    const n = { ...l, ...patch };
    if (patch.amount !== undefined) {
      const cap = payable - ls.filter((x) => x.key !== k).reduce((a, x) => a + paise(x.amount), 0);
      if (paise(n.amount) > cap) n.amount = cap > 0 ? String(fromPaise(cap)) : '0';
    }
    return n;
  }));

  const issue = async () => {
    if (!plan || !allocation) return;
    const ok = await ask({ heading: 'Issue receipt', text: <>Collect <b>{inr(plan.payable, 2)}</b> from {L.student.name} ({L.student.adm_no})?</>, confirm: 'Issue receipt' });
    if (!ok) return;
    setBusy(true);
    try {
      const payments = lines.filter((l) => paise(l.amount) > 0).map((l) => ({
        mode: l.mode, amount: Number(l.amount),
        ...(l.ref.trim() ? { instrumentNo: l.ref.trim() } : {}),
        ...(l.bankId ? { bankId: Number(l.bankId) } : {}),
        ...(['CHEQUE', 'DD'].includes(l.mode) ? { instrumentDate: rDate } : {}),
      }));
      const r: any = await feeApi('POST', '/collect', {
        enrollmentId: L.student.enrollment_id, allocation, payments, receiptDate: rDate,
        ...(Number(waive) > 0 ? { fineWaiver: { amount: Number(waive), reason: waiveReason.trim() } } : {}),
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
      });
      toast(`Receipt ${r.receipt_code} issued`);
      window.open(`/fee-receipt?id=${r.id}`, '_blank', 'noopener');
      setAmount(''); setUpto(''); setWaive(''); setWaiveReason(''); setWaiveOpen(false); setRemarks('');
      setLines([{ key: lineKey++, mode: 'CASH', amount: '', ref: '', bankId: '' }]);
      await refreshShift();
      await onIssued();
    } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };

  const payLink = async () => {
    if (!allocation) { toast('Enter an amount or choose fee items first.', true); return; }
    try {
      const o: any = await feeApi('POST', '/online/orders', { enrollmentId: L.student.enrollment_id, allocation });
      const link = `${window.location.origin}${o.payPath}`;
      await ask({ heading: 'Payment link created', text: `Share this link with the parent. It collects ${inr(o.amount, 2)} and works for 7 days.`, confirm: 'Done', cancel: null,
        fields: [{ name: 'link', label: 'Link', value: link, readOnly: true }] });
    } catch (e: any) { toast(e.message, true); }
  };

  const headName = (code: string) => setup?.heads.find((h) => h.code === code)?.name ?? title(code);
  const billLines = useMemo(() => {
    if (!plan) return [];
    const m = new Map<string, { months: string[]; amount: number }>();
    const lastYear = new Map(L.dues.filter((d) => d.last_year).map((d) => [d.due_id, d.due_session_name]));
    for (const i of plan.items) {
      const ly = lastYear.get(i.dueId);
      const k = ly ? `Last Year Balance (${ly}) - ${headName(i.headCode)}` : headName(i.headCode);
      const e = m.get(k) ?? { months: [], amount: 0 };
      if (i.periodCode) e.months.push(title(i.periodCode));
      e.amount += paise(i.amount); m.set(k, e);
    }
    return [...m];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan]);

  const outstanding = L.totals.balance;
  return (
    <Panel title="Collect payment">
      {outstanding <= 0 ? <Empty>No fees are outstanding.</Empty> : (
        <div className="space-y-4">
          <div className="inline-flex rounded-md border border-slate-300 p-0.5" role="group" aria-label="How to apply the payment">
            {([['AUTO', 'Enter amount'], ['ITEMS', 'Choose fee items']] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}
                className={cx('px-3 py-1 text-sm rounded', mode === k ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100')}>{l}</button>
            ))}
          </div>

          {mode === 'AUTO' ? (
            <div className="grid grid-cols-[1fr_auto] gap-3">
              <Field label="Amount received for fees (₹)" hint="Applied to the oldest dues first.">
                <Input type="number" inputMode="decimal" min={1} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={`Up to ${inr(outstanding)}`} />
              </Field>
              <Field label="Apply up to">
                <Select value={upto} onChange={(e) => setUpto(e.target.value)} className="w-36">
                  <option value="">Any month</option>
                  {periods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </Field>
              <Btn kind="link" className="justify-self-start" onClick={() => setAmount(String(outstanding))}>Full outstanding {inr(outstanding)}</Btn>
            </div>
          ) : (
            <p className="text-sm text-slate-500">Tick the items in the ledger. Lower the amount on any item for a part payment.</p>
          )}

          <Field label="Receipt date" className="w-44">
            <Input type="date" value={rDate} max={todayISO()} onChange={(e) => setRDate(e.target.value || todayISO())} />
          </Field>

          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
            {planErr ? <Notice kind="error">{planErr}</Notice> : !allocation ? (
              <p className="text-sm text-slate-500">{mode === 'AUTO' ? 'Enter the amount to see the bill.' : 'Select fee items to see the bill.'}</p>
            ) : !plan ? <p className="text-sm text-slate-500">Working out the bill…</p> : (
              <table className="w-full text-sm">
                <tbody>
                  {billLines.map(([h, e]) => (
                    <tr key={h}><td className="py-0.5">{h}{e.months.length > 0 && <span className="text-slate-500"> ({e.months.join(', ')})</span>}</td><td className="py-0.5 text-right tabular-nums">{inr(fromPaise(e.amount), 2)}</td></tr>
                  ))}
                  {plan.fineLines.map((f) => (
                    <tr key={f.periodId} className="text-amber-800"><td className="py-0.5">Late fee, {title(f.periodCode)} <span className="text-amber-700/80">({f.daysLate} days late)</span></td><td className="py-0.5 text-right tabular-nums">{inr(f.amount, 2)}</td></tr>
                  ))}
                  {plan.waiver > 0 && <tr className="text-emerald-800"><td className="py-0.5">Late fee waived</td><td className="py-0.5 text-right tabular-nums">−{inr(plan.waiver, 2)}</td></tr>}
                  <tr className="border-t border-slate-300 font-semibold"><td className="pt-1.5">Amount payable</td><td className="pt-1.5 text-right tabular-nums text-base">{inr(plan.payable, 2)}</td></tr>
                </tbody>
              </table>
            )}
          </div>

          {plan && plan.fineTotal > 0 && (
            waiveOpen ? (
              <div className="grid grid-cols-[8rem_1fr] gap-3">
                <Field label="Waive (₹)"><Input type="number" min={0} step="0.01" max={plan.fineTotal} value={waive}
                  onChange={(e) => setWaive(Number(e.target.value) > plan.fineTotal ? String(plan.fineTotal) : e.target.value)} /></Field>
                <Field label="Reason for waiver"><Input value={waiveReason} onChange={(e) => setWaiveReason(e.target.value)} placeholder="Required" /></Field>
              </div>
            ) : <Btn kind="link" onClick={() => setWaiveOpen(true)}>Waive late fee</Btn>
          )}

          <div>
            <div className="text-xs font-medium text-slate-600 mb-1.5">Payment received</div>
            <div className="space-y-2">
              {lines.map((l) => (
                <div key={l.key} className="grid grid-cols-[8.5rem_7rem_1fr_auto] gap-2 items-center">
                  <Select aria-label="Payment mode" value={l.mode} onChange={(e) => setLine(l.key, { mode: e.target.value })}>
                    {PAYMENT_MODES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </Select>
                  <Input aria-label="Amount" type="number" inputMode="decimal" min={0} step="0.01" className="text-right" value={l.amount} onChange={(e) => setLine(l.key, { amount: e.target.value })} />
                  {l.mode === 'CASH' ? <span /> : ['CHEQUE', 'DD'].includes(l.mode) ? (
                    <div className="grid grid-cols-2 gap-2">
                      <Input aria-label="Instrument number" placeholder={l.mode === 'DD' ? 'DD number' : 'Cheque number'} value={l.ref} onChange={(e) => setLine(l.key, { ref: e.target.value })} />
                      <Select aria-label="Bank" value={l.bankId} onChange={(e) => setLine(l.key, { bankId: e.target.value })}>
                        <option value="">Bank</option>
                        {(setup?.banks ?? []).map((b) => <option key={b.id} value={b.id}>{title(b.name)}</option>)}
                      </Select>
                    </div>
                  ) : (
                    <Input aria-label="Reference" placeholder={l.mode === 'UPI' ? 'UPI reference' : l.mode === 'CARD' ? 'Card slip number' : 'UTR number'} value={l.ref} onChange={(e) => setLine(l.key, { ref: e.target.value })} />
                  )}
                  <button type="button" aria-label="Remove payment line" disabled={lines.length === 1} className="text-slate-400 hover:text-red-600 disabled:opacity-30 px-1"
                    onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>×</button>
                </div>
              ))}
            </div>
            <Btn kind="link" className="mt-2" disabled={!plan || left <= 0}
              onClick={() => setLines((ls) => [...ls, { key: lineKey++, mode: 'UPI', amount: left > 0 ? String(fromPaise(left)) : '', ref: '', bankId: '' }])}>
              Add another payment mode
            </Btn>
            {(setup?.banks.length ?? 0) === 0 && lines.some((l) => ['CHEQUE', 'DD'].includes(l.mode)) && (
              <p className="text-xs text-amber-700 mt-1">Add banks in Fee Setup to accept cheques.</p>
            )}
          </div>

          {plan && payable > 0 && (
            <div className="text-sm">
              <div className="h-1.5 rounded bg-slate-100 overflow-hidden"><div className={cx('h-full', left === 0 ? 'bg-emerald-500' : 'bg-indigo-500')} style={{ width: `${Math.min(100, (got / payable) * 100)}%` }} /></div>
              <div className="flex justify-between mt-1 text-slate-600">
                <span>Received {inr(fromPaise(got), 2)} of {inr(fromPaise(payable), 2)}</span>
                <span className={left === 0 ? 'text-emerald-700' : 'text-amber-700'}>{left === 0 ? 'Matches' : left > 0 ? `${inr(fromPaise(left), 2)} short` : `${inr(fromPaise(-left), 2)} extra`}</span>
              </div>
              {missingRef && <p className="text-xs text-slate-500 mt-1">{['CHEQUE', 'DD'].includes(missingRef.mode) ? 'Enter the instrument number and bank.' : 'Enter the payment reference.'}</p>}
              {needReason && <p className="text-xs text-slate-500 mt-1">Enter a reason for the late fee waiver.</p>}
            </div>
          )}

          <Field label="Remarks (printed on the receipt)"><Input maxLength={300} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>

          <div className="flex flex-wrap justify-between gap-2 pt-1">
            <Btn kind="primary" size="lg" disabled={!canIssue} onClick={issue}>{busy ? 'Issuing…' : 'Issue receipt'}</Btn>
            <Btn onClick={payLink} disabled={!allocation}>Send payment link</Btn>
          </div>
        </div>
      )}
    </Panel>
  );
}

function ReceiptList({ L, onChanged }: { L: Ledger; onChanged: () => void }) {
  const ask = useDialog();
  const toast = useToast();
  const cancel = async (r: any) => {
    const v = await ask({ heading: `Cancel receipt ${r.receipt_code}`, text: 'The fees on this receipt will show as outstanding again. This cannot be undone.', danger: true, confirm: 'Cancel receipt',
      fields: [{ name: 'reason', label: 'Reason for cancellation', type: 'textarea', required: true }] });
    if (!v) return;
    try { await feeApi('POST', `/receipts/${r.id}/cancel`, { reason: v.reason }); toast(`Receipt ${r.receipt_code} cancelled`); onChanged(); } catch (e: any) { toast(e.message, true); }
  };
  return (
    <Panel title="Receipts this year" bodyClass="p-0">
      {!L.receipts.length ? <Empty>No receipts yet.</Empty> : (
        <table className="w-full text-sm">
          <tbody>
            {L.receipts.map((r) => (
              <tr key={r.id} className="border-b border-slate-100 last:border-0">
                <td className="px-4 py-2">
                  <a href={`/fee-receipt?id=${r.id}`} target="_blank" rel="noopener" className="font-medium text-indigo-700 hover:underline inline-flex items-center gap-1">{r.receipt_code}<Printer size={12} aria-hidden="true" /></a>
                  <div className="text-xs text-slate-500">{fmtDate(r.receipt_date)} · {(r.payment || '').split(', ').map((p: string) => p.replace(/^(\w+)/, (m: string) => modeLabel(m))).join(', ')}</div>
                </td>
                <td className="px-2 py-2 text-right tabular-nums">{inr(r.total_amount)}</td>
                <td className="px-2 py-2">{r.status === 'CANCELLED' ? <Tag tone="bad">Cancelled</Tag> : r.status === 'BOUNCED' ? <Tag tone="bad">Cheque returned</Tag> : r.channel === 'ONLINE' ? <Tag tone="info">Online</Tag> : null}</td>
                <td className="px-4 py-2 text-right">{r.status === 'ACTIVE' && <Btn size="sm" kind="danger" onClick={() => cancel(r)}>Cancel</Btn>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
