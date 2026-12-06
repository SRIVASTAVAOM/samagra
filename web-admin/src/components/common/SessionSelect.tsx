'use client';

/**
 * Academic session picker used by session-wise screens (Student List,
 * admission, bulk upload). Value '' means "current session".
 */
import React, { useEffect, useState } from 'react';
import { CalendarRange } from 'lucide-react';
import { feeApi } from '@/lib/feeApi';

export interface SessionOption { id: string; label: string; is_current: boolean; is_active: boolean }

/** Sessions of the school, newest first. Empty while loading or when there are none. */
export function useSessions(): SessionOption[] {
  const [sessions, setSessions] = useState<SessionOption[]>([]);
  useEffect(() => {
    let live = true;
    feeApi<SessionOption[]>('GET', '/sessions').then((s) => { if (live) setSessions(s ?? []); }).catch(() => { /* no sessions: screens behave as before */ });
    return () => { live = false; };
  }, []);
  return sessions;
}

/** The session a '' value stands for (the current one), or the chosen one. */
export function resolveSession(sessions: SessionOption[], value: string): SessionOption | undefined {
  return value ? sessions.find((s) => s.id === value) : sessions.find((s) => s.is_current);
}

export function SessionSelect({ sessions, value, onChange, activeOnly = false, label = 'Session', className = '', id }: {
  sessions: SessionOption[]; value: string; onChange: (v: string) => void; activeOnly?: boolean; label?: string; className?: string; id?: string;
}) {
  if (!sessions.length) return null;
  const list = sessions.filter((s) => !activeOnly || s.is_active || s.id === value);
  const current = sessions.find((s) => s.is_current);
  return (
    <label className={`inline-flex items-center gap-2 text-xs font-semibold text-slate-600 ${className}`} htmlFor={id}>
      <CalendarRange className="w-4 h-4 text-indigo-600" aria-hidden />
      <span>{label}</span>
      <select
        id={id}
        value={value || current?.id || ''}
        onChange={(e) => onChange(e.target.value === current?.id ? '' : e.target.value)}
        className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
      >
        {!current && <option value="">Select session</option>}
        {list.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}{s.is_current ? ' (current)' : ''}{!s.is_active ? ' (inactive)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}
