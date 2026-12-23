'use client';

/** Management: school admin IDs, inactive / active (warning popup before the last active admin goes off). */
import React, { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api';
import StatusDialog, { type StatusTarget } from '../_components/StatusDialog';
import { Card, Empty, Mark, Notice, PageTitle, StatusBadge, StatusButton, errText } from '../_components/shared';

type Row = { id: string; identifier: string; email: string | null; phone: string | null; name: string; designation: string | null; full_access: boolean; is_active: boolean };

export default function AdminsPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [target, setTarget] = useState<StatusTarget | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const t = setTimeout(async () => {
      try { setRows(await apiRequest<Row[]>('/management/admins')); setError(null); }
      catch (e) { setError(errText(e)); }
    }, 0);
    return () => clearTimeout(t);
  }, [reload]);

  const activeCount = (rows ?? []).filter((r) => r.is_active).length;

  return (
    <div className="space-y-5">
      <PageTitle title="Admin IDs" sub="School admin logins. Making one inactive stops its login immediately." />
      {rows && activeCount <= 1 && (
        <Notice kind="info">The school has only {activeCount} active admin. You will see a warning before making it inactive.</Notice>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {notice && <Notice kind="ok">{notice}</Notice>}
      {rows && (
        <Card className="overflow-hidden">
          {rows.length === 0 ? <Empty>No admin IDs</Empty> : (
            <ul className="divide-y divide-slate-200">
              {rows.map((r) => (
                <li key={r.id} className="px-4 py-3.5 grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_6rem_8.5rem] items-center gap-x-4 gap-y-2.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{r.name}</span>
                      <Mark>{r.full_access ? 'Full access' : 'Limited'}</Mark>
                    </div>
                    <div className="text-sm text-slate-600 mt-0.5 break-words">{r.identifier}{r.designation ? `, ${r.designation}` : ''}</div>
                  </div>
                  <div className="text-sm text-slate-600 break-words row-start-2 md:row-start-auto">{r.phone && <div>{r.phone}</div>}{r.email && <div>{r.email}</div>}</div>
                  <div className="justify-self-end md:justify-self-start"><StatusBadge active={r.is_active} /></div>
                  <div className="justify-self-end">
                    <StatusButton active={r.is_active} name={r.name}
                      onClick={() => { setNotice(null); setTarget({ url: `/management/admins/${r.id}/status`, name: r.name, ref: r.identifier, kind: 'Admin ID', isActive: r.is_active }); }} />
                  </div>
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
