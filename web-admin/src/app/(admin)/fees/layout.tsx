'use client';

import React from 'react';
import { FeeProvider, useFees } from '@/components/fees/FeeContext';
import { ToastProvider, DialogProvider, Notice, Select } from '@/components/fees/ui';
import { ShiftControl } from '@/components/fees/ShiftControl';

function FeeBar() {
  const { setup, yearId, setYearId, error } = useFees();
  if (error) return <div className="mb-4"><Notice kind="error">{error}</Notice></div>;
  if (!setup) return <div className="h-9 mb-4" />;
  return (
    <div className="no-print flex flex-wrap items-center justify-end gap-3 mb-4 text-sm">
      <ShiftControl />
      <label className="flex items-center gap-2 text-slate-600">
        <span className="whitespace-nowrap">Academic year</span>
        <Select className="w-36" value={yearId ?? ''} onChange={(e) => setYearId(e.target.value)} disabled={!setup.years.length}>
          {!setup.years.length && <option value="">None</option>}
          {setup.years.map((y) => <option key={y.id} value={y.id}>{y.label}{y.is_current ? ' (current)' : ''}</option>)}
        </Select>
      </label>
    </div>
  );
}

export default function FeesLayout({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <DialogProvider>
        <FeeProvider>
          <div className="relative isolate">
            {/* Background taken from the Samagra mark: a light wash of the S teal at the top
                and the leaf gold at the foot, with the mark itself faintly in the corner. */}
            <div aria-hidden className="no-print pointer-events-none fixed inset-0 -z-20 bg-[radial-gradient(60rem_28rem_at_15%_0%,rgba(20,153,199,0.08),transparent_70%),radial-gradient(50rem_26rem_at_100%_100%,rgba(247,146,12,0.07),transparent_70%)]" />
            <div aria-hidden className="no-print pointer-events-none fixed -z-10 bottom-6 right-6 h-60 w-48 bg-[url('/logo-icon.png')] bg-contain bg-bottom bg-no-repeat opacity-[0.09]" />
            <FeeBar />
            {children}
          </div>
        </FeeProvider>
      </DialogProvider>
    </ToastProvider>
  );
}
