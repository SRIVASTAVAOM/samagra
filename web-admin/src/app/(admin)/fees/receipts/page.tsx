'use client';

/** Receipts register, cheques awaiting clearance, online payments and refunds. */
import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Printer } from 'lucide-react';
import { feeApi, inr, fmtDate, todayISO, monthStartISO, modeLabel, title } from '@/lib/feeApi';
import { Btn, Empty, Field, Input, PageHeader, Panel, Select, Tabs, Tag, useDialog, useToast } from '@/components/fees/ui';

type TabKey = 'receipts' | 'cheques' | 'online' | 'refunds';

// Dashboard links use these mode names
const MODE_FILTER: Record<string, string[]> = {
  CASH: ['CASH'], UPI: ['UPI'], APP_PAYMENTS: ['UPI'], CHEQUE: ['CHEQUE', 'DD'], CHEQUES: ['CHEQUE', 'DD'],
  ONLINE: ['ONLINE', 'NEFT', 'CARD'], BANK: ['NEFT', 'CARD'],
};

function ReceiptsInner() {
  const sp = useSearchParams();
  const [tab, setTab] = useState<TabKey>((sp.get('tab') as TabKey) || 'receipts');
  return (
    <>
      <PageHeader title="Receipts & Cheques" sub="Every receipt issued, cheques waiting to clear, online payments and refunds." />
      <Tabs<TabKey> value={tab} onChange={setTab} items={[['receipts', 'Receipts'], ['cheques', 'Cheques to clear'], ['online', 'Online payments'], ['refunds', 'Refunds']]} />
      {tab === 'receipts' && <ReceiptsTab initialDate={sp.get('date')} initialMode={sp.get('mode')} />}
      {tab === 'cheques' && <ChequesTab />}
      {tab === 'online' && <OnlineTab />}
      {tab === 'refunds' && <RefundsTab />}
    </>
  );
}

export default function FeeReceiptsPage() {
  return <Suspense fallback={<PageHeader title="Receipts & Cheques" />}><ReceiptsInner /></Suspense>;
}

function ReceiptsTab({ initialDate, initialMode }: { initialDate: string | null; initialMode: string | null }) {
  const toast = useToast();
  const [from, setFrom] = useState(initialDate || todayISO());
  const [to, setTo] = useState(initialDate || todayISO());
  const [status, setStatus] = useState('');
  const [mode, setMode] = useState(initialMode && MODE_FILTER[initialMode.toUpperCase()] ? initialMode.toUpperCase() : '');
  const [code, setCode] = useState('');
  const [rows, setRows] = useState<any[] | null>(null);

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ from, to, ...(status ? { status } : {}), ...(code.trim() ? { code: code.trim() } : {}) });
      setRows(await feeApi<any[]>('GET', `/receipts?${qs}`));
    } catch (e: any) { toast(e.message, true); }
  }, [from, to, status, code, toast]);
  useEffect(() => { load(); }, [from, to, status]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => (rows ?? []).filter((r) => !mode || (r.modes || '').split('+').some((m: string) => MODE_FILTER[mode]?.includes(m))), [rows, mode]);
  const active = shown.filter((r) => r.status === 'ACTIVE');
  const total = active.reduce((a, r) => a + Number(r.total_amount), 0);

  return (
    <Panel bodyClass="p-0">
      <div className="flex flex-wrap items-end gap-3 p-4 border-b border-slate-100">
        <Field label="From"><Input type="date" value={from} max={todayISO()} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><Input type="date" value={to} max={todayISO()} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Payment mode">
          <Select value={mode} onChange={(e) => setMode(e.target.value)} className="w-36">
            <option value="">All modes</option><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="CHEQUE">Cheque / DD</option><option value="ONLINE">Online / bank / card</option>
          </Select>
        </Field>
        <Field label="Status">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-36">
            <option value="">All</option><option value="ACTIVE">Valid</option><option value="CANCELLED">Cancelled</option><option value="BOUNCED">Cheque returned</option>
          </Select>
        </Field>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); load(); }}>
          <Field label="Receipt no."><Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. 000123" className="w-36" /></Field>
          <Btn type="submit">Find</Btn>
        </form>
        <Btn kind="link" className="ml-auto" onClick={() => { setFrom(monthStartISO()); setTo(todayISO()); }}>This month</Btn>
      </div>
      {!rows ? <Empty>Loading…</Empty> : !shown.length ? <Empty>No receipts for the selected filters.</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-slate-500 border-b border-slate-200 text-left">
              <th className="px-4 py-2 font-medium">Receipt</th><th className="px-3 py-2 font-medium">Date</th><th className="px-3 py-2 font-medium">Student</th>
              <th className="px-3 py-2 font-medium">Class</th><th className="px-3 py-2 font-medium">Mode</th><th className="px-3 py-2 font-medium text-right">Amount</th>
              <th className="px-3 py-2 font-medium">Received by</th><th className="px-4 py-2" />
            </tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                  <td className="px-4 py-2 font-medium">{r.receipt_code}{r.old_receipt_no && <div className="text-xs font-normal text-slate-500">Old no. {r.old_receipt_no}</div>}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{fmtDate(r.receipt_date)}</td>
                  <td className="px-3 py-2">{r.student_name} <span className="text-slate-500">({r.adm_no})</span></td>
                  <td className="px-3 py-2">{r.class_name}{r.section ? ` ${r.section}` : ''}</td>
                  <td className="px-3 py-2">{(r.modes || '').split('+').map(modeLabel).join(' + ')}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{inr(r.total_amount)}</td>
                  <td className="px-3 py-2 text-slate-600">{r.channel === 'ONLINE' ? 'Online' : r.collected_by}</td>
                  <td className="px-4 py-2 text-right whitespace-nowrap">
                    {r.status === 'CANCELLED' && <Tag tone="bad">Cancelled</Tag>}
                    {r.status === 'BOUNCED' && <Tag tone="bad">Cheque returned</Tag>}
                    <a href={`/fee-receipt?id=${r.id}`} target="_blank" rel="noopener" className="ml-2 inline-flex items-center gap-1 text-indigo-700 hover:underline"><Printer size={13} aria-hidden="true" />Print</a>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="border-t-2 border-slate-200 font-semibold">
              <td className="px-4 py-2" colSpan={5}>{active.length} valid receipt{active.length === 1 ? '' : 's'}</td>
              <td className="px-3 py-2 text-right tabular-nums">{inr(total, 2)}</td><td colSpan={2} />
            </tr></tfoot>
          </table>
        </div>
      )}
    </Panel>
  );
}

function ChequesTab() {
  const toast = useToast();
  const ask = useDialog();
  const [rows, setRows] = useState<any[] | null>(null);
  const load = useCallback(async () => { try { setRows(await feeApi<any[]>('GET', '/payments/pending')); } catch (e: any) { toast(e.message, true); } }, [toast]);
  useEffect(() => { load(); }, [load]);

  const clear = async (p: any) => {
    const v = await ask({ heading: `Cheque ${p.instrument_no} cleared`, text: `${inr(p.amount, 2)} from ${p.student_name}.`, confirm: 'Mark cleared',
      fields: [{ name: 'date', label: 'Cleared on', type: 'date', value: todayISO(), required: true }] });
    if (!v) return;
    try { await feeApi('POST', `/payments/${p.id}/clear`, { clearedDate: v.date }); toast('Marked as cleared'); load(); } catch (e: any) { toast(e.message, true); }
  };
  const bounce = async (p: any) => {
    const v = await ask({ heading: `Cheque ${p.instrument_no} returned`,
      text: 'The receipt is marked as returned and its fees become outstanding again. Any other payment on the same receipt is re-issued on a new receipt.',
      danger: true, confirm: 'Mark returned',
      fields: [
        { name: 'date', label: 'Returned on', type: 'date', value: todayISO(), required: true },
        { name: 'charge', label: 'Return charge to student (₹)', type: 'number', value: '0' },
        { name: 'reason', label: 'Reason', required: true, placeholder: 'e.g. Insufficient funds' },
      ] });
    if (!v) return;
    try {
      const r: any = await feeApi('POST', `/payments/${p.id}/bounce`, { bounceDate: v.date, charge: Number(v.charge) || 0, reason: v.reason });
      toast(r.replacement ? `Marked as returned. New receipt ${r.replacement.receipt_code} issued for the other payment.` : 'Marked as returned');
      load();
    } catch (e: any) { toast(e.message, true); }
  };

  return (
    <Panel bodyClass="p-0">
      {!rows ? <Empty>Loading…</Empty> : !rows.length ? <Empty>No cheques or drafts are waiting to clear.</Empty> : (
        <table className="w-full text-sm">
          <thead><tr className="text-xs text-slate-500 border-b border-slate-200 text-left">
            <th className="px-4 py-2 font-medium">Instrument</th><th className="px-3 py-2 font-medium">Bank</th><th className="px-3 py-2 font-medium">Student</th>
            <th className="px-3 py-2 font-medium">Receipt</th><th className="px-3 py-2 font-medium text-right">Amount</th><th className="px-4 py-2" />
          </tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className="border-b border-slate-100 last:border-0">
                <td className="px-4 py-2">{modeLabel(p.mode)} {p.instrument_no}{p.instrument_date && <div className="text-xs text-slate-500">dated {fmtDate(p.instrument_date)}</div>}</td>
                <td className="px-3 py-2">{title(p.bank)}</td>
                <td className="px-3 py-2">{p.student_name} <span className="text-slate-500">({p.adm_no})</span></td>
                <td className="px-3 py-2">{p.receipt_code}<div className="text-xs text-slate-500">{fmtDate(p.receipt_date)}</div></td>
                <td className="px-3 py-2 text-right tabular-nums">{inr(p.amount)}</td>
                <td className="px-4 py-2 text-right whitespace-nowrap space-x-2"><Btn size="sm" onClick={() => clear(p)}>Cleared</Btn><Btn size="sm" kind="danger" onClick={() => bounce(p)}>Returned</Btn></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function OnlineTab() {
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<any[] | null>(null);
  const [gateway, setGateway] = useState<string | null>(null);
  useEffect(() => { feeApi<any>('GET', '/online/status').then((s) => setGateway(s.gateway)).catch(() => {}); }, []);
  useEffect(() => {
    feeApi<any[]>('GET', `/online/orders${status ? `?status=${status}` : ''}`).then(setRows).catch((e) => toast(e.message, true));
  }, [status, toast]);
  const tone: Record<string, 'ok' | 'bad' | 'hold' | 'neutral'> = { PAID: 'ok', FAILED: 'bad', REVIEW: 'hold', CREATED: 'neutral' };
  const label: Record<string, string> = { PAID: 'Paid', FAILED: 'Failed', REVIEW: 'Needs review', CREATED: 'Waiting for payment' };
  return (
    <Panel bodyClass="p-0">
      <div className="flex flex-wrap items-end justify-between gap-3 p-4 border-b border-slate-100">
        <Field label="Status">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-48">
            <option value="">All</option>{Object.entries(label).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        <p className="text-xs text-slate-500">
          {gateway === 'RAZORPAY' ? 'Online payments go through Razorpay.' : gateway === 'MOCK' ? 'Test mode: payment links do not charge money.' : gateway === 'NONE' ? 'Online payment is not set up. Add Razorpay keys on the server to turn it on.' : ''}
        </p>
      </div>
      {!rows ? <Empty>Loading…</Empty> : !rows.length ? <Empty>No payment links yet. Create one from Fee Collection with “Send payment link”.</Empty> : (
        <table className="w-full text-sm">
          <thead><tr className="text-xs text-slate-500 border-b border-slate-200 text-left">
            <th className="px-4 py-2 font-medium">Created</th><th className="px-3 py-2 font-medium">Student</th><th className="px-3 py-2 font-medium text-right">Amount</th>
            <th className="px-3 py-2 font-medium">Status</th><th className="px-4 py-2 font-medium">Receipt</th>
          </tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id} className="border-b border-slate-100 last:border-0">
                <td className="px-4 py-2 whitespace-nowrap">{fmtDate(String(o.created_at).slice(0, 10))}</td>
                <td className="px-3 py-2">{o.student_name} <span className="text-slate-500">({o.adm_no})</span></td>
                <td className="px-3 py-2 text-right tabular-nums">{inr(o.amount)}</td>
                <td className="px-3 py-2"><Tag tone={tone[o.status]}>{label[o.status] ?? o.status}</Tag>{o.review_note && <div className="text-xs text-amber-800 mt-0.5">{o.review_note}</div>}</td>
                <td className="px-4 py-2">{o.receipt_id ? <a className="text-indigo-700 hover:underline" href={`/fee-receipt?id=${o.receipt_id}`} target="_blank" rel="noopener">{o.receipt_code}</a> : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function RefundsTab() {
  const toast = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { feeApi<any[]>('GET', '/refunds').then(setRows).catch((e) => toast(e.message, true)); }, [toast]);
  return (
    <Panel bodyClass="p-0">
      <p className="px-4 pt-3 text-xs text-slate-500">Refunds are given from the student’s fee ledger on Fee Collection, for refundable heads such as caution money.</p>
      {!rows ? <Empty>Loading…</Empty> : !rows.length ? <Empty>No refunds recorded.</Empty> : (
        <table className="w-full text-sm mt-2">
          <thead><tr className="text-xs text-slate-500 border-b border-slate-200 text-left">
            <th className="px-4 py-2 font-medium">Date</th><th className="px-3 py-2 font-medium">Student</th><th className="px-3 py-2 font-medium">Fee head</th>
            <th className="px-3 py-2 font-medium">Mode</th><th className="px-3 py-2 font-medium text-right">Amount</th><th className="px-4 py-2 font-medium">Reason</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-slate-100 last:border-0">
                <td className="px-4 py-2 whitespace-nowrap">{fmtDate(r.refund_date)}</td>
                <td className="px-3 py-2">{r.student_name} <span className="text-slate-500">({r.adm_no})</span></td>
                <td className="px-3 py-2">{r.head_name}</td>
                <td className="px-3 py-2">{modeLabel(r.mode)}{r.reference_no ? ` ${r.reference_no}` : ''}</td>
                <td className="px-3 py-2 text-right tabular-nums">{inr(r.amount)}</td>
                <td className="px-4 py-2 text-slate-600">{r.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
