'use client';

/** Management: staff list, designation-wise count, inactive / active. */
import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import StatusDialog, { type StatusTarget } from '../_components/StatusDialog';
import { Card, Empty, Notice, PageTitle, Stat, StatusBadge, Tabs, errText, fmtDate, inputCls, num, qs } from '../_components/shared';

type Status = 'ACTIVE' | 'INACTIVE' | 'ALL';
type Row = {
  id: string; name: string; employee_code: string | null; designation: string | null; department: string | null;
  phone: string | null; joining_date: string | null; identifier: string; is_active: boolean; is_admin: boolean;
};
type Data = { totals: { active: number; inactive: number }; byDesignation: Array<{ designation: string; count: number }>; rows: Row[] };

function StaffPage() {
  const params = useSearchParams();
  const s0 = params.get('status');
  const [status, setStatus] = useState<Status>(s0 === 'INACTIVE' || s0 === 'ALL' ? s0 : 'ACTIVE');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [target, setTarget] = useState<StatusTarget | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const t = setTimeout(async () => {
      try { setData(await apiRequest<Data>(`/management/staff${qs({ status, search: query })}`)); setError(null); }
      catch (e) { setError(errText(e)); }
    }, 0);
    return () => clearTimeout(t);
  }, [status, query, reload]);

  return (
    <div className="space-y-4">
      <PageTitle title="Staff" sub="Inactive karne par staff ka login turant band ho jata hai." />
      {data && (
        <div className="grid grid-cols-2 gap-2.5">
          <Stat label="Active staff" value={num(data.totals.active)} tone="indigo" onClick={() => setStatus('ACTIVE')} />
          <Stat label="Inactive staff" value={num(data.totals.inactive)} tone="rose" onClick={() => setStatus('INACTIVE')} />
        </div>
      )}
      {data && data.byDesignation.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {data.byDesignation.map((d) => (
            <span key={d.designation} className="px-2.5 py-1 rounded-full bg-white border border-slate-200 text-xs text-slate-600">
              {d.designation} <b className="text-slate-900">{num(d.count)}</b>
            </span>
          ))}
        </div>
      )}
      <Tabs<Status> value={status} onChange={setStatus} items={[
        { value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }, { value: 'ALL', label: 'Sab' },
      ]} />
      <input className={inputCls} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Naam, employee code ya designation se search" />
      {error && <Notice kind="error">{error}</Notice>}
      {notice && <Notice kind="ok">{notice}</Notice>}
      {data && (
        <Card className="overflow-hidden">
          {data.rows.length === 0 ? <Empty>Koi staff nahi mila</Empty> : (
            <ul className="divide-y divide-slate-100">
              {data.rows.map((r) => (
                <li key={r.id} className="p-3 sm:px-4 flex flex-wrap sm:flex-nowrap items-center gap-3">
                  <div className="flex-1 min-w-[12rem]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-900">{r.name}</span>
                      {r.is_admin && <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700">ADMIN</span>}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {r.employee_code ? <span className="font-mono">{r.employee_code}</span> : null}
                      {r.designation ? ` · ${r.designation}` : ''}{r.department ? ` · ${r.department}` : ''}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Joining: {fmtDate(r.joining_date)}{r.phone ? <> · <a href={`tel:${r.phone}`} className="text-indigo-600">{r.phone}</a></> : null}
                    </div>
                  </div>
                  <StatusBadge active={r.is_active} />
                  <button className={`${r.is_active ? 'bg-rose-50 hover:bg-rose-100 text-rose-700' : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700'} px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer`}
                    onClick={() => { setNotice(null); setTarget({ url: `/management/staff/${r.id}/status`, name: r.name, ref: r.employee_code, kind: 'Staff', isActive: r.is_active }); }}>
                    {r.is_active ? 'Inactive karo' : 'Active karo'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {target && (
        <StatusDialog target={target} onClose={() => setTarget(null)}
          onDone={(m) => { setTarget(null); setNotice(m); setReload((x) => x + 1); }} />
      )}
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={null}><StaffPage /></Suspense>;
}
