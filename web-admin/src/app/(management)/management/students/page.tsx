'use client';

/** Management: students of the session by status (Active / New / TC / Left / Inactive), with inactive / active. */
import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import StatusDialog, { type StatusTarget } from '../_components/StatusDialog';
import {
  Card, Empty, Mark, Notice, PageTitle, StatusBadge, StatusButton, Tabs, btnGhost, errText, fmtDate, inputCls, num, qs, useMg,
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
    <div className="space-y-5">
      <PageTitle title="Students" sub="Students in this session. Making a student inactive stops their login immediately." />
      <Tabs<Status> value={status} onChange={(v) => { setStatus(v); setPage(1); }} items={[
        { value: 'ACTIVE', label: 'Active' }, { value: 'NEW', label: 'New admission' }, { value: 'TC', label: 'TC' },
        { value: 'LEFT', label: 'Left / passed out' }, { value: 'INACTIVE', label: 'Inactive' }, { value: 'ALL', label: 'All' },
      ]} />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input className={`${inputCls} sm:col-span-2`} value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search students" placeholder="Search by name, admission no. or father name" />
        <select aria-label="Class" className={inputCls} value={classId} onChange={(e) => { setClassId(e.target.value); setPage(1); }}>
          <option value="">All classes</option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {notice && <Notice kind="ok">{notice}</Notice>}

      {rows && (
        <>
          <div className="text-sm text-slate-600"><b className="text-slate-900 tabular-nums">{num(total)}</b> students</div>
          <Card className="overflow-hidden">
            {rows.length === 0 ? <Empty>No students found</Empty> : (
              <ul className="divide-y divide-slate-200">
                {rows.map((r) => (
                  <li key={r.id} className="px-4 py-3.5 grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1.5fr)_minmax(0,.7fr)_minmax(0,1fr)_6rem_8.5rem] items-center gap-x-4 gap-y-2.5">
                    <div className="col-span-2 md:col-span-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">{r.name}</span>
                        {r.is_new_admission && !r.exit_status && <Mark tone="emerald">New</Mark>}
                        {exitLabel(r) && <Mark tone="amber">{exitLabel(r)}{r.exit_date ? `, ${fmtDate(r.exit_date)}` : ''}</Mark>}
                      </div>
                      <div className="text-sm text-slate-600 mt-0.5">{[r.adm_no, r.father_name].filter(Boolean).join(', ')}</div>
                    </div>
                    <div className="text-sm font-medium text-slate-900">{r.class}{r.section ? ` - ${r.section}` : ''}</div>
                    <div className="text-sm text-slate-600 justify-self-end text-right md:justify-self-start md:text-left">
                      {r.phone && <a href={`tel:${r.phone}`} className="text-blue-700 hover:underline">{r.phone}</a>}
                      <div>Admitted {fmtDate(r.admission_date)}</div>
                    </div>
                    <div><StatusBadge active={r.is_active} /></div>
                    <div className="justify-self-end">
                      <StatusButton active={r.is_active} name={r.name}
                        onClick={() => { setNotice(null); setTarget({ url: `/management/students/${r.id}/status`, name: r.name, ref: r.adm_no, kind: 'Student', isActive: r.is_active }); }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {pages > 1 && (
            <div className="flex items-center justify-center gap-3 text-sm">
              <button className={btnGhost} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
              <span className="text-slate-600 tabular-nums">Page {page} / {pages}</span>
              <button className={btnGhost} disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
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
