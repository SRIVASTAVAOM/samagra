'use client';

/**
 * Header session switch: shows the current academic session and lets a school
 * admin switch it. Switching is saved on the server (and logged in Session
 * Master), then the page reloads so every screen opens the new session.
 */
import React, { useEffect, useRef, useState } from 'react';
import { CalendarRange, Check, ChevronDown, Loader2 } from 'lucide-react';
import { API_BASE_URL, getCurrentUser } from '@/lib/api';
import { canOpenHref } from '@/lib/menuAccess';

interface Session { id: string; label: string; is_current: boolean; is_active: boolean }

function token() {
  try { return localStorage.getItem('school_erp_token'); } catch { return null; }
}

async function call<T>(method: 'GET' | 'POST', path: string): Promise<T> {
  const res = await fetch(`${API_BASE_URL}/fees${path}`, { method, headers: { Authorization: `Bearer ${token() ?? ''}` } });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return (json.data !== undefined ? json.data : json) as T;
}

export function SessionSwitcher() {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const u = getCurrentUser();
    const roles: string[] = u?.roles ?? [];
    // Only school admins; sessions stay null (nothing shown) for anyone else
    if (!token() || !roles.includes('ADMIN') || roles.includes('SUPER_ADMIN') || !canOpenHref('/masters/session')) return;
    let live = true;
    call<Session[]>('GET', '/sessions').then((r) => { if (live) setSessions(r); }).catch(() => { if (live) setSessions(null); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  if (!sessions?.length) return null;
  const current = sessions.find((s) => s.is_current);
  const choices = sessions.filter((s) => s.is_active || s.is_current);

  const pick = async (s: Session) => {
    if (s.is_current) { setOpen(false); return; }
    if (!window.confirm(`Switch the current session to ${s.label}? All screens will open ${s.label}.`)) return;
    setBusy(s.id);
    try {
      await call('POST', `/sessions/${s.id}/make-current`);
      // Fee screens remember the last chosen year; let them follow the new current session
      try { localStorage.removeItem('samagra_fee_year'); } catch { /* ignore */ }
      window.location.reload();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'Could not switch the session');
      setBusy(null);
    }
  };

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="listbox" aria-expanded={open}
        title="Switch session"
        className="flex items-center gap-1.5 h-8 px-2.5 rounded-full border border-[#DCDDF5] bg-white text-[#4B49AC] hover:bg-[#F5F7FF] text-xs font-semibold transition cursor-pointer">
        <CalendarRange className="w-4 h-4" />
        <span className="whitespace-nowrap"><span className="hidden min-[1600px]:inline">Session </span>{current?.label ?? '—'}</span>
        <ChevronDown className="w-3.5 h-3.5" />
      </button>
      {open && (
        <div role="listbox" aria-label="Sessions" className="absolute right-0 top-10 z-50 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
          <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Switch session</div>
          {choices.map((s) => (
            <button key={s.id} type="button" role="option" aria-selected={s.is_current} disabled={!!busy} onClick={() => pick(s)}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-sm text-slate-700 hover:bg-[#F5F7FF] disabled:opacity-60 cursor-pointer">
              <span className={s.is_current ? 'font-semibold text-[#4B49AC]' : ''}>{s.label}</span>
              {busy === s.id ? <Loader2 className="w-4 h-4 animate-spin" /> : s.is_current ? <Check className="w-4 h-4 text-[#4B49AC]" /> : null}
            </button>
          ))}
          <a href="/masters/session" className="mt-1 block border-t border-slate-100 px-2.5 pt-2 pb-1 text-xs text-sky-700 hover:underline">Manage sessions</a>
        </div>
      )}
    </div>
  );
}
