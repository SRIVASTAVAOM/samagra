'use client';

/**
 * Masters → Class & Section: the school's classes in order, the sections of each
 * class, active / inactive, and the change log. Admission, Excel import and bulk
 * upload accept only these names. Nothing is deleted: classes and sections are
 * made inactive instead.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus } from 'lucide-react';
import { API_BASE_URL, ApiError, clearSession } from '@/lib/api';
import {
  Btn, Empty, Field, Input, Notice, PageHeader, Panel, Tag, cx, useDialog, useToast, ToastProvider, DialogProvider,
} from '@/components/fees/ui';

interface Section { id: string; name: string; is_active: boolean; students: number }
interface Cls { id: string; name: string; is_active: boolean; sort_order: number | null; sections: Section[]; students: number }
interface Log { id: number; action: string; message: string; changed_at: string; changed_by_name: string }
interface Master { session: string | null; classes: Cls[]; logs: Log[] }

const ACTION_LABEL: Record<string, [string, 'ok' | 'bad' | 'info' | 'neutral' | 'hold']> = {
  ADD_CLASS: ['Added', 'info'], ADD_SECTION: ['Section', 'info'], RENAME: ['Renamed', 'neutral'], ORDER: ['Order', 'hold'],
  ACTIVATE: ['Active', 'ok'], DEACTIVATE: ['Inactive', 'bad'],
};

const dateTime = (v: string) => new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
}).format(new Date(v));
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

async function api<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, body?: unknown): Promise<T> {
  let t: string | null = null;
  try { t = localStorage.getItem('school_erp_token'); } catch { /* ignore */ }
  const res = await fetch(`${API_BASE_URL}/class-master${path}`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t ?? ''}` }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) { clearSession(); window.location.assign('/login'); }
    const details = json.details as { message: string }[] | undefined;
    throw new ApiError(Array.isArray(details) && details.length ? details.map((d) => d.message).join('. ') : json.error || `Request failed (${res.status})`, res.status, json.details);
  }
  return (json.data !== undefined ? json.data : json) as T;
}

export default function ClassMasterPage() {
  return (
    <ToastProvider>
      <DialogProvider>
        <ClassMaster />
      </DialogProvider>
    </ToastProvider>
  );
}

function ClassMaster() {
  const toast = useToast();
  const ask = useDialog();
  const [data, setData] = useState<Master | null>(null);
  const [order, setOrder] = useState<Cls[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((p: Promise<Master>) => p.then((m) => { setData(m); setOrder(m.classes); setError(null); }).catch((e: unknown) => {
    setError(e instanceof ApiError && e.statusCode === 404 ? 'Class & Section master is not available on the server yet. Deploy the latest backend, then reload this page.' : errText(e));
  }), []);
  const load = useCallback(() => apply(api<Master>('GET', '')), [apply]);
  useEffect(() => { apply(api<Master>('GET', '')); }, [apply]);

  const orderChanged = useMemo(() => !!data && order.map((c) => c.id).join() !== data.classes.map((c) => c.id).join(), [data, order]);
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
  };

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true);
    try { await fn(); toast(msg); await load(); } catch (e) { toast(errText(e), true); } finally { setBusy(false); }
  };

  const saveOrder = () => run(() => api('PUT', '/order', { classIds: order.map((c) => c.id) }), 'Class order saved');

  const rename = async (kind: 'class' | 'section', id: string, current: string, of?: string) => {
    const v = await ask({
      heading: kind === 'class' ? `Rename class ${current}` : `Rename section ${current} of ${of}`,
      text: 'Students, fees and reports keep working with the new name. Excel files must use the new name from now on.',
      fields: [{ name: 'name', label: kind === 'class' ? 'Class name' : 'Section name', value: current, required: true }], confirm: 'Rename',
    });
    if (!v || v.name.trim() === current) return;
    await run(() => api('PUT', kind === 'class' ? `/${id}` : `/sections/${id}`, { name: v.name }), `Renamed to ${v.name.trim()}`);
  };

  const addSection = async (c: Cls) => {
    const v = await ask({ heading: `Add section to ${c.name}`, fields: [{ name: 'name', label: 'Section name', required: true, placeholder: 'e.g. C' }], confirm: 'Add section' });
    if (!v) return;
    await run(() => api('POST', `/${c.id}/sections`, { name: v.name }), `Section ${v.name.trim()} added to ${c.name}`);
  };

  const toggleClass = async (c: Cls) => {
    if (c.is_active) {
      const ok = await ask({
        heading: `Make ${c.name} inactive`,
        text: <>No new admission, Excel import, bulk upload or promotion will go into <b>{c.name}</b>. Its {c.students} current student{c.students === 1 ? '' : 's'} and old data stay as they are.</>,
        confirm: 'Make inactive', danger: true,
      });
      if (!ok) return;
    }
    await run(() => api('PATCH', `/${c.id}/status`, { isActive: !c.is_active }), `${c.name} marked ${c.is_active ? 'inactive' : 'active'}`);
  };

  const toggleSection = async (c: Cls, s: Section) => {
    if (s.is_active) {
      const ok = await ask({
        heading: `Make section ${s.name} of ${c.name} inactive`,
        text: <>No new student will go into <b>{c.name} {s.name}</b>. Its {s.students} current student{s.students === 1 ? '' : 's'} stay as they are.</>,
        confirm: 'Make inactive', danger: true,
      });
      if (!ok) return;
    }
    await run(() => api('PATCH', `/sections/${s.id}/status`, { isActive: !s.is_active }), `Section ${s.name} of ${c.name} marked ${s.is_active ? 'inactive' : 'active'}`);
  };

  if (error) return (<><PageHeader title="Class & Section" /><Notice kind="error">{error}</Notice></>);

  const activeOrder = order.filter((c) => c.is_active);
  const nextOf = (c: Cls) => {
    if (!c.is_active) return '';
    const i = activeOrder.findIndex((x) => x.id === c.id);
    return activeOrder[i + 1]?.name ?? 'Passed Out';
  };

  return (
    <>
      <PageHeader title="Class & Section" sub="Classes of the school in order and the sections of each class. Admission, Excel import and bulk upload accept only these names." />
      <AddClass onAdded={load} />

      <Panel
        title={`Classes${data?.session ? ` · students of ${data.session}` : ''}`}
        bodyClass="p-0"
        className="mb-4"
        actions={orderChanged ? (
          <div className="flex items-center gap-2">
            <Btn size="sm" onClick={() => data && setOrder(data.classes)} disabled={busy}>Undo</Btn>
            <Btn size="sm" kind="primary" onClick={saveOrder} disabled={busy}>Save order</Btn>
          </div>
        ) : undefined}
      >
        {!data ? <Empty>Loading…</Empty> : !order.length ? <Empty>No classes yet. Add the first class above.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                  <th className="px-4 py-2 font-medium w-14">Order</th>
                  <th className="px-3 py-2 font-medium">Class</th>
                  <th className="px-3 py-2 font-medium">Sections</th>
                  <th className="px-3 py-2 font-medium text-right">Students</th>
                  <th className="px-3 py-2 font-medium">Promoted to</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium text-right">Move</th>
                </tr>
              </thead>
              <tbody>
                {order.map((c, i) => (
                  <tr key={c.id} className={cx('border-b border-slate-100 last:border-0 align-top', !c.is_active && 'bg-slate-50 text-slate-400')}>
                    <td className="px-4 py-2.5 tabular-nums text-xs text-slate-400">{i + 1}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5 font-semibold">
                        {c.name}
                        <button type="button" aria-label={`Rename ${c.name}`} title="Rename" disabled={busy} onClick={() => rename('class', c.id, c.name)}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-[#4B49AC]"><Pencil size={13} /></button>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {c.sections.map((s) => (
                          <span key={s.id} className={cx('inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs',
                            s.is_active ? 'border-[#DCDDF5] bg-white text-slate-800' : 'border-slate-200 bg-slate-100 text-slate-400')}>
                            <b>{s.name}</b><span className="text-slate-400">· {s.students}</span>{!s.is_active && <span className="text-[10px] font-semibold">(inactive)</span>}
                            <button type="button" aria-label={`Rename section ${s.name} of ${c.name}`} title="Rename" disabled={busy}
                              onClick={() => rename('section', s.id, s.name, c.name)} className="rounded p-0.5 text-slate-400 hover:text-[#4B49AC]"><Pencil size={11} /></button>
                            <button type="button" disabled={busy} onClick={() => toggleSection(c, s)}
                              className={cx('rounded px-1 text-[10px] font-semibold', s.is_active ? 'text-rose-600 hover:bg-rose-50' : 'text-emerald-700 hover:bg-emerald-50')}>
                              {s.is_active ? 'Make inactive' : 'Make active'}
                            </button>
                          </span>
                        ))}
                        <button type="button" disabled={busy} onClick={() => addSection(c)}
                          className="inline-flex items-center gap-0.5 rounded-lg border border-dashed border-[#DCDDF5] px-2 py-0.5 text-xs font-semibold text-[#4B49AC] hover:bg-[#F5F7FF]">
                          <Plus size={12} /> Section
                        </button>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{c.students}</td>
                    <td className="px-3 py-2.5 text-xs text-slate-500">{c.is_active ? `→ ${nextOf(c)}` : '—'}</td>
                    <td className="px-3 py-2.5">
                      <button type="button" role="switch" aria-checked={c.is_active} aria-label={`${c.name} active`} disabled={busy} onClick={() => toggleClass(c)}
                        className={cx('relative h-5 w-9 rounded-full transition-colors disabled:opacity-60 align-middle', c.is_active ? 'bg-emerald-500' : 'bg-slate-300')}>
                        <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', c.is_active ? 'left-[18px]' : 'left-0.5')} />
                      </button>
                      <span className={cx('ml-2 text-xs font-medium', c.is_active ? 'text-emerald-700' : 'text-slate-500')}>{c.is_active ? 'Active' : 'Inactive'}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button type="button" aria-label={`Move ${c.name} up`} disabled={busy || i === 0} onClick={() => move(i, -1)}
                        className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowUp size={15} /></button>
                      <button type="button" aria-label={`Move ${c.name} down`} disabled={busy || i === order.length - 1} onClick={() => move(i, 1)}
                        className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowDown size={15} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {orderChanged && <p className="px-4 py-2 text-xs text-amber-700 bg-amber-50 border-t border-amber-100">Order changed. Click Save order to keep it.</p>}
      </Panel>

      <Panel title="Change log" bodyClass="p-0">
        {!data?.logs.length ? <Empty>No changes yet.</Empty> : (
          <div className="overflow-x-auto">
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
                {data.logs.map((l) => {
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
          </div>
        )}
      </Panel>
    </>
  );
}

function AddClass({ onAdded }: { onAdded: () => Promise<void> }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [sections, setSections] = useState('A');
  const [busy, setBusy] = useState(false);
  const list = sections.split(',').map((s) => s.trim()).filter(Boolean);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api('POST', '', { name, sections: list });
      toast(`${name.trim()} added`);
      setName(''); setSections('A');
      await onAdded();
    } catch (err) { toast(errText(err), true); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={add} className="mb-4">
      <Panel title="Add class">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Class name" className="min-w-48 flex-1">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Class 1, Nursery, LKG" maxLength={50} required />
          </Field>
          <Field label="Sections" hint="Separate with commas, e.g. A, B, C" className="min-w-48 flex-1">
            <Input value={sections} onChange={(e) => setSections(e.target.value)} placeholder="A, B, C" />
          </Field>
          <Btn type="submit" kind="primary" disabled={busy || !name.trim()}><Plus size={15} className="mr-1 inline" />Add class</Btn>
        </div>
        <p className="mt-2 text-xs text-slate-500">New classes are added at the end of the order. Use the arrows below to place them, then Save order.</p>
      </Panel>
    </form>
  );
}
