'use client';

/**
 * Inactive / active dialog for a student, staff member or admin ID.
 * Reason is optional. When the server answers 409 (last active admin), a second
 * warning popup asks again and resends with confirmLastAdmin.
 */
import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { apiRequest, ApiError } from '@/lib/api';
import { btnGhost, errText, inputCls } from './shared';

export type StatusTarget = {
  url: string;           // e.g. /management/students/<id>/status
  name: string;
  ref?: string | null;   // adm no., employee code or login id
  kind: 'Student' | 'Staff' | 'Admin ID';
  isActive: boolean;
};

export default function StatusDialog({ target, onClose, onDone }: {
  target: StatusTarget; onClose: () => void; onDone: (message: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastAdminWarning, setLastAdminWarning] = useState<string | null>(null);
  const next = !target.isActive;

  const send = async (confirmLastAdmin: boolean) => {
    setBusy(true); setError(null);
    try {
      await apiRequest(target.url, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: next, reason: reason.trim() || undefined, confirmLastAdmin: confirmLastAdmin || undefined }),
      });
      onDone(`${target.name} ${next ? 'active' : 'inactive'} ho gaya`);
    } catch (e) {
      if (e instanceof ApiError && e.statusCode === 409 && !confirmLastAdmin) setLastAdminWarning(e.message);
      else setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60">
      <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 space-y-3">
        {lastAdminWarning ? (
          <>
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Aakhri admin!</h3>
                <p className="text-sm text-slate-600 mt-1">{lastAdminWarning}</p>
                <p className="text-sm text-slate-600 mt-2">Kya phir bhi <b>{target.name}</b> ko inactive karna hai?</p>
              </div>
            </div>
            {error && <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{error}</div>}
            <div className="flex justify-end gap-2 pt-1">
              <button className={btnGhost} onClick={onClose} disabled={busy}>Nahi, rehne do</button>
              <button className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer disabled:opacity-50"
                onClick={() => send(true)} disabled={busy}>{busy ? 'Ho raha hai...' : 'Haan, phir bhi inactive karo'}</button>
            </div>
          </>
        ) : (
          <>
            <h3 className="text-base font-black text-slate-900">
              {target.kind} ko {next ? 'active' : 'inactive'} karein?
            </h3>
            <p className="text-sm text-slate-700">
              <b>{target.name}</b>{target.ref ? <span className="text-slate-500"> ({target.ref})</span> : null}
            </p>
            <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)" maxLength={500} />
            <p className="text-[11px] text-slate-500">
              {next ? 'Active karte hi yeh login phir se chalne lagega.' : 'Inactive karte hi iska login turant band ho jayega. Yeh badlav log mein likha jayega.'}
            </p>
            {error && <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{error}</div>}
            <div className="flex justify-end gap-2 pt-1">
              <button className={btnGhost} onClick={onClose} disabled={busy}>Cancel</button>
              <button onClick={() => send(false)} disabled={busy}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${next ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-rose-600 hover:bg-rose-500'}`}>
                {busy ? 'Ho raha hai...' : next ? 'Active karo' : 'Inactive karo'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
