'use client';

import React from 'react';
import { apiRequest } from '@/lib/api';
import { btnSecondary, card, errText, fmtDateTime, Msg, Notice, td, th } from './shared';

type Backup = { id: number; reason: string; title: string; slot_count: number; substitution_count: number; sections: number; created_at: string; restored_at: string | null; session: string; is_current: boolean; created_by_name: string | null };

export function BackupsTab() {
  const [rows, setRows] = React.useState<Backup[] | null>(null);
  const [msg, setMsg] = React.useState<Msg>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(async () => { try { setRows(await apiRequest<Backup[]>('/timetable-generation/backups')); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not load backups') }); } }, []);
  React.useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);
  const restore = async (b: Backup) => {
    if (!window.confirm(`Bring back the Class Timetable of ${b.sections} classes as it was on ${fmtDateTime(b.created_at)}? The present one is kept as another backup.`)) return;
    setBusy(true); setMsg(null);
    try { const r = await apiRequest<{ restored: number }>(`/timetable-generation/backups/${b.id}/restore`, { method: 'POST', body: '{}' }); setMsg({ type: 'ok', text: `Restored. ${r.restored} periods are back in the Class Timetable.` }); await load(); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not restore') }); }
    setBusy(false);
  };
  return (
    <div className="space-y-4"><Notice msg={msg} />
      <div className={`${card} overflow-x-auto`}><table className="w-full"><thead><tr><th className={th}>Kept on</th><th className={th}>What</th><th className={th}>Classes</th><th className={th}>Periods</th><th className={th}>Substitutions</th><th className={th}>By</th><th /></tr></thead>
        <tbody>{rows?.map((b) => (
          <tr key={b.id} className="border-t border-slate-100"><td className={`${td} whitespace-nowrap`}>{fmtDateTime(b.created_at)}</td><td className={td}>{b.title}{b.restored_at && <span className="block text-xs text-slate-500">Restored {fmtDateTime(b.restored_at)}</span>}</td><td className={td}>{b.sections}</td><td className={td}>{b.slot_count}</td><td className={td}>{b.substitution_count}</td><td className={td}>{b.created_by_name ?? ''}</td>
            <td className={td}>{b.is_current ? <button type="button" className={`${btnSecondary} h-8`} disabled={busy} onClick={() => void restore(b)}>Restore</button> : <span className="text-xs text-slate-500">{b.session}</span>}</td></tr>))}
          {rows?.length === 0 && <tr><td colSpan={7} className={`${td} py-6 text-center text-slate-500`}>A backup is made each time you publish.</td></tr>}</tbody></table></div></div>
  );
}

type LogRow = { id: number; message: string; created_at: string; user_name: string | null };
export function ActivityTab() {
  const [rows, setRows] = React.useState<LogRow[] | null>(null);
  const [msg, setMsg] = React.useState<Msg>(null);
  React.useEffect(() => { const t = setTimeout(async () => { try { setRows(await apiRequest<LogRow[]>('/timetable-generation/logs')); } catch (e) { setMsg({ type: 'err', text: errText(e, 'Could not load the activity') }); } }, 0); return () => clearTimeout(t); }, []);
  return (
    <div className="space-y-4"><Notice msg={msg} />
      <div className={`${card} overflow-x-auto`}><table className="w-full"><thead><tr><th className={th}>When</th><th className={th}>Who</th><th className={th}>What</th></tr></thead>
        <tbody>{rows?.map((r) => <tr key={r.id} className="border-t border-slate-100"><td className={`${td} whitespace-nowrap`}>{fmtDateTime(r.created_at)}</td><td className={td}>{r.user_name}</td><td className={td}>{r.message}</td></tr>)}
          {rows?.length === 0 && <tr><td colSpan={3} className={`${td} py-6 text-center text-slate-500`}>Nothing yet.</td></tr>}</tbody></table></div></div>
  );
}
