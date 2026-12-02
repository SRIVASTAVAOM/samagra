'use client';

/** Fee setup: billing months, heads, structure, students, concessions, transport, late fee, banks and receipts. */
import React, { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useFees } from '@/components/fees/FeeContext';
import { Notice, PageHeader, Tabs } from '@/components/fees/ui';
import { MonthsTab, HeadsTab, StructureTab, StudentsTab, ConcessionsTab, TransportTab, LateFeeTab, OfficeTab } from '@/components/fees/SetupTabs';

type T = 'months' | 'heads' | 'structure' | 'students' | 'concessions' | 'transport' | 'late' | 'office';

function SetupInner() {
  const { setup, year } = useFees();
  const sp = useSearchParams();
  const [tab, setTab] = useState<T>((sp.get('tab') as T) || 'months');
  if (!setup) return <PageHeader title="Fee Setup" />;
  return (
    <>
      <PageHeader title="Fee Setup" sub={year ? `Academic year ${year.label} · go through the steps in order. Fee heads, banks and receipt settings apply to all years.` : undefined} />
      {!setup.years.length ? (
        <Notice kind="warn">No academic year exists yet. Add one under School Contact &amp; Settings first.</Notice>
      ) : (
        <>
          <Tabs<T> numbered value={tab} onChange={setTab} items={[
            ['months', 'Billing months'], ['heads', 'Fee heads'], ['structure', 'Fee structure'], ['students', 'Students'],
            ['concessions', 'Concessions'], ['transport', 'Transport'], ['late', 'Late fee'], ['office', 'Banks & receipts'],
          ]} />
          {tab === 'months' && <MonthsTab />}
          {tab === 'heads' && <HeadsTab />}
          {tab === 'structure' && <StructureTab />}
          {tab === 'students' && <StudentsTab />}
          {tab === 'concessions' && <ConcessionsTab />}
          {tab === 'transport' && <TransportTab />}
          {tab === 'late' && <LateFeeTab />}
          {tab === 'office' && <OfficeTab />}
        </>
      )}
    </>
  );
}

export default function FeeSetupPage() {
  return <Suspense fallback={<PageHeader title="Fee Setup" />}><SetupInner /></Suspense>;
}
