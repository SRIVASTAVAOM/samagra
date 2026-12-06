'use client';

/**
 * Session Master: add academic sessions, mark them active/inactive, switch the
 * current session, and see the change log (what, who, when) on the same page.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { feeApi, fmtDate } from '@/lib/feeApi';
import {
  Btn, Empty, Field, Input, Notice, PageHeader, Panel, Select, Tag, cx, useDialog, useToast, ToastProvider, DialogProvider,
} from '@/components/fees/ui';

interface Session { id: string; label: string; start_date: string; end_date: string; is_current: boolean; is_active: boolean; students: number; receipts: number }
interface Log { id: number; action: string; message: string; changed_at: string; changed_by_name: string }

const ACTION_LABEL: Record<string, [string, 'ok' | 'bad' | 'info' | 'neutral']> = {
  ADD: ['Added', 'info'], ACTIVATE: ['Active', 'ok'], DEACTIVATE: ['Inactive', 'bad'], SWITCH: ['Switched', 'neutral'],
};

const dateTime = (v: string) => new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
}).format(new Date(v));

export default function SessionMasterPage() {
  return (
    <ToastProvider>
      <DialogProvider>
        <SessionMaster />
      </DialogProvider>
    </ToastProvider>
  );
}

function SessionMaster() {
  const toast = useToast();
  const ask = useDialog();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [logs, setLogs] = useState<Log[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [switchTo, setSwitchTo] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, l] = await Promise.all([feeApi<Session[]>('GET', '/sessions'), feeApi<Log[]>('GET', '/sessions/logs')]);
      setSessions(s); setLogs(l); setError(null);
      setSwitchTo(s.find((x) => x.is_current)?.id ?? '');
    } catch (e: any) {
      setError(e.statusCode === 404 ? 'Session Master is not available on the server yet. Deploy the latest backend, then reload this page.' : e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const current = sessions?.find((s) => s.is_current);
  const target = sessions?.find((s) => s.id === switchTo);

  const doSwitch = async () => {
    if (!target || target.is_current) return;
    const ok = await ask({
      heading: 'Switch current session',
      text: <>Make <b>{target.label}</b> the current session{current ? <> instead of <b>{current.label}</b></> : null}? Fee collection, attendance and other screens will open {target.label} by default.</>,
      confirm: 'Switch session',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await feeApi('POST', `/sessions/${target.id}/make-current`);
      // Reload so the header and every screen open the new current session
      try { localStorage.removeItem('samagra_fee_year'); } catch { /* ignore */ }
      toast(`${target.label} is now the current session`);
      window.location.reload();
    }
    catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };

  const toggle = async (s: Session) => {
    setBusy(true);
    try { await feeApi('PATCH', `/sessions/${s.id}`, { isActive: !s.is_active }); toast(`${s.label} marked ${s.is_active ? 'inactive' : 'active'}`); await load(); }
    catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };

  if (error) return (<><PageHeader title="Session Master" /><Notice kind="error">{error}</Notice></>);

  return (
    <>
      <PageHeader title="Session Master" sub="Add academic sessions, keep them active or inactive, and switch the current session." />
      <div className="grid gap-4 lg:grid-cols-2 mb-4 items-start">
        <Panel title="Current session">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Session" className="min-w-48 flex-1">
              <Select value={switchTo} onChange={(e) => setSwitchTo(e.target.value)} disabled={!sessions?.length}>
                {!current && <option value="">Select session</option>}
                {(sessions ?? []).filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.label}{s.is_current ? ' (current)' : ''}</option>)}
              </Select>
            </Field>
            <Btn kind="primary" disabled={busy || !target || target.is_current} onClick={doSwitch}>Switch</Btn>
          </div>
          <p className="mt-2 text-xs text-slate-500">Only active sessions can be made current. Current session: <b>{current?.label ?? 'none'}</b></p>
        </Panel>
        <AddSession onAdded={load} />
      </div>

      <Panel title="Sessions" bodyClass="p-0" className="mb-4">
        {!sessions ? <Empty>Loading…</Empty> : !sessions.length ? <Empty>No sessions yet. Add the first session above.</Empty> : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                <th className="px-4 py-2 font-medium">Session</th>
                <th className="px-3 py-2 font-medium">Start date</th>
                <th className="px-3 py-2 font-medium">End date</th>
                <th className="px-3 py-2 font-medium text-right">Students</th>
                <th className="px-3 py-2 font-medium text-right">Receipts</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id} className={cx('border-b border-slate-100 last:border-0', !s.is_active && 'text-slate-400')}>
                  <td className="px-4 py-2 font-medium">{s.label} {s.is_current && <Tag tone="ok">Current</Tag>}</td>
                  <td className="px-3 py-2">{fmtDate(s.start_date)}</td>
                  <td className="px-3 py-2">{fmtDate(s.end_date)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{s.students}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{s.receipts}</td>
                  <td className="px-4 py-2">
                    <label className={cx('inline-flex items-center gap-2', s.is_current ? 'cursor-not-allowed' : 'cursor-pointer')}
                      title={s.is_current ? 'The current session is always active' : undefined}>
                      <button type="button" role="switch" aria-checked={s.is_active} aria-label={`${s.label} active`} disabled={busy || s.is_current}
                        onClick={() => toggle(s)}
                        className={cx('relative h-5 w-9 rounded-full transition-colors disabled:opacity-60', s.is_active ? 'bg-emerald-500' : 'bg-slate-300')}>
                        <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', s.is_active ? 'left-[18px]' : 'left-0.5')} />
                      </button>
                      <span className={cx('text-xs font-medium', s.is_active ? 'text-emerald-700' : 'text-slate-500')}>{s.is_active ? 'Active' : 'Inactive'}</span>
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <Panel title="Change log" bodyClass="p-0">
        {!logs.length ? <Empty>No changes yet.</Empty> : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                <th className="px-4 py-2 font-medium">Date &amp; time</th>
                <th className="px-3 py-2 font-medium">Changed by</th>
                <th className="px-3 py-2 font-medium">Action</th>
                <th className="px-4 py-2 font-medium">Change</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => {
                const [label, tone] = ACTION_LABEL[l.action] ?? [l.action, 'neutral'];
                return (
                  <tr key={l.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-2 whitespace-nowrap tabular-nums text-slate-600">{dateTime(l.changed_at)}</td>
                    <td className="px-3 py-2">{l.changed_by_name}</td>
                    <td className="px-3 py-2"><Tag tone={tone}>{label}</Tag></td>
                    <td className="px-4 py-2">{l.message}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}

function AddSession({ onAdded }: { onAdded: () => Promise<void> }) {
  const toast = useToast();
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const auto = start && end ? `${start.slice(0, 4)}-${end.slice(0, 4)}` : '';

  // Typical session: 1 April to 31 March of the next year
  const pickStart = (v: string) => {
    setStart(v);
    if (v && !end) {
      const d = new Date(`${v}T00:00:00Z`);
      d.setUTCFullYear(d.getUTCFullYear() + 1); d.setUTCDate(d.getUTCDate() - 1);
      setEnd(d.toISOString().slice(0, 10));
    }
  };

  const add = async () => {
    setBusy(true);
    try {
      const y: any = await feeApi('POST', '/sessions', { startDate: start, endDate: end, ...(label.trim() ? { label: label.trim() } : {}) });
      toast(`Session ${y.label} added`);
      setStart(''); setEnd(''); setLabel('');
      await onAdded();
    } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };

  return (
    <Panel title="Add session">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Start date"><Input type="date" value={start} onChange={(e) => pickStart(e.target.value)} /></Field>
        <Field label="End date"><Input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} /></Field>
        <Field label="Session name"><Input value={label} maxLength={50} placeholder={auto || 'e.g. 2027-2028'} onChange={(e) => setLabel(e.target.value)} /></Field>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-xs text-slate-500">The name is filled from the dates if left empty. A new session is not made current automatically.</p>
        <Btn kind="primary" disabled={busy || !start || !end} onClick={add}>{busy ? 'Adding…' : 'Add session'}</Btn>
      </div>
    </Panel>
  );
}
