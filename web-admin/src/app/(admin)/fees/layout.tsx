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
          <FeeBar />
          {children}
        </FeeProvider>
      </DialogProvider>
    </ToastProvider>
  );
}
