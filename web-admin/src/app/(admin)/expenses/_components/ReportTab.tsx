'use client';

import React from 'react';
import { Download, Printer } from 'lucide-react';
import PrintSheets, { PrintHead } from '@/components/common/PrintSheets';
import { useTenant } from '@/context/TenantContext';
import { apiRequest } from '@/lib/api';
import EntryTable from './EntryTable';
import { btnSecondary, card, Context, errText, Expense, fmtDate, fmtDay, inputCls, inr, Ledger, Msg, Notice, saveCsv, voucherNo } from './shared';

/** Day-wise report: every day with its entries and total. */
export default function ReportTab({ ctx, onVoucher }: { ctx: Context; onVoucher: (e: Expense) => void }) {
  const { branding } = useTenant();
  const [from, setFrom] = React.useState(`${ctx.today.slice(0, 8)}01`);
  const [to, setTo] = React.useState(ctx.today);
  const [headId, setHeadId] = React.useState('');
  const [data, setData] = React.useState<Ledger | null>(null);
  const [msg, setMsg] = React.useState<Msg>(null);
  const [print, setPrint] = React.useState(false);
  const [reload, setReload] = React.useState(0);

  React.useEffect(() => {
    let on = true;
    const t = setTimeout(async () => {
      if (!from || !to || from > to) { setMsg({ type: 'err', text: '"From" date must be on or before "To" date' }); setData(null); return; }
      try {
        const r = await apiRequest<Ledger>(`/expenses?from=${from}&to=${to}${headId ? `&headId=${headId}` : ''}`);
        if (on) { setData(r); setMsg((m) => (m?.type === 'err' ? null : m)); }
      } catch (e) { if (on) { setData(null); setMsg({ type: 'err', text: errText(e, 'Could not load the report') }); } }
    }, 0);
    return () => { on = false; clearTimeout(t); };
  }, [from, to, headId, reload]);

  const byDay = React.useMemo(() => {
    const m = new Map<string, Expense[]>();
    for (const r of data?.rows ?? []) m.set(r.expense_date, [...(m.get(r.expense_date) ?? []), r]);
    return [...m.entries()];
  }, [data]);
  const totalOf = (d: string) => data?.days.find((x) => x.date === d)?.total ?? 0;
  const period = from === to ? fmtDate(from) : `${fmtDate(from)} to ${fmtDate(to)}`;
  const headName = ctx.heads.find((x) => String(x.id) === headId)?.name;
  const excel = () => {
    if (!data) return;
    const live = [...data.rows].reverse().filter((r) => !r.is_cancelled);
    saveCsv(`expenses_${from}_to_${to}`, [['Date', 'Voucher', 'Head', 'Bus', 'Detail', 'Paid to', 'Amount', 'Entered by'],
      ...live.map((r) => [r.expense_date, voucherNo(r.voucher_no), r.head, r.bus_no ?? '', r.detail, r.paid_to ?? '', r.amount, r.created_by_name ?? '']), ['Total', '', '', '', '', '', data.total, '']]);
  };
  const field = `${inputCls} mt-1 block h-10`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3 text-sm text-slate-600">
        <label>From<input type="date" className={field} value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To<input type="date" className={field} value={to} min={from} max={ctx.today} onChange={(e) => setTo(e.target.value)} /></label>
        <label>Head<select className={field} value={headId} onChange={(e) => setHeadId(e.target.value)}><option value="">All heads</option>{ctx.heads.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <button type="button" className={btnSecondary} disabled={!data?.count} onClick={() => setPrint(true)}><Printer className="h-4 w-4" /> Print</button>
        <button type="button" className={btnSecondary} disabled={!data?.count} onClick={excel}><Download className="h-4 w-4" /> Excel (CSV)</button>
      </div>
      <Notice msg={msg} />
      {data && <p className="text-sm text-slate-700">Total <b className="text-lg text-[#0f1d3a] tabular-nums">{inr(data.total)}</b> in {data.count} {data.count === 1 ? 'entry' : 'entries'}</p>}
      {byDay.map(([d, rows]) => (
        <section key={d} className={card}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-3 py-3"><h2 className="font-bold text-[#0f1d3a]">{fmtDate(d)} <span className="text-sm font-normal text-slate-600">{fmtDay(d)}</span></h2><b className="tabular-nums text-[#0f1d3a]">{inr(totalOf(d))}</b></div>
          <EntryTable rows={rows} ctx={ctx} today={ctx.today} onVoucher={onVoucher} empty="" onChanged={(text) => { setMsg({ type: 'ok', text }); setReload((n) => n + 1); }} />
        </section>))}
      {data && !data.rows.length && <p className={`${card} py-10 text-center text-sm text-slate-500`}>No expense in this period.</p>}
      {print && data && (
        <PrintSheets title="Daily expense report" onClose={() => setPrint(false)}>
          <section className="print-page">
            <PrintHead school={{ name: ctx.school?.name || branding.name, logoUrl: branding.logoUrl, address: ctx.school?.address ?? '' }} title="DAILY EXPENSE REPORT" sub={`${period}${headName ? `, ${headName}` : ''}`} />
            <table className="text-xs">
              <thead><tr><th>Voucher</th><th>Head</th><th>Detail</th><th>Paid to</th><th>Amount</th></tr></thead>
              <tbody>
                {[...byDay].reverse().filter(([d]) => totalOf(d) > 0).map(([d, rows]) => (
                  <React.Fragment key={d}>
                    <tr><td colSpan={4}><b>{fmtDate(d)}, {fmtDay(d)}</b></td><td className="text-right"><b>{inr(totalOf(d))}</b></td></tr>
                    {[...rows].reverse().filter((r) => !r.is_cancelled).map((r) => <tr key={r.id}><td>{voucherNo(r.voucher_no)}</td><td>{r.head}{r.bus_no ? ` (${r.bus_no})` : ''}</td><td>{r.detail}</td><td>{r.paid_to}</td><td className="text-right">{inr(r.amount)}</td></tr>)}
                  </React.Fragment>))}
                <tr><td colSpan={4}><b>Total</b></td><td className="text-right"><b>{inr(data.total)}</b></td></tr>
              </tbody>
            </table>
          </section>
        </PrintSheets>
      )}
    </div>
  );
}
