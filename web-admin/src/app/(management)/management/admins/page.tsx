'use client';

/** Management: school admin IDs, inactive / active (warning popup before the last active admin goes off). */
import React, { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api';
import StatusDialog, { type StatusTarget } from '../_components/StatusDialog';
import { Card, Empty, Notice, PageTitle, StatusBadge, errText } from '../_components/shared';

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
    <div className="space-y-4">
      <PageTitle title="Admin IDs" sub="School ke admin login. Inactive karne par login turant band ho jata hai." />
      {rows && activeCount <= 1 && (
        <Notice kind="info">School mein sirf {activeCount} active admin hai. Use inactive karne se pehle warning aayegi.</Notice>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {notice && <Notice kind="ok">{notice}</Notice>}
      {rows && (
        <Card className="overflow-hidden">
          {rows.length === 0 ? <Empty>Koi admin ID nahi</Empty> : (
            <ul className="divide-y divide-slate-100">
              {rows.map((r) => (
                <li key={r.id} className="p-3 sm:px-4 flex flex-wrap sm:flex-nowrap items-center gap-3">
                  <div className="flex-1 min-w-[12rem]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-900">{r.name}</span>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${r.full_access ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-600'}`}>
                        {r.full_access ? 'Full access' : 'Limited'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5"><span className="font-mono">{r.identifier}</span>{r.designation ? ` · ${r.designation}` : ''}</div>
                    {(r.phone || r.email) && <div className="text-[11px] text-slate-400 mt-0.5">{[r.phone, r.email].filter(Boolean).join(' · ')}</div>}
                  </div>
                  <StatusBadge active={r.is_active} />
                  <button className={`${r.is_active ? 'bg-rose-50 hover:bg-rose-100 text-rose-700' : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700'} px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer`}
                    onClick={() => { setNotice(null); setTarget({ url: `/management/admins/${r.id}/status`, name: r.name, ref: r.identifier, kind: 'Admin ID', isActive: r.is_active }); }}>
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
