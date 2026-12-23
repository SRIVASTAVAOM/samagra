'use client';

/**
 * Management users of a school, for the Super Admin.
 *  - ManagementUsersModal: list, add, edit, active/inactive, reset password, recent log.
 *  - OnboardManagementFields: optional "also create a management ID" block of the Onboard School form.
 *  - createManagementUser: API call used by both.
 * Backend: /super-admin/schools/:schoolId/management
 */
import React, { useCallback, useEffect, useState } from 'react';
import { X, Plus, KeyRound, Pencil, Briefcase } from 'lucide-react';
import { apiRequest } from '@/lib/api';

export type ManagementUser = {
  id: string;
  identifier: string;
  email: string | null;
  phone: string | null;
  is_active: boolean;
  full_name: string;
  designation: string | null;
};

type LogRow = {
  id: number;
  user_name: string | null;
  user_identifier: string | null;
  action: string;
  target_name: string | null;
  target_ref: string | null;
  reason: string | null;
  created_at: string;
};

export type ManagementDraft = {
  fullName: string;
  designation: string;
  username: string;
  password: string;
  mobile: string;
  email: string;
};

export const emptyManagementDraft = (): ManagementDraft => ({
  fullName: '', designation: 'Chairman', username: '', password: '', mobile: '', email: '',
});

const base = (schoolId: string) => `/super-admin/schools/${encodeURIComponent(schoolId)}/management`;

export async function createManagementUser(schoolId: string, d: ManagementDraft): Promise<{ id: string }> {
  return apiRequest(base(schoolId), {
    method: 'POST',
    body: JSON.stringify({
      fullName: d.fullName.trim(), designation: d.designation.trim(), username: d.username.trim(),
      password: d.password, mobile: d.mobile.trim(), email: d.email.trim(),
    }),
  });
}

/** Problem with a draft, or null when it can be sent. */
export function draftProblem(d: ManagementDraft, needPassword = true): string | null {
  if (d.fullName.trim().length < 2) return 'Management ka naam likhiye';
  if (!/^[A-Za-z0-9._@-]{3,60}$/.test(d.username.trim())) return 'Login ID: kam se kam 3 akshar (letters, numbers, . _ @ -)';
  if (needPassword && d.password.length < 8) return 'Password kam se kam 8 akshar ka ho';
  if (d.mobile.trim() && !/^[0-9]{10}$/.test(d.mobile.trim())) return 'Mobile 10 digit ka ho';
  return null;
}

const errText = (e: unknown) => {
  const err = e as { message?: string; details?: unknown };
  const details = Array.isArray(err?.details) && err.details.length ? `: ${err.details.join('; ')}` : '';
  return `${err?.message || 'Kuch galat hua'}${details}`;
};

const inputCls = 'w-full text-xs p-2.5 rounded-lg border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:outline-none';
const labelCls = 'block text-xs font-bold text-slate-700 uppercase mb-1';
const DESIGNATIONS = ['Chairman', 'Director', 'Manager', 'Secretary', 'Trustee'];

function DraftFields({ value, onChange, showLogin = true }: {
  value: ManagementDraft; onChange: (d: ManagementDraft) => void; showLogin?: boolean;
}) {
  const set = (k: keyof ManagementDraft, v: string) => onChange({ ...value, [k]: v });
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <label className={labelCls}>Naam *</label>
        <input className={inputCls} value={value.fullName} onChange={(e) => set('fullName', e.target.value)} placeholder="e.g. R. K. Sharma" />
      </div>
      <div>
        <label className={labelCls}>Designation</label>
        <input className={inputCls} list="mgmt-designations" value={value.designation} onChange={(e) => set('designation', e.target.value)} />
        <datalist id="mgmt-designations">{DESIGNATIONS.map((d) => <option key={d} value={d} />)}</datalist>
      </div>
      {showLogin && (
        <>
          <div>
            <label className={labelCls}>Login ID *</label>
            <input className={`${inputCls} font-mono`} value={value.username} onChange={(e) => set('username', e.target.value)} placeholder="e.g. abc.chairman" autoComplete="off" />
          </div>
          <div>
            <label className={labelCls}>Password *</label>
            <input className={`${inputCls} font-mono`} type="text" value={value.password} onChange={(e) => set('password', e.target.value)} placeholder="Kam se kam 8 akshar" autoComplete="new-password" />
          </div>
        </>
      )}
      <div>
        <label className={labelCls}>Mobile</label>
        <input className={inputCls} value={value.mobile} onChange={(e) => set('mobile', e.target.value)} placeholder="10 digit (optional)" />
      </div>
      <div>
        <label className={labelCls}>Email</label>
        <input className={inputCls} value={value.email} onChange={(e) => set('email', e.target.value)} placeholder="optional" />
      </div>
    </div>
  );
}

/** Optional block in the Onboard School form. */
export function OnboardManagementFields({ enabled, onEnabled, value, onChange }: {
  enabled: boolean; onEnabled: (v: boolean) => void; value: ManagementDraft; onChange: (d: ManagementDraft) => void;
}) {
  return (
    <div className="pt-4 border-t border-slate-100 space-y-3">
      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={enabled} onChange={(e) => onEnabled(e.target.checked)} className="w-4 h-4 accent-indigo-600" />
        <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Management ID bhi banao (optional)</span>
      </label>
      {enabled ? (
        <DraftFields value={value} onChange={onChange} />
      ) : (
        <p className="text-[11px] text-slate-400">Baad mein bhi school list ke &quot;Management&quot; button se add kar sakte hain.</p>
      )}
    </div>
  );
}

const ACTION_LABEL: Record<string, string> = {
  CREATE: 'Banaya', UPDATE: 'Badla', ACTIVE: 'Active kiya', INACTIVE: 'Inactive kiya', PASSWORD_RESET: 'Password reset',
};

export default function ManagementUsersModal({ schoolId, schoolName, onClose }: {
  schoolId: string; schoolName: string; onClose: () => void;
}) {
  const [users, setUsers] = useState<ManagementUser[]>([]);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<{ mode: 'add' | 'edit'; id?: string; draft: ManagementDraft } | null>(null);
  const [resetFor, setResetFor] = useState<{ user: ManagementUser; password: string } | null>(null);
  const [statusFor, setStatusFor] = useState<{ user: ManagementUser; reason: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await apiRequest<{ users: ManagementUser[]; logs: LogRow[] }>(base(schoolId));
      setUsers(r.users); setLogs(r.logs); setError(null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, [schoolId]);

  useEffect(() => {
    const t = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      await fn();
      setNotice(done);
      await load();
      return true;
    } catch (e) {
      setError(errText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveForm = async () => {
    if (!form) return;
    const problem = draftProblem(form.draft, form.mode === 'add');
    if (problem) { setError(problem); return; }
    const d = form.draft;
    const ok = form.mode === 'add'
      ? await run(() => createManagementUser(schoolId, d), `${d.fullName} ki management ID ban gayi`)
      : await run(() => apiRequest(`${base(schoolId)}/${form.id}`, {
          method: 'PUT',
          body: JSON.stringify({ fullName: d.fullName.trim(), designation: d.designation.trim(), mobile: d.mobile.trim(), email: d.email.trim() }),
        }), 'Details save ho gayi');
    if (ok) setForm(null);
  };

  const saveReset = async () => {
    if (!resetFor) return;
    if (resetFor.password.length < 8) { setError('Password kam se kam 8 akshar ka ho'); return; }
    const ok = await run(() => apiRequest(`${base(schoolId)}/${resetFor.user.id}/reset-password`, {
      method: 'POST', body: JSON.stringify({ password: resetFor.password }),
    }), `${resetFor.user.full_name} ka password badal gaya`);
    if (ok) setResetFor(null);
  };

  const saveStatus = async () => {
    if (!statusFor) return;
    const next = !statusFor.user.is_active;
    const ok = await run(() => apiRequest(`${base(schoolId)}/${statusFor.user.id}/status`, {
      method: 'PATCH', body: JSON.stringify({ isActive: next, reason: statusFor.reason.trim() || undefined }),
    }), `${statusFor.user.full_name} ${next ? 'active' : 'inactive'} ho gaya`);
    if (ok) setStatusFor(null);
  };

  const btn = 'px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer disabled:opacity-50';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col border border-slate-200 overflow-hidden">
        <div className="shrink-0 px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-black text-slate-900 flex items-center gap-2"><Briefcase className="w-4 h-4 text-indigo-600" /> Management users</h3>
            <p className="text-xs text-slate-500 truncate">{schoolName}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer" aria-label="Close"><X className="w-4 h-4" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{error}</div>}
          {notice && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">{notice}</div>}

          {form ? (
            <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">{form.mode === 'add' ? 'Nayi management ID' : 'Details badlo'}</h4>
              <DraftFields value={form.draft} onChange={(draft) => setForm({ ...form, draft })} showLogin={form.mode === 'add'} />
              <div className="flex justify-end gap-2">
                <button className={`${btn} bg-slate-100 hover:bg-slate-200 text-slate-700`} onClick={() => setForm(null)} disabled={busy}>Cancel</button>
                <button className={`${btn} bg-indigo-600 hover:bg-indigo-500 text-white`} onClick={saveForm} disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
              </div>
            </div>
          ) : (
            <button className={`${btn} bg-indigo-600 hover:bg-indigo-500 text-white inline-flex items-center gap-1`}
              onClick={() => { setError(null); setNotice(null); setForm({ mode: 'add', draft: emptyManagementDraft() }); }}>
              <Plus className="w-3.5 h-3.5" /> Management add karo
            </button>
          )}

          {resetFor && (
            <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/50 space-y-2">
              <h4 className="text-xs font-bold text-slate-700">{resetFor.user.full_name} ({resetFor.user.identifier}) ka naya password</h4>
              <input className={`${inputCls} font-mono`} type="text" value={resetFor.password} autoComplete="new-password"
                onChange={(e) => setResetFor({ ...resetFor, password: e.target.value })} placeholder="Kam se kam 8 akshar" />
              <p className="text-[11px] text-slate-500">Save karte hi purana login har device se band ho jayega.</p>
              <div className="flex justify-end gap-2">
                <button className={`${btn} bg-slate-100 hover:bg-slate-200 text-slate-700`} onClick={() => setResetFor(null)} disabled={busy}>Cancel</button>
                <button className={`${btn} bg-amber-600 hover:bg-amber-500 text-white`} onClick={saveReset} disabled={busy}>Password badlo</button>
              </div>
            </div>
          )}

          {statusFor && (
            <div className="p-4 rounded-xl border border-rose-200 bg-rose-50/50 space-y-2">
              <h4 className="text-xs font-bold text-slate-700">
                {statusFor.user.full_name} ({statusFor.user.identifier}) ko {statusFor.user.is_active ? 'inactive' : 'active'} karein?
              </h4>
              <input className={inputCls} value={statusFor.reason} onChange={(e) => setStatusFor({ ...statusFor, reason: e.target.value })} placeholder="Reason (optional)" />
              {statusFor.user.is_active && <p className="text-[11px] text-slate-500">Inactive karte hi yeh login turant band ho jayega.</p>}
              <div className="flex justify-end gap-2">
                <button className={`${btn} bg-slate-100 hover:bg-slate-200 text-slate-700`} onClick={() => setStatusFor(null)} disabled={busy}>Cancel</button>
                <button className={`${btn} ${statusFor.user.is_active ? 'bg-rose-600 hover:bg-rose-500' : 'bg-emerald-600 hover:bg-emerald-500'} text-white`} onClick={saveStatus} disabled={busy}>
                  {statusFor.user.is_active ? 'Inactive karo' : 'Active karo'}
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="text-left font-semibold px-3 py-2">Naam</th>
                  <th className="text-left font-semibold px-3 py-2">Designation</th>
                  <th className="text-left font-semibold px-3 py-2">Login ID</th>
                  <th className="text-left font-semibold px-3 py-2">Status</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">Loading...</td></tr>
                ) : users.length === 0 ? (
                  <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">Is school mein abhi koi management ID nahi hai</td></tr>
                ) : users.map((m) => (
                  <tr key={m.id} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-semibold text-slate-800">{m.full_name}</td>
                    <td className="px-3 py-2 text-slate-600">{m.designation || '—'}</td>
                    <td className="px-3 py-2 font-mono text-slate-600">{m.identifier}</td>
                    <td className="px-3 py-2">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${m.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                        {m.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <button className={`${btn} bg-slate-100 hover:bg-slate-200 text-slate-700 inline-flex items-center gap-1`} disabled={busy}
                          onClick={() => { setError(null); setNotice(null); setForm({ mode: 'edit', id: m.id, draft: { fullName: m.full_name, designation: m.designation ?? '', username: m.identifier, password: '', mobile: m.phone ?? '', email: m.email ?? '' } }); }}>
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                        <button className={`${btn} bg-amber-50 hover:bg-amber-100 text-amber-700 inline-flex items-center gap-1`} disabled={busy}
                          onClick={() => { setError(null); setNotice(null); setResetFor({ user: m, password: '' }); }}>
                          <KeyRound className="w-3 h-3" /> Reset password
                        </button>
                        <button className={`${btn} ${m.is_active ? 'bg-rose-50 hover:bg-rose-100 text-rose-700' : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700'}`} disabled={busy}
                          onClick={() => { setError(null); setNotice(null); setStatusFor({ user: m, reason: '' }); }}>
                          {m.is_active ? 'Inactive' : 'Active'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {logs.length > 0 && (
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Activity log</h4>
              <ul className="space-y-1.5">
                {logs.map((l) => (
                  <li key={l.id} className="text-[11px] text-slate-600 flex flex-wrap gap-x-2">
                    <span className="text-slate-400">{new Date(l.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    <span className="font-semibold">{ACTION_LABEL[l.action] ?? l.action}</span>
                    <span>{l.target_name} ({l.target_ref})</span>
                    <span className="text-slate-400">by {l.user_identifier}</span>
                    {l.reason && <span className="italic">“{l.reason}”</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
