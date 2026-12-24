'use client';

/** Daily Expense: today's entries with vouchers, day-wise report, and the school's own heads. */
import React from 'react';
import { apiRequest } from '@/lib/api';
import EntryForm from './_components/EntryForm';
import EntryTable from './_components/EntryTable';
import HeadsTab from './_components/HeadsTab';
import ReportTab from './_components/ReportTab';
import Voucher from './_components/Voucher';
import { btnSecondary, card, Context, errText, Expense, fmtDate, inr, Ledger, linkBtn, Msg, Notice, voucherNo } from './_components/shared';

type Tab = 'today' | 'report' | 'heads';
const TABS: Array<[Tab, string]> = [['today', 'Today'], ['report', 'Day-wise report'], ['heads', 'Expense heads']];

export default function ExpensesPage() {
  const [tab, setTab] = React.useState<Tab>('today');
  const [ctx, setCtx] = React.useState<Context | null>(null);
  const [day, setDay] = React.useState<Ledger | null>(null);
  const [voucher, setVoucher] = React.useState<Expense | null>(null);
  const [saved, setSaved] = React.useState<Expense | null>(null);
  const [msg, setMsg] = React.useState<Msg>(null);

  const load = React.useCallback(async () => {
    try {
      const c = await apiRequest<Context>('/expenses/context');
      setCtx(c);
      setDay(await apiRequest<Ledger>(`/expenses?from=${c.today}&to=${c.today}`));
    } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not load the expenses') }); }
  }, []);
  React.useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);
  const closeVoucher = React.useCallback(() => setVoucher(null), []);
  const hasHead = ctx?.heads.some((x) => x.is_active);

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-[#0f1d3a]">Daily Expense</h1>
      <div className="flex flex-wrap gap-1 border-b border-slate-200">{TABS.map(([k, label]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => { setTab(k); setMsg(null); setSaved(null); if (k === 'today') void load(); }} className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold cursor-pointer ${tab === k ? 'border-[#0060e0] text-[#0060e0]' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>{label}</button>)}</div>
      <Notice msg={msg} />
      {!ctx && !msg && <p className="text-sm text-slate-500">Loading</p>}
      {ctx && tab === 'today' && (
        <>
          {hasHead ? (
            <section className={`${card} p-5`}><h2 className="mb-4 font-bold text-[#0f1d3a]">New entry, {fmtDate(ctx.today)}</h2>
              <EntryForm ctx={ctx} onSaved={(e) => { setMsg(null); setSaved(e); void load(); }} /></section>
          ) : <section className={`${card} p-5 text-sm text-slate-700`}>First add the expense heads, such as tea, stationery or diesel. <button type="button" className={linkBtn} onClick={() => setTab('heads')}>Add heads</button></section>}
          {saved && <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Voucher {voucherNo(saved.voucher_no)} saved: {saved.head}, {inr(saved.amount)}<button type="button" className={`${btnSecondary} h-8 px-3`} onClick={() => setVoucher(saved)}>Print voucher</button></div>}
          {day && <section className={card}>
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-3 py-3"><h2 className="font-bold text-[#0f1d3a]">Today&apos;s expenses</h2><span className="text-sm text-slate-600">Total <b className="text-lg tabular-nums text-[#0f1d3a]">{inr(day.total)}</b></span></div>
            <EntryTable rows={day.rows} ctx={ctx} today={ctx.today} onVoucher={setVoucher} onChanged={(text) => { setSaved(null); setMsg({ type: 'ok', text }); void load(); }} empty="No expense entered today." /></section>}
        </>
      )}
      {ctx && tab === 'report' && <ReportTab ctx={ctx} onVoucher={setVoucher} />}
      {ctx && tab === 'heads' && <HeadsTab heads={ctx.heads} reload={load} />}
      {ctx && voucher && <Voucher entry={voucher} school={ctx.school} onClose={closeVoucher} />}
    </div>
  );
}
