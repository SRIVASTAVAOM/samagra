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
      onDone(`${target.name} is now ${next ? 'active' : 'inactive'}`);
    } catch (e) {
      if (e instanceof ApiError && e.statusCode === 409 && !confirmLastAdmin) setLastAdminWarning(e.message);
      else setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60">
      <div role="dialog" aria-modal="true" aria-label={`Change status of ${target.name}`} className="bg-white w-full sm:max-w-md rounded-t-md sm:rounded-md border-t-4 border-indigo-800 shadow-xl p-6 space-y-4">
        {lastAdminWarning ? (
          <>
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 mt-0.5 text-rose-700 shrink-0" aria-hidden="true" />
              <div>
                <h3 className="text-lg font-bold text-slate-900">Last admin!</h3>
                <p className="text-sm text-slate-600 mt-1">{lastAdminWarning}</p>
                <p className="text-sm text-slate-600 mt-2">Do you still want to make <b>{target.name}</b> inactive?</p>
              </div>
            </div>
            {error && <div className="px-3 py-2.5 rounded-md bg-rose-50 border border-rose-300 text-sm text-rose-800">{error}</div>}
            <div className="flex justify-end gap-2 pt-1">
              <button className={btnGhost} onClick={onClose} disabled={busy}>No, keep active</button>
              <button className="h-9 px-3.5 rounded-md text-sm font-semibold bg-rose-700 hover:bg-rose-800 text-white cursor-pointer disabled:opacity-50"
                onClick={() => send(true)} disabled={busy}>{busy ? 'Please wait...' : 'Yes, make inactive'}</button>
            </div>
          </>
        ) : (
          <>
            <h3 className="text-lg font-bold text-slate-900">
              Make this {target.kind} {next ? 'active' : 'inactive'}?
            </h3>
            <p className="text-sm text-slate-700">
              <b>{target.name}</b>{target.ref ? <span className="text-slate-500"> ({target.ref})</span> : null}
            </p>
            <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason (optional)" placeholder="Reason (optional)" maxLength={500} />
            <p className="text-sm text-slate-600">
              {next ? 'This login will start working again immediately.' : 'This login will stop working immediately. The change will be recorded in the log.'}
            </p>
            {error && <div className="px-3 py-2.5 rounded-md bg-rose-50 border border-rose-300 text-sm text-rose-800">{error}</div>}
            <div className="flex justify-end gap-2 pt-1">
              <button className={btnGhost} onClick={onClose} disabled={busy}>Cancel</button>
              <button onClick={() => send(false)} disabled={busy}
                className={`h-9 px-3.5 rounded-md text-sm font-semibold text-white cursor-pointer disabled:opacity-50 ${next ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-rose-700 hover:bg-rose-800'}`}>
                {busy ? 'Please wait...' : next ? 'Make active' : 'Make inactive'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
