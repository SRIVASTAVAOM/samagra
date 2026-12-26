'use client';

/** Management: fee collection (date range), class-wise dues and defaulters. View only. */
import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import {
  Bar, Card, Empty, Figures, Notice, PageTitle, Stat, Tabs, btnGhost, errText, fmtDate, inputCls, monthStartIso, num, qs, rupees, td, th, todayIso, tr, useMg,
} from '../_components/shared';

type Tab = 'collection' | 'dues' | 'defaulters';

type Collection = {
  from: string; to: string;
  total: { total: number; fine: number; receipts: number };
  days: Array<{ date: string; receipts: number; cash: number; cheque_dd: number; upi_card_neft: number; online: number; total: number }>;
  classes: Array<{ class: string; receipts: number; total: number }>;
};
type DuesRow = { class_id: string; class: string; students: number; net: number; paid: number; balance: number; overdue: number; defaulters: number; paid_percent: number | null };
type Dues = { asOfDate: string; classes: DuesRow[]; total: Omit<DuesRow, 'class_id' | 'class' | 'paid_percent'> };
type Defaulter = { adm_no: string; name: string; father_name: string | null; phone: string | null; class: string; section: string | null; overdue: number; pending_months: string | null; oldest_due: string | null };
type ClassOpt = { id: string; name: string };

function CollectionTab() {
  const [from, setFrom] = useState(monthStartIso());
  const [to, setTo] = useState(todayIso());
  const [data, setData] = useState<Collection | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(async () => {
      if (!from || !to || from > to) { setError('"From" date must be on or before "To" date'); return; }
      try { setData(await apiRequest<Collection>(`/management/fees/collection${qs({ from, to })}`)); setError(null); }
      catch (e) { setError(errText(e)); }
    }, 0);
    return () => clearTimeout(t);
  }, [from, to]);

  const sum = (k: 'cash' | 'cheque_dd' | 'upi_card_neft' | 'online') => (data?.days ?? []).reduce((a, d) => a + Number(d[k] || 0), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm text-slate-600">From<input type="date" className={inputCls} value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-sm text-slate-600">To<input type="date" className={inputCls} value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
        <div className="flex gap-1">
          <button className={`${btnGhost} h-10`} onClick={() => { setFrom(todayIso()); setTo(todayIso()); }}>Today</button>
          <button className={`${btnGhost} h-10`} onClick={() => { setFrom(monthStartIso()); setTo(todayIso()); }}>This month</button>
        </div>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {data && (
        <>
          <Figures>
            <Stat label="Total collection" value={rupees(data.total.total)} hint={`${num(data.total.receipts)} receipts`} tone="emerald" />
            <Stat label="Cash" value={rupees(sum('cash'))} />
            <Stat label="Cheque / DD" value={rupees(sum('cheque_dd'))} />
            <Stat label="UPI / Card / NEFT" value={rupees(sum('upi_card_neft'))} />
            <Stat label="Online" value={rupees(sum('online'))} hint={data.total.fine > 0 ? `Late fee ${rupees(data.total.fine)}` : undefined} />
          </Figures>
          <div className="grid lg:grid-cols-3 gap-6 items-start">
            <Card className="lg:col-span-2 overflow-x-auto">
              <h2 className="px-4 py-3 text-base font-bold text-slate-900">Day by day</h2>
              {data.days.length === 0 ? <Empty>No collection in this period</Empty> : (
                <table className="w-full text-sm tabular-nums">
                  <thead className="bg-slate-50"><tr>
                    <th className={`${th} text-left`}>Date</th><th className={`${th} text-right`}>Receipts</th><th className={`${th} text-right`}>Cash</th>
                    <th className={`${th} text-right`}>Cheque/DD</th><th className={`${th} text-right`}>UPI etc.</th><th className={`${th} text-right`}>Online</th><th className={`${th} text-right`}>Total</th>
                  </tr></thead>
                  <tbody>
                    {data.days.map((d) => (
                      <tr key={d.date} className={tr}>
                        <td className={td}>{fmtDate(d.date)}</td>
                        <td className={`${td} text-right`}>{num(d.receipts)}</td>
                        <td className={`${td} text-right`}>{rupees(d.cash)}</td>
                        <td className={`${td} text-right`}>{rupees(d.cheque_dd)}</td>
                        <td className={`${td} text-right`}>{rupees(d.upi_card_neft)}</td>
                        <td className={`${td} text-right`}>{rupees(d.online)}</td>
                        <td className={`${td} text-right font-bold`}>{rupees(d.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
            <Card className="overflow-x-auto">
              <h2 className="px-4 py-3 text-base font-bold text-slate-900">By class</h2>
              {data.classes.length === 0 ? <Empty>—</Empty> : (
                <table className="w-full text-sm tabular-nums">
                  <tbody>
                    {data.classes.map((c) => (
                      <tr key={c.class} className={tr}>
                        <td className={td}>{c.class}</td>
                        <td className={`${td} text-right text-slate-600`}>{num(c.receipts)}</td>
                        <td className={`${td} text-right font-semibold`}>{rupees(c.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function DuesTab({ onClass }: { onClass: (classId: string) => void }) {
  const { sessionId } = useMg();
  const [asOf, setAsOf] = useState(todayIso());
  const [data, setData] = useState<Dues | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(async () => {
      try { setData(await apiRequest<Dues>(`/management/fees/dues${qs({ sessionId, asOfDate: asOf })}`)); setError(null); }
      catch (e) { setError(errText(e)); }
    }, 0);
    return () => clearTimeout(t);
  }, [sessionId, asOf]);

  return (
    <div className="space-y-5">
      <label className="text-sm text-slate-600 inline-block">Overdue as of<input type="date" className={inputCls} value={asOf} onChange={(e) => setAsOf(e.target.value)} /></label>
      {error && <Notice kind="error">{error}</Notice>}
      {data && (
        <>
          <Figures>
            <Stat label="Session fee" value={rupees(data.total.net)} hint={`${num(data.total.students)} students`} />
            <Stat label="Collected" value={rupees(data.total.paid)} tone="emerald" />
            <Stat label="Balance (full session)" value={rupees(data.total.balance)} tone="amber" />
            <Stat label={`Overdue (as of ${fmtDate(data.asOfDate)})`} value={rupees(data.total.overdue)} hint={`${num(data.total.defaulters)} students`} tone="rose" />
          </Figures>
          <Card className="overflow-x-auto">
            {data.classes.length === 0 ? <Empty>No fee data in this session</Empty> : (
              <table className="w-full text-sm tabular-nums">
                <thead className="bg-slate-50"><tr>
                  <th className={`${th} text-left`}>Class</th><th className={`${th} text-right`}>Students</th><th className={`${th} text-right`}>Fee</th>
                  <th className={`${th} text-right`}>Collected</th><th className={`${th} text-right`}>Balance</th><th className={`${th} text-right`}>Overdue</th>
                  <th className={`${th} text-right`}>Defaulters</th><th className={`${th} text-right`}>% paid</th>
                </tr></thead>
                <tbody>
                  {data.classes.map((c) => (
                    <tr key={c.class_id} className={`${tr} hover:bg-slate-50 cursor-pointer`} onClick={() => onClass(c.class_id)}>
                      <td className={`${td} font-semibold`}>{c.class}</td>
                      <td className={`${td} text-right`}>{num(c.students)}</td>
                      <td className={`${td} text-right`}>{rupees(c.net)}</td>
                      <td className={`${td} text-right text-emerald-700`}>{rupees(c.paid)}</td>
                      <td className={`${td} text-right text-amber-700`}>{rupees(c.balance)}</td>
                      <td className={`${td} text-right text-rose-700 font-semibold`}>{rupees(c.overdue)}</td>
                      <td className={`${td} text-right`}>{num(c.defaulters)}</td>
                      <td className={td}><span className="flex items-center justify-end gap-3 min-w-28"><Bar percent={Number(c.paid_percent ?? 0)} className="bg-emerald-600" /><span className="w-10 text-right">{c.paid_percent ?? 0}%</span></span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <p className="text-sm text-slate-600">Click a class to see its defaulters.</p>
        </>
      )}
    </div>
  );
}

function DefaultersTab({ classId, setClassId }: { classId: string; setClassId: (id: string) => void }) {
  const { sessionId } = useMg();
  const [asOf, setAsOf] = useState(todayIso());
  const [classes, setClasses] = useState<ClassOpt[]>([]);
  const [rows, setRows] = useState<Defaulter[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(async () => {
      try { setClasses(await apiRequest<ClassOpt[]>(`/management/classes${qs({ sessionId })}`)); } catch { /* filter only */ }
    }, 0);
    return () => clearTimeout(t);
  }, [sessionId]);

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const r = await apiRequest<{ rows: Defaulter[] }>(`/management/fees/defaulters${qs({ sessionId, classId, asOfDate: asOf })}`);
        setRows(r.rows); setError(null);
      } catch (e) { setError(errText(e)); }
    }, 0);
    return () => clearTimeout(t);
  }, [sessionId, classId, asOf]);

  const total = (rows ?? []).reduce((a, r) => a + Number(r.overdue || 0), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm text-slate-600">Class
          <select className={inputCls} value={classId} onChange={(e) => setClassId(e.target.value)}>
            <option value="">All classes</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="text-sm text-slate-600">As of date<input type="date" className={inputCls} value={asOf} onChange={(e) => setAsOf(e.target.value)} /></label>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {rows && (
        <>
          <div className="text-sm text-slate-600"><b className="text-slate-900">{num(rows.length)}</b> students, overdue <b className="text-rose-700">{rupees(total)}</b></div>
          <Card className="overflow-x-auto">
            {rows.length === 0 ? <Empty>No defaulters</Empty> : (
              <table className="w-full text-sm tabular-nums">
                <thead className="bg-slate-50"><tr>
                  <th className={`${th} text-left`}>Adm no.</th><th className={`${th} text-left`}>Student</th><th className={`${th} text-left`}>Class</th>
                  <th className={`${th} text-left`}>Phone</th><th className={`${th} text-left`}>Pending months</th><th className={`${th} text-right`}>Overdue</th>
                </tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.adm_no}-${r.class}`} className={tr}>
                      <td className={td}>{r.adm_no}</td>
                      <td className={td}><div className="font-semibold">{r.name}</div>{r.father_name && <div className="text-[13px] text-slate-600">S/o, D/o {r.father_name}</div>}</td>
                      <td className={td}>{r.class}{r.section ? ` - ${r.section}` : ''}</td>
                      <td className={td}>{r.phone ? <a href={`tel:${r.phone}`} className="text-blue-700 hover:underline">{r.phone}</a> : '—'}</td>
                      <td className={`${td} whitespace-normal! min-w-40`}>{r.pending_months || '—'}</td>
                      <td className={`${td} text-right font-bold text-rose-700`}>{rupees(r.overdue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function FeesPage() {
  const params = useSearchParams();
  const { me } = useMg();
  const initial = params.get('tab');
  const [tab, setTab] = useState<Tab>(initial === 'dues' || initial === 'defaulters' ? initial : 'collection');
  const [classId, setClassId] = useState('');

  if (me && !me.feesEnabled) return <Notice kind="info">The Fees module is off for this school.</Notice>;

  return (
    <div className="space-y-5">
      <PageTitle title="Fees" sub="Collection, dues and defaulters (view only)" />
      <Tabs<Tab> value={tab} onChange={setTab} items={[
        { value: 'collection', label: 'Collection' }, { value: 'dues', label: 'Dues (class-wise)' }, { value: 'defaulters', label: 'Defaulters' },
      ]} />
      {tab === 'collection' && <CollectionTab />}
      {tab === 'dues' && <DuesTab onClass={(id) => { setClassId(id); setTab('defaulters'); }} />}
      {tab === 'defaulters' && <DefaultersTab classId={classId} setClassId={setClassId} />}
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={null}><FeesPage /></Suspense>;
}
