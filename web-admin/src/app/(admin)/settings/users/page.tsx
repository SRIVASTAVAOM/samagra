'use client';

/**
 * Settings → Users & Roles: create school admin users with their own details
 * and choose the menus and sub-menus each one can open. Users are made
 * inactive, never deleted. Every change is logged on the same page.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyRound, Pencil, Plus, ShieldCheck, X } from 'lucide-react';
import { API_BASE_URL, ApiError, clearSession } from '@/lib/api';
import { clearMenuAccess, getMenuAccess, loadMenuAccess } from '@/lib/menuAccess';
import {
  Btn, Empty, Field, Input, Notice, PageHeader, Panel, Tag, cx, useDialog, useToast, ToastProvider, DialogProvider,
} from '@/components/fees/ui';

interface MenuItem { key: string; label: string }
interface MenuGroup { title: string; items: MenuItem[] }
interface AdminUser {
  id: string; username: string; email: string | null; mobile: string | null; is_active: boolean; full_name: string; designation: string | null;
  full_access: boolean; menu_access: string[]; legacy: boolean; is_self: boolean;
}
interface Log { id: number; action: string; message: string; changed_at: string; changed_by_name: string }
interface Form {
  id: string | null; fullName: string; designation: string; mobile: string; email: string; username: string; password: string;
  fullAccess: boolean; menuAccess: string[];
}

const ACTION_LABEL: Record<string, [string, 'ok' | 'bad' | 'info' | 'neutral' | 'hold']> = {
  CREATE: ['Created', 'info'], EDIT: ['Edited', 'neutral'], ACCESS: ['Access', 'hold'], ACTIVATE: ['Active', 'ok'], DEACTIVATE: ['Inactive', 'bad'], PASSWORD: ['Password', 'neutral'],
};

const dateTime = (v: string) => new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
}).format(new Date(v));

async function api<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, body?: unknown): Promise<T> {
  let t: string | null = null;
  try { t = localStorage.getItem('school_erp_token'); } catch { /* ignore */ }
  const res = await fetch(`${API_BASE_URL}/admin-users${path}`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t ?? ''}` }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) { clearSession(); window.location.assign('/login'); }
    throw new ApiError(json.error || `Request failed (${res.status})`, res.status, json.details);
  }
  return (json.data !== undefined ? json.data : json) as T;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const fetchAll = () => Promise.all([api<MenuGroup[]>('GET', '/menu'), api<AdminUser[]>('GET', ''), api<Log[]>('GET', '/logs')]);

const EMPTY: Form = { id: null, fullName: '', designation: '', mobile: '', email: '', username: '', password: '', fullAccess: false, menuAccess: [] };

export default function UsersPage() {
  return (
    <ToastProvider>
      <DialogProvider>
        <Users />
      </DialogProvider>
    </ToastProvider>
  );
}

function Users() {
  const toast = useToast();
  const ask = useDialog();
  const [menu, setMenu] = useState<MenuGroup[]>([]);
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [logs, setLogs] = useState<Log[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const mine = getMenuAccess();

  const apply = useCallback((p: Promise<[MenuGroup[], AdminUser[], Log[]]>) => p.then(([m, u, l]) => {
    setMenu(m); setUsers(u); setLogs(l); setError(null);
  }).catch((e: unknown) => {
    setError(e instanceof ApiError && e.statusCode === 404 ? 'Users & Roles is not available on the server yet. Deploy the latest backend, then reload this page.' : errText(e));
  }), []);
  const load = useCallback(() => apply(fetchAll()), [apply]);
  useEffect(() => { apply(fetchAll()); }, [apply]);

  const label = useMemo(() => new Map(menu.flatMap((g) => g.items.map((i) => [i.key, `${g.title} › ${i.label}`] as const))), [menu]);
  // A limited user can change only users who are limited too
  const canChange = (u: AdminUser) => mine.fullAccess || !u.full_access;

  const edit = (u: AdminUser) => setForm({
    id: u.id, fullName: u.full_name, designation: u.designation ?? '', mobile: u.mobile ?? '', email: u.email ?? '', username: u.username, password: '',
    fullAccess: u.full_access, menuAccess: u.full_access ? [] : u.menu_access,
  });

  const toggle = async (u: AdminUser) => {
    if (u.is_active) {
      const ok = await ask({ heading: 'Make user inactive', text: <><b>{u.full_name}</b> will not be able to sign in until made active again.</>, confirm: 'Make inactive', danger: true });
      if (!ok) return;
    }
    setBusy(true);
    try { await api('PATCH', `/${u.id}/status`, { isActive: !u.is_active }); toast(`${u.full_name} marked ${u.is_active ? 'inactive' : 'active'}`); await load(); }
    catch (e) { toast(errText(e), true); } finally { setBusy(false); }
  };

  const resetPassword = async (u: AdminUser) => {
    const v = await ask({
      heading: `Reset password: ${u.full_name}`, text: 'Set a new password of at least 8 characters and share it with the user.',
      fields: [{ name: 'password', label: 'New password', required: true }], confirm: 'Reset password',
    });
    if (!v) return;
    setBusy(true);
    try { await api('POST', `/${u.id}/reset-password`, { password: v.password }); toast('Password reset'); await load(); }
    catch (e) { toast(errText(e), true); } finally { setBusy(false); }
  };

  const saved = async (msg: string, selfChanged: boolean) => {
    toast(msg); setForm(null); await load();
    if (selfChanged) { clearMenuAccess(); await loadMenuAccess(); }
  };

  if (error) return (<><PageHeader title="Users & Roles" /><Notice kind="error">{error}</Notice></>);

  return (
    <>
      <PageHeader title="Users & Roles" sub="Create admin users with their details and choose the menus and sub-menus each one can open.">
        {!form && <Btn kind="primary" onClick={() => setForm({ ...EMPTY })}><Plus size={16} className="mr-1 inline" />Add user</Btn>}
      </PageHeader>

      {form && <UserForm key={form.id ?? 'new'} initial={form} menu={menu} mine={mine} self={!!users?.find((u) => u.id === form.id)?.is_self}
        onCancel={() => setForm(null)} onSaved={saved} />}

      <Panel title="Admin users" bodyClass="p-0" className="mb-4">
        {!users ? <Empty>Loading…</Empty> : !users.length ? <Empty>No admin users yet.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                  <th className="px-4 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Username</th>
                  <th className="px-3 py-2 font-medium">Mobile / Email</th>
                  <th className="px-3 py-2 font-medium">Access</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const allowed = canChange(u);
                  return (
                    <tr key={u.id} className={cx('border-b border-slate-100 last:border-0 align-top', !u.is_active && 'text-slate-400')}>
                      <td className="px-4 py-2">
                        <div className="font-medium">{u.full_name} {u.is_self && <Tag tone="info">You</Tag>}</div>
                        {u.designation && <div className="text-xs text-slate-500">{u.designation}</div>}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">{u.username}</td>
                      <td className="px-3 py-2 text-xs">{[u.mobile, u.email].filter(Boolean).join(' · ') || '—'}</td>
                      <td className="px-3 py-2">
                        {u.full_access ? <Tag tone="ok">Full access</Tag> : (
                          <span title={u.menu_access.map((k) => label.get(k) ?? k).join('\n')}><Tag tone="hold">{u.menu_access.length} menu{u.menu_access.length === 1 ? '' : 's'}</Tag></span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <button type="button" role="switch" aria-checked={u.is_active} aria-label={`${u.full_name} active`}
                          disabled={busy || u.is_self || !allowed} onClick={() => toggle(u)}
                          title={u.is_self ? 'You cannot change your own status' : !allowed ? 'Only a full-access admin can change this user' : undefined}
                          className={cx('relative h-5 w-9 rounded-full transition-colors disabled:opacity-50 align-middle', u.is_active ? 'bg-emerald-500' : 'bg-slate-300')}>
                          <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', u.is_active ? 'left-[18px]' : 'left-0.5')} />
                        </button>
                        <span className={cx('ml-2 text-xs font-medium', u.is_active ? 'text-emerald-700' : 'text-slate-500')}>{u.is_active ? 'Active' : 'Inactive'}</span>
                      </td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">
                        <Btn size="sm" disabled={busy || !allowed} onClick={() => edit(u)} title={!allowed ? 'Only a full-access admin can change this user' : undefined}>
                          <Pencil size={13} className="mr-1 inline" />Edit
                        </Btn>{' '}
                        <Btn size="sm" disabled={busy || !allowed} onClick={() => resetPassword(u)}><KeyRound size={13} className="mr-1 inline" />Password</Btn>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Change log" bodyClass="p-0">
        {!logs.length ? <Empty>No changes yet.</Empty> : (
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
                {logs.map((l) => {
                  const [text, tone] = ACTION_LABEL[l.action] ?? [l.action, 'neutral'];
                  return (
                    <tr key={l.id} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-2 whitespace-nowrap tabular-nums text-slate-600">{dateTime(l.changed_at)}</td>
                      <td className="px-3 py-2">{l.changed_by_name}</td>
                      <td className="px-3 py-2"><Tag tone={tone}>{text}</Tag></td>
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

function UserForm({ initial, menu, mine, self, onCancel, onSaved }: {
  initial: Form; menu: MenuGroup[]; mine: { fullAccess: boolean; menuAccess: string[] }; self: boolean;
  onCancel: () => void; onSaved: (msg: string, selfChanged: boolean) => Promise<void>;
}) {
  const toast = useToast();
  const [f, setF] = useState<Form>(initial);
  const [busy, setBusy] = useState(false);
  const isNew = !f.id;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  // Menus this user may give: all with full access, otherwise their own
  const canGive = (k: string) => mine.fullAccess || mine.menuAccess.includes(k);
  const accessLocked = self;
  const chosen = new Set(f.menuAccess);

  const flip = (k: string) => setF((x) => ({ ...x, menuAccess: x.menuAccess.includes(k) ? x.menuAccess.filter((y) => y !== k) : [...x.menuAccess, k] }));
  const flipGroup = (g: MenuGroup, on: boolean) => setF((x) => {
    const keys = g.items.map((i) => i.key).filter(canGive);
    const rest = x.menuAccess.filter((k) => !keys.includes(k));
    return { ...x, menuAccess: on ? [...rest, ...keys] : rest };
  });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.fullAccess && !f.menuAccess.length) { toast('Choose at least one menu, or give full access', true); return; }
    setBusy(true);
    const body = {
      fullName: f.fullName.trim(), designation: f.designation.trim(), mobile: f.mobile.trim(), email: f.email.trim(),
      fullAccess: f.fullAccess, menuAccess: f.fullAccess ? [] : f.menuAccess,
    };
    try {
      if (isNew) await api('POST', '', { ...body, username: f.username.trim(), password: f.password });
      else await api('PUT', `/${f.id}`, body);
      await onSaved(isNew ? `User ${body.fullName} created` : `${body.fullName} updated`, self);
    } catch (err) {
      const d = err instanceof ApiError ? (err.details as { field: string; message: string }[] | undefined) : undefined;
      toast(Array.isArray(d) && d.length ? d.map((x) => x.message).join('. ') : errText(err), true);
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={save} className="mb-4">
      <Panel title={isNew ? 'Add admin user' : `Edit user: ${initial.fullName}`}
        actions={<button type="button" onClick={onCancel} aria-label="Close" className="text-slate-400 hover:text-slate-700"><X size={18} /></button>}>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">User details</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Full name *"><Input value={f.fullName} onChange={(e) => set('fullName', e.target.value)} required maxLength={150} /></Field>
          <Field label="Designation"><Input value={f.designation} onChange={(e) => set('designation', e.target.value)} maxLength={100} placeholder="e.g. Accountant" /></Field>
          <Field label="Mobile"><Input value={f.mobile} onChange={(e) => set('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="numeric" placeholder="10 digits" /></Field>
          <Field label="Email"><Input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} maxLength={255} /></Field>
          <Field label="Username *" hint={isNew ? 'Used to sign in. Cannot be changed later.' : 'Cannot be changed.'}>
            <Input value={f.username} onChange={(e) => set('username', e.target.value.replace(/\s/g, ''))} readOnly={!isNew} required minLength={3} maxLength={60} autoComplete="off" />
          </Field>
          {isNew && (
            <Field label="Password *" hint="At least 8 characters">
              <Input type="text" value={f.password} onChange={(e) => set('password', e.target.value)} required minLength={8} maxLength={72} autoComplete="new-password" />
            </Field>
          )}
        </div>

        <h3 className="mt-5 mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Menu access</h3>
        {accessLocked && <div className="mb-2"><Notice kind="info">You cannot change your own menus. Ask another full-access admin.</Notice></div>}
        <div className="flex flex-wrap gap-4 mb-3">
          <label className={cx('inline-flex items-center gap-2 text-sm', (!mine.fullAccess || accessLocked) && 'opacity-50')}>
            <input type="radio" checked={f.fullAccess} disabled={!mine.fullAccess || accessLocked} onChange={() => set('fullAccess', true)} />
            <ShieldCheck size={15} className="text-emerald-600" /> Full access <span className="text-xs text-slate-500">(all menus, including menus added later)</span>
          </label>
          <label className={cx('inline-flex items-center gap-2 text-sm', accessLocked && 'opacity-50')}>
            <input type="radio" checked={!f.fullAccess} disabled={accessLocked} onChange={() => set('fullAccess', false)} /> Selected menus only
          </label>
        </div>

        {!f.fullAccess && (
          <>
            <p className="mb-2 text-xs text-slate-500">Dashboard is always shown. {f.menuAccess.length} sub-menu{f.menuAccess.length === 1 ? '' : 's'} selected.</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {menu.map((g) => {
                const givable = g.items.filter((i) => canGive(i.key));
                const on = givable.filter((i) => chosen.has(i.key)).length;
                return (
                  <div key={g.title} className="rounded-lg border border-slate-200 p-3">
                    <label className={cx('flex items-center gap-2 text-sm font-semibold text-slate-800', (!givable.length || accessLocked) && 'opacity-50')}>
                      <input type="checkbox" disabled={!givable.length || accessLocked} checked={givable.length > 0 && on === givable.length}
                        ref={(el) => { if (el) el.indeterminate = on > 0 && on < givable.length; }}
                        onChange={(e) => flipGroup(g, e.target.checked)} />
                      {g.title}
                    </label>
                    <div className="mt-2 space-y-1 pl-6">
                      {g.items.map((i) => {
                        const ok = canGive(i.key);
                        return (
                          <label key={i.key} className={cx('flex items-center gap-2 text-sm', (!ok || accessLocked) && 'opacity-50')}
                            title={!ok ? 'You do not have this menu yourself' : undefined}>
                            <input type="checkbox" disabled={!ok || accessLocked} checked={chosen.has(i.key)} onChange={() => flip(i.key)} />
                            {i.label}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <Btn type="button" onClick={onCancel}>Cancel</Btn>
          <Btn type="submit" kind="primary" disabled={busy}>{isNew ? 'Create user' : 'Save changes'}</Btn>
        </div>
      </Panel>
    </form>
  );
}
