'use client';

/** Management: students of the session by status (Active / New / TC / Left / Inactive), with inactive / active. */
import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import StatusDialog, { type StatusTarget } from '../_components/StatusDialog';
import {
  Card, Empty, Notice, PageTitle, StatusBadge, Tabs, btnGhost, errText, fmtDate, inputCls, num, qs, useMg,
} from '../_components/shared';

type Status = 'ACTIVE' | 'NEW' | 'TC' | 'LEFT' | 'INACTIVE' | 'ALL';
const STATUSES: Status[] = ['ACTIVE', 'NEW', 'TC', 'LEFT', 'INACTIVE', 'ALL'];
type Row = {
  id: string; adm_no: string; name: string; father_name: string | null; phone: string | null; class: string; section: string | null;
  admission_date: string | null; is_new_admission: boolean; exit_status: 'TC' | 'LEFT' | 'PASSED_OUT' | null; exit_date: string | null; is_active: boolean;
};
type ClassOpt = { id: string; name: string };
const PAGE = 50;

function StudentsPage() {
  const params = useSearchParams();
  const { sessionId } = useMg();
  const s0 = params.get('status') as Status | null;
  const [status, setStatus] = useState<Status>(s0 && STATUSES.includes(s0) ? s0 : 'ACTIVE');
  const [classId, setClassId] = useState(params.get('classId') || '');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [classes, setClasses] = useState<ClassOpt[]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [target, setTarget] = useState<StatusTarget | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const t = setTimeout(async () => {
      try { setClasses(await apiRequest<ClassOpt[]>(`/management/classes${qs({ sessionId })}`)); } catch { /* filter only */ }
    }, 0);
    return () => clearTimeout(t);
  }, [sessionId]);

  useEffect(() => {
    const t = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const r = await apiRequest<{ total: number; rows: Row[] }>(
          `/management/students${qs({ sessionId, status, classId, search: query, page, pageSize: PAGE })}`);
        setRows(r.rows); setTotal(r.total); setError(null);
      } catch (e) { setError(errText(e)); }
    }, 0);
    return () => clearTimeout(t);
  }, [sessionId, status, classId, query, page, reload]);

  const pages = Math.max(1, Math.ceil(total / PAGE));
  const exitLabel = (r: Row) => r.exit_status === 'TC' ? 'TC' : r.exit_status === 'LEFT' ? 'Left' : r.exit_status === 'PASSED_OUT' ? 'Passed out' : null;

  return (
    <div className="space-y-4">
      <PageTitle title="Students" sub="Session ke students. Inactive karne par student ka login turant band ho jata hai." />
      <Tabs<Status> value={status} onChange={(v) => { setStatus(v); setPage(1); }} items={[
        { value: 'ACTIVE', label: 'Active' }, { value: 'NEW', label: 'New admission' }, { value: 'TC', label: 'TC' },
        { value: 'LEFT', label: 'Left / passed out' }, { value: 'INACTIVE', label: 'Inactive' }, { value: 'ALL', label: 'Sab' },
      ]} />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input className={`${inputCls} sm:col-span-2`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Naam, admission no. ya father name se search" />
        <select className={inputCls} value={classId} onChange={(e) => { setClassId(e.target.value); setPage(1); }}>
          <option value="">Sab classes</option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {notice && <Notice kind="ok">{notice}</Notice>}

      {rows && (
        <>
          <div className="text-sm text-slate-600"><b className="text-slate-900">{num(total)}</b> students</div>
          <Card className="overflow-hidden">
            {rows.length === 0 ? <Empty>Koi student nahi mila</Empty> : (
              <ul className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <li key={r.id} className="p-3 sm:px-4 flex flex-wrap sm:flex-nowrap items-center gap-3">
                    <div className="flex-1 min-w-[12rem]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{r.name}</span>
                        {r.is_new_admission && !r.exit_status && <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700">NEW</span>}
                        {exitLabel(r) && <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700">{exitLabel(r)}{r.exit_date ? ` · ${fmtDate(r.exit_date)}` : ''}</span>}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        <span className="font-mono">{r.adm_no}</span> · {r.class}{r.section ? ` - ${r.section}` : ''}
                        {r.father_name ? ` · ${r.father_name}` : ''}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Admission: {fmtDate(r.admission_date)}{r.phone ? <> · <a href={`tel:${r.phone}`} className="text-indigo-600">{r.phone}</a></> : null}
                      </div>
                    </div>
                    <StatusBadge active={r.is_active} />
                    <button className={`${r.is_active ? 'bg-rose-50 hover:bg-rose-100 text-rose-700' : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700'} px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer`}
                      onClick={() => { setNotice(null); setTarget({ url: `/management/students/${r.id}/status`, name: r.name, ref: r.adm_no, kind: 'Student', isActive: r.is_active }); }}>
                      {r.is_active ? 'Inactive karo' : 'Active karo'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {pages > 1 && (
            <div className="flex items-center justify-center gap-2 text-xs">
              <button className={btnGhost} disabled={page <= 1} onClick={() => setPage(page - 1)}>Pichhla</button>
              <span className="text-slate-500">Page {page} / {pages}</span>
              <button className={btnGhost} disabled={page >= pages} onClick={() => setPage(page + 1)}>Agla</button>
            </div>
          )}
        </>
      )}

      {target && (
        <StatusDialog target={target} onClose={() => setTarget(null)}
          onDone={(m) => { setTarget(null); setNotice(m); setReload((x) => x + 1); }} />
      )}
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={null}><StudentsPage /></Suspense>;
}
