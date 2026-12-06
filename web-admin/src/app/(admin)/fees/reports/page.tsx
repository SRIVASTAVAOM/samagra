'use client';

/** Fee reports with CSV download, defaulter reminders and data checks. */
import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { feeApi, downloadCsv, inr, todayISO, monthStartISO } from '@/lib/feeApi';
import { useFees } from '@/components/fees/FeeContext';
import { Btn, DataTable, Empty, Field, Input, Notice, PageHeader, Panel, Select, cx, useDialog, useToast } from '@/components/fees/ui';

type Kind = 'range' | 'year';
interface ReportDef { key: string; label: string; kind: Kind; about: string; money: string[]; labels?: Record<string, string>; byClass?: boolean; asOf?: boolean }
const HEALTH_CHECKS = [
  ['studentsNotEnrolled', 'Active students not in this session'],
  ['studentsWithoutDues', 'Students with a fee record but no fees'],
  ['overpaidDues', 'Fees paid more than the amount due'],
  ['receiptTotalMismatch', 'Receipts whose total does not match items or payments'],
  ['receiptNumberGaps', 'Missing receipt numbers'],
  ['overRefunded', 'Refunds more than the amount paid'],
] as const;
type HealthCheckKey = (typeof HEALTH_CHECKS)[number][0];
type HealthCheckData = Record<HealthCheckKey, Record<string, unknown>[]>;

function isHealthCheckData(value: unknown): value is HealthCheckData {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return HEALTH_CHECKS.every(([key]) => Array.isArray(record[key]) &&
    record[key].every((row) => row !== null && typeof row === 'object'));
}

const REPORTS: ReportDef[] = [
  { key: 'daily-collection', label: 'Daily collection', kind: 'range', about: 'Collection per day, split by payment mode.', money: ['cash', 'cheque_dd', 'upi_card_neft', 'online', 'total'],
    labels: { cheque_dd: 'Cheque / DD', upi_card_neft: 'UPI / card / bank', online: 'Online' } },
  { key: 'receipt-register', label: 'Receipt register', kind: 'range', about: 'One line per receipt.', money: ['total_amount', 'fine_amount'],
    labels: { receipt_code: 'Receipt', adm_no: 'Adm. no', total_amount: 'Amount', fine_amount: 'Late fee', instrument_no: 'Cheque / ref.' } },
  { key: 'head-wise', label: 'Head-wise collection', kind: 'range', about: 'Collection under each fee head.', money: ['collected'], labels: { head_code: 'Code', head_name: 'Fee head' } },
  { key: 'defaulters', label: 'Defaulters', kind: 'year', about: 'Students with fees due on or before the date and still unpaid.', money: ['overdue'], byClass: true, asOf: true,
    labels: { adm_no: 'Adm. no', pending_months: 'Months pending', oldest_due: 'Oldest due' } },
  { key: 'class-summary', label: 'Class-wise summary', kind: 'year', about: 'Fee, concession, paid and balance for each class.', money: ['gross', 'concession', 'net', 'paid', 'balance'], labels: { paid_percent: 'Paid %', gross: 'Fee', net: 'After concession' } },
  { key: 'student-summary', label: 'Student-wise summary', kind: 'year', about: 'Paid and unpaid for every student for the year.', money: ['gross', 'concession', 'net', 'paid', 'balance'], byClass: true,
    labels: { adm_no: 'Adm. no', gross: 'Fee', net: 'After concession', exit_status: 'Left' } },
  { key: 'head-period', label: 'Head × month', kind: 'year', about: 'Every fee head for every month, for reconciliation.', money: ['gross', 'concession', 'net', 'paid', 'balance'], byClass: true, labels: { head_name: 'Fee head', gross: 'Fee', net: 'After concession' } },
  { key: 'concessions', label: 'Concessions', kind: 'year', about: 'All concessions and waivers given.', money: ['amount'], byClass: true, labels: { adm_no: 'Adm. no' } },
  { key: 'transport', label: 'Transport', kind: 'year', about: 'Students by bus, route and stop with transport fees.', money: ['monthly_fare', 'transport_due', 'transport_paid'], labels: { adm_no: 'Adm. no' } },
  { key: 'cheques', label: 'Cheques', kind: 'range', about: 'Cheques and drafts received, with their status.', money: ['amount'], labels: { payment_id: 'Id', adm_no: 'Adm. no' } },
  { key: 'cancelled', label: 'Cancelled receipts', kind: 'range', about: 'Receipts cancelled, with reason and who cancelled.', money: ['total_amount'], labels: { receipt_code: 'Receipt', adm_no: 'Adm. no', total_amount: 'Amount' } },
];

export default function FeeReportsPage() {
  const { setup, yearId } = useFees();
  const toast = useToast();
  const [key, setKey] = useState('daily-collection');
  const [from, setFrom] = useState(monthStartISO());
  const [to, setTo] = useState(todayISO());
  const [classId, setClassId] = useState('');
  const [asOf, setAsOf] = useState(todayISO());
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const rep = REPORTS.find((r) => r.key === key);
  const rangeError = rep?.kind === 'range'
    ? !from || !to
      ? 'Choose both a start and end date.'
      : from > to
        ? 'The end date must be on or after the start date.'
        : null
    : null;

  const query = () => {
    if (!rep) return null;
    const q = new URLSearchParams();
    if (rep.kind === 'range') {
      if (rangeError) return null;
      q.set('from', from);
      q.set('to', to);
      if (key === 'receipt-register') q.set('includeCancelled', 'true');
    }
    else { if (!yearId) return null; q.set('sessionId', yearId); if (rep.byClass && classId) q.set('classId', classId); if (rep.asOf) q.set('asOfDate', asOf); }
    return `/reports/${key}?${q}`;
  };

  useEffect(() => {
    setClassId('');
  }, [yearId]);

  useEffect(() => {
    let active = true;
    const path = query();
    setData(null);
    if (!path) {
      setLoading(false);
      return () => { active = false; };
    }
    setLoading(true);
    feeApi('GET', path)
      .then((result) => { if (active) setData(result); })
      .catch((e) => { if (active) { setData(null); toast(e.message, true); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [key, from, to, classId, asOf, yearId]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows: any[] = Array.isArray(data) ? data : Array.isArray(data?.rows) ? data.rows : [];
  const hide = key === 'defaulters' ? ['enrollment_id'] : [];

  return (
    <>
      <PageHeader title="Fee Reports" />
      <div className="grid gap-4 lg:grid-cols-[14rem_minmax(0,1fr)] items-start">
        <nav aria-label="Reports" className="bg-white border border-slate-200 rounded-lg p-1.5">
          {REPORTS.map((r) => (
            <button key={r.key} type="button" onClick={() => { setKey(r.key); setData(null); }}
              className={cx('block w-full text-left rounded px-3 py-1.5 text-sm', key === r.key ? 'bg-indigo-50 text-indigo-800 font-medium' : 'text-slate-700 hover:bg-slate-50')}>
              {r.label}
            </button>
          ))}
          <div className="border-t border-slate-100 my-1" />
          <button type="button" onClick={() => { setKey('health'); }} className={cx('block w-full text-left rounded px-3 py-1.5 text-sm', key === 'health' ? 'bg-indigo-50 text-indigo-800 font-medium' : 'text-slate-700 hover:bg-slate-50')}>Data checks</button>
        </nav>

        {key === 'health' ? <HealthCheck /> : rep ? (
          <Panel title={rep.label} actions={
            <Btn size="sm" disabled={loading || !query()} onClick={() => { const p = query(); if (p) downloadCsv(p, `${key}-${todayISO()}`).catch((e) => toast(e.message, true)); }}>
              <span className="inline-flex items-center gap-1.5"><Download size={14} aria-hidden="true" />Download CSV</span>
            </Btn>
          } bodyClass="p-0">
            <p className="px-4 pt-3 text-sm text-slate-500">{rep.about}</p>
            <div className="flex flex-wrap items-end gap-3 px-4 py-3 border-b border-slate-100">
              {rep.kind === 'range' ? (
                <>
                  <Field label="From"><Input type="date" value={from} max={todayISO()} onChange={(e) => setFrom(e.target.value)} /></Field>
                  <Field label="To"><Input type="date" value={to} max={todayISO()} onChange={(e) => setTo(e.target.value)} /></Field>
                  <Btn kind="link" onClick={() => { setFrom(todayISO()); setTo(todayISO()); }}>Today</Btn>
                  <Btn kind="link" onClick={() => { setFrom(monthStartISO()); setTo(todayISO()); }}>This month</Btn>
                </>
              ) : (
                <>
                  {rep.byClass && (
                    <Field label="Class">
                      <Select value={classId} onChange={(e) => setClassId(e.target.value)} className="w-40">
                        <option value="">All classes</option>
                        {(setup?.classes ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </Select>
                    </Field>
                  )}
                  {rep.asOf && <Field label="Due on or before"><Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></Field>}
                  <span className="text-xs text-slate-500 pb-2">For the academic year selected above.</span>
                </>
              )}
            </div>
            {rangeError && <p role="alert" className="px-4 py-2 text-sm text-rose-700">{rangeError}</p>}
            {key === 'daily-collection' && data?.grandTotal && (
              <p className="px-4 pt-3 text-sm text-slate-700">
                Total <b>{inr(data.grandTotal.total, 2)}</b> from {data.grandTotal.receipts} receipts
                {Number(data.grandTotal.fine) > 0 && <>, including late fees of {inr(data.grandTotal.fine, 2)}</>}.
              </p>
            )}
            {key === 'defaulters' && rows.length > 0 && <Reminders classId={classId} asOf={asOf} count={rows.length} />}
            <div className="p-2">
              {!yearId && rep.kind === 'year'
                ? <Empty>Select an academic year to run this report.</Empty>
                : loading && !data
                  ? <Empty>Loading…</Empty>
                  : <DataTable rows={rows} money={rep.money} labels={rep.labels} hide={hide} />}
            </div>
          </Panel>
        ) : null}
      </div>
    </>
  );
}

function Reminders({ classId, asOf, count }: { classId: string; asOf: string; count: number }) {
  const { yearId } = useFees();
  const ask = useDialog();
  const toast = useToast();
  const send = async () => {
    const v = await ask({
      heading: 'Send fee reminders by SMS',
      text: `A message is prepared for each of the ${count} students in this list who has a phone number on record.`,
      confirm: 'Send reminders',
      fields: [{ name: 'tpl', label: 'Message', type: 'textarea', required: true,
        value: 'Dear Parent, fees of Rs {balance} are outstanding for {name} ({adm_no}, Class {class}). Kindly clear the dues at the earliest. - {school}' }],
    });
    if (!v) return;
    try {
      const q: any = await feeApi('POST', '/reminders/queue', { sessionId: yearId, ...(classId ? { classId } : {}), asOfDate: asOf, template: v.tpl });
      const s: any = await feeApi('POST', '/reminders/send', {});
      toast(`${s.sent} reminder${s.sent === 1 ? '' : 's'} sent${s.provider === 'CONSOLE' ? ' (SMS provider not set up, messages were only logged)' : ''}${q.noPhone.length ? `. ${q.noPhone.length} students have no phone number.` : '.'}`, s.failed > 0);
    } catch (e: any) { toast(e.message, true); }
  };
  return <div className="px-4 pt-3"><Btn size="sm" onClick={send}>Send SMS reminders</Btn></div>;
}

function HealthCheck() {
  const { yearId } = useFees();
  const [h, setH] = useState<HealthCheckData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setH(null);
    setErr(null);
    if (!yearId) return () => { active = false; };

    feeApi<unknown>('GET', `/reports/health?sessionId=${yearId}`)
      .then((result) => {
        if (!active) return;
        if (!isHealthCheckData(result)) {
          throw new Error('The data-check response is incomplete. Please retry.');
        }
        setH(result);
      })
      .catch((e) => { if (active) setErr(e instanceof Error ? e.message : String(e)); });
    return () => { active = false; };
  }, [yearId]);
  return (
    <Panel title="Data checks">
      {err ? <Notice kind="error">{err}</Notice> : !yearId ? <Empty>Select an academic year to run data checks.</Empty> : !h ? <Empty>Checking…</Empty> : (
        <div className="space-y-3">
          {HEALTH_CHECKS.map(([k, label]) => (
            <div key={k} className="border border-slate-200 rounded-md">
              <div className="flex justify-between px-3 py-2 text-sm">
                <span>{label}</span>
                {h[k].length ? <span className="font-medium text-red-700">{h[k].length} found</span> : <span className="text-emerald-700">None</span>}
              </div>
              {h[k].length > 0 && <div className="border-t border-slate-100 p-1"><DataTable rows={h[k].slice(0, 50)} /></div>}
            </div>
          ))}
          {h.studentsNotEnrolled.length > 0 && <p className="text-sm text-slate-600">Use “Sync students & fees” in Fee Setup to add them to this session.</p>}
        </div>
      )}
    </Panel>
  );
}
