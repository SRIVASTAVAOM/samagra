'use client';

/** Management: expense ledger. Which head takes the most money, day totals and every entry. View only. */
import React, { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api';
import { Card, Empty, Notice, PageTitle, Tabs, errText, fmtDate, inputCls, monthStartIso, num, qs, td, th, todayIso, tr } from '../_components/shared';
import { type HeadTotal, entries, inr } from '../_components/expense';

type Period = 'today' | 'month' | 'dates';
type Row = { id: number; voucher_no: number; expense_date: string; head_id: number; head: string; bus_no: string | null; detail: string; paid_to: string | null; amount: number; bill_url: string | null; created_by_name: string | null };
type Ledger = { total: number; count: number; heads: HeadTotal[]; days: Array<{ date: string; total: number; count: number }>; rows: Row[] };

export default function ExpensesPage() {
  const [period, setPeriod] = useState<Period>('today');
  const [from, setFrom] = useState(todayIso());
  const [to, setTo] = useState(todayIso());
  const [head, setHead] = useState<number | null>(null);
  const [data, setData] = useState<Ledger | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    const t = setTimeout(async () => {
      if (!from || !to || from > to) { setError('"From" date must be on or before "To" date'); setData(null); return; }
      try { const r = await apiRequest<Ledger>(`/management-expenses${qs({ from, to })}`); if (on) { setData(r); setError(null); } }
      catch (e) { if (on) { setError(errText(e)); setData(null); } }
    }, 0);
    return () => { on = false; clearTimeout(t); };
  }, [from, to]);

  const pick = (p: Period) => {
    setPeriod(p); setHead(null);
    if (p !== 'dates') { setFrom(p === 'today' ? todayIso() : monthStartIso()); setTo(todayIso()); }
  };
  const picked = data?.heads.find((x) => x.head_id === head);
  const rows = (data?.rows ?? []).filter((r) => !picked || r.head_id === picked.head_id);
  const max = data?.heads[0]?.total || 1;

  return (
    <div className="space-y-5">
      <PageTitle title="Expenses" sub="Where the school's money goes, head by head (view only)" />
      <Tabs<Period> value={period} onChange={pick} items={[{ value: 'today', label: 'Today' }, { value: 'month', label: 'This month' }, { value: 'dates', label: 'Choose dates' }]} />
      {period === 'dates' && (
        <div className="flex flex-wrap gap-2 text-sm text-slate-600">
          <label>From<input type="date" className={inputCls} value={from} max={to} onChange={(e) => { setFrom(e.target.value); setHead(null); }} /></label>
          <label>To<input type="date" className={inputCls} value={to} min={from} onChange={(e) => { setTo(e.target.value); setHead(null); }} /></label>
        </div>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {data && (
        <>
          <div>
            <div className="text-4xl font-bold tracking-tight tabular-nums text-slate-900">{inr(data.total)}</div>
            <p className="text-sm text-slate-600 mt-1">{entries(data.count)}, {from === to ? fmtDate(from) : `${fmtDate(from)} to ${fmtDate(to)}`}</p>
          </div>
          {data.rows.length === 0 ? <Card><Empty>No expense in this period</Empty></Card> : (
            <>
              <div className={`grid gap-6 items-start ${data.days.length > 1 ? 'lg:grid-cols-3' : ''}`}>
                <Card title="Expense ledger by head" className="lg:col-span-2 overflow-hidden">
                  <ul className="pb-2">
                    {data.heads.map((x) => (
                      <li key={x.head_id}>
                        <button type="button" aria-pressed={head === x.head_id} onClick={() => setHead(head === x.head_id ? null : x.head_id)}
                          className={`w-full text-left px-4 py-2.5 grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[11rem_minmax(0,1fr)_7rem_3.5rem] items-center gap-x-4 gap-y-1.5 text-sm cursor-pointer ${head === x.head_id ? 'bg-indigo-100' : 'hover:bg-slate-50'}`}>
                          <span className="font-semibold text-slate-900 break-words">{x.head}</span>
                          <span className="h-5 bg-slate-100 order-last col-span-2 sm:order-none sm:col-span-1" aria-hidden="true"><span className="block h-full bg-indigo-500" style={{ width: `${Math.max(1, (100 * x.total) / max)}%` }} /></span>
                          <b className="text-right tabular-nums">{inr(x.total)}</b>
                          <span className="hidden sm:block text-right tabular-nums text-slate-600">{x.percent}%</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="px-4 pb-3 text-sm text-slate-600">Click a head to see only its entries.</p>
                </Card>
                {data.days.length > 1 && (
                  <Card title="Day by day" className="overflow-hidden">
                    <div className="max-h-96 overflow-auto"><table className="w-full text-sm tabular-nums"><tbody>
                      {data.days.map((d) => <tr key={d.date} className={tr}><td className={td}>{fmtDate(d.date)}</td><td className={`${td} text-right text-slate-600`}>{num(d.count)}</td><td className={`${td} text-right font-semibold`}>{inr(d.total)}</td></tr>)}
                    </tbody></table></div>
                  </Card>
                )}
              </div>
              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <h2 className="text-base font-bold text-slate-900">{picked ? `${picked.head}, ${inr(picked.total)}` : 'All entries'}</h2>
                  {picked && <button type="button" className="text-sm font-semibold text-blue-700 hover:underline cursor-pointer" onClick={() => setHead(null)}>Show all heads</button>}
                </div>
                <div className="overflow-x-auto"><table className="w-full text-sm tabular-nums">
                  <thead className="bg-slate-50"><tr><th className={`${th} text-left`}>Date</th><th className={`${th} text-left`}>Voucher</th><th className={`${th} text-left`}>Expense</th><th className={`${th} text-left`}>Paid to</th><th className={`${th} text-left`}>Bill</th><th className={`${th} text-right`}>Amount</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className={`${tr} align-top`}>
                        <td className={td}>{fmtDate(r.expense_date)}</td><td className={td}>{String(r.voucher_no).padStart(4, '0')}</td>
                        <td className={`${td} whitespace-normal! min-w-52`}><div className="font-semibold text-slate-900">{r.head}{r.bus_no ? `, bus ${r.bus_no}` : ''}</div><div className="text-slate-600">{r.detail}</div>{r.created_by_name && <div className="text-[13px] text-slate-600">Entered by {r.created_by_name}</div>}</td>
                        <td className={td}>{r.paid_to || ''}</td>
                        <td className={td}>{r.bill_url ? <a href={r.bill_url} target="_blank" rel="noopener noreferrer" className="text-blue-700 font-semibold hover:underline">View bill</a> : ''}</td>
                        <td className={`${td} text-right font-bold`}>{inr(r.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
