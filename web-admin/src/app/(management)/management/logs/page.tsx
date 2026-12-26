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
    <div className="space-y-5">
      <PageTitle title="Activity log" sub="Every active / inactive change: who, whom, when and why" />
      <Tabs<Filter> value={filter} onChange={setFilter} items={[
        { value: 'ALL', label: 'All' }, { value: 'STUDENT', label: 'Students' }, { value: 'STAFF', label: 'Staff' },
        { value: 'ADMIN', label: 'Admin IDs' }, { value: 'MANAGEMENT', label: 'Management IDs' },
      ]} />
      {error && <Notice kind="error">{error}</Notice>}
      {rows && (
        <Card className="overflow-hidden">
          {rows.length === 0 ? <Empty>No entries yet</Empty> : (
            <ul className="divide-y divide-slate-200">
              {rows.map((r) => (
                <li key={r.id} className="px-4 py-3.5 text-sm grid md:grid-cols-[11rem_minmax(0,1fr)] gap-x-6 gap-y-1">
                  <time dateTime={r.created_at} className="text-slate-600 tabular-nums">{fmtDateTime(r.created_at)}</time>
                  <div>
                    <div className="text-slate-900">
                      <b className="font-semibold">{r.target_name}</b>
                      {r.target_ref && <span className="text-slate-600"> ({r.target_ref})</span>}
                      <span className={`ml-2 font-semibold ${r.action === 'INACTIVE' ? 'text-rose-700' : r.action === 'ACTIVE' ? 'text-emerald-700' : 'text-slate-700'}`}>{ACTION[r.action] ?? r.action}</span>
                    </div>
                    <div className="text-slate-600 mt-0.5">
                      {TYPE[r.target_type] ?? r.target_type}, changed by {r.user_name || r.user_identifier}
                      {r.user_name && r.user_identifier ? ` (${r.user_identifier})` : ''}
                      {r.user_role === 'SUPER_ADMIN' ? ', Super Admin' : ''}
                    </div>
                    {r.reason && <div className="text-slate-900 mt-1">Reason: {r.reason}</div>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
