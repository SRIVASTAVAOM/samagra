'use client';

/** Management: who made which student / staff / admin / management ID inactive or active, and when. */
import React, { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api';
import { Card, Empty, Notice, PageTitle, Tabs, errText, fmtDateTime, qs } from '../_components/shared';

type Filter = 'ALL' | 'STUDENT' | 'STAFF' | 'ADMIN' | 'MANAGEMENT';
type Row = {
  id: number; user_name: string | null; user_identifier: string | null; user_role: string; action: string;
  target_type: string; target_name: string | null; target_ref: string | null; reason: string | null; created_at: string;
};
const ACTION: Record<string, string> = {
  INACTIVE: 'Made inactive', ACTIVE: 'Made active', CREATE: 'ID created', UPDATE: 'Details updated', PASSWORD_RESET: 'Password reset',
};
const TYPE: Record<string, string> = { STUDENT: 'Student', STAFF: 'Staff', ADMIN: 'Admin ID', MANAGEMENT: 'Management ID' };

export default function LogsPage() {
  const [filter, setFilter] = useState<Filter>('ALL');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        setRows(await apiRequest<Row[]>(`/management/logs${qs({ targetType: filter === 'ALL' ? undefined : filter, limit: 300 })}`));
        setError(null);
      } catch (e) { setError(errText(e)); }
    }, 0);
    return () => clearTimeout(t);
  }, [filter]);

  return (
    <div className="space-y-4">
      <PageTitle title="Activity log" sub="Every active / inactive change: who, whom, when and why" />
      <Tabs<Filter> value={filter} onChange={setFilter} items={[
        { value: 'ALL', label: 'All' }, { value: 'STUDENT', label: 'Students' }, { value: 'STAFF', label: 'Staff' },
        { value: 'ADMIN', label: 'Admin IDs' }, { value: 'MANAGEMENT', label: 'Management IDs' },
      ]} />
      {error && <Notice kind="error">{error}</Notice>}
      {rows && (
        <Card className="overflow-hidden">
          {rows.length === 0 ? <Empty>No entries yet</Empty> : (
            <ul className="divide-y divide-slate-100">
              {rows.map((r) => (
                <li key={r.id} className="p-3 sm:px-4 text-sm">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${r.action === 'INACTIVE' ? 'bg-rose-50 text-rose-700' : r.action === 'ACTIVE' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                      {ACTION[r.action] ?? r.action}
                    </span>
                    <span className="text-xs text-slate-500">{TYPE[r.target_type] ?? r.target_type}</span>
                    <span className="font-semibold text-slate-900">{r.target_name}</span>
                    {r.target_ref && <span className="text-xs font-mono text-slate-500">({r.target_ref})</span>}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {fmtDateTime(r.created_at)} · by <b className="text-slate-700">{r.user_name || r.user_identifier}</b>
                    {r.user_identifier ? <span className="font-mono"> ({r.user_identifier})</span> : null}
                    {r.user_role === 'SUPER_ADMIN' ? ' · Super Admin' : ''}
                  </div>
                  {r.reason && <div className="text-xs text-slate-600 mt-1 italic">Reason: {r.reason}</div>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
