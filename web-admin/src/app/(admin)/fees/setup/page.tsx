'use client';

/** Fee setup: billing months, heads, structure, students, concessions, transport, late fee, banks and receipts. */
import React, { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useFees } from '@/components/fees/FeeContext';
import { Notice, PageHeader, Tabs } from '@/components/fees/ui';
import { MonthsTab, HeadsTab, StructureTab, StudentsTab, ConcessionsTab, TransportTab, LateFeeTab, OfficeTab } from '@/components/fees/SetupTabs';

type T = 'months' | 'heads' | 'structure' | 'students' | 'concessions' | 'transport' | 'late' | 'office';

const STEPS: [T, string][] = [
  ['months', 'Billing months'], ['heads', 'Fee heads'], ['structure', 'Fee structure'], ['students', 'Students'],
  ['concessions', 'Concessions'], ['transport', 'Transport'], ['late', 'Late fee'], ['office', 'Banks & receipts'],
];

function SetupInner() {
  const { setup, year } = useFees();
  const sp = useSearchParams();
  const [tab, setTab] = useState<T>((sp.get('tab') as T) || 'months');
  if (!setup) return <PageHeader title="Fee Setup" />;
  return (
    <>
      <PageHeader title="Fee Setup" sub={year ? `Settings for ${year.label}. Work through the steps from top to bottom; fee heads, banks and receipt settings are shared by all years.` : undefined} />
      {!setup.years.length ? (
        <Notice kind="warn">No academic year exists yet. Add one under School Contact &amp; Settings first.</Notice>
      ) : (
        <>
          <div className="lg:hidden"><Tabs<T> value={tab} onChange={setTab} items={STEPS} /></div>
          <div className="lg:grid lg:grid-cols-[12.5rem_minmax(0,1fr)] lg:gap-6 items-start">
            <nav aria-label="Setup steps" className="hidden lg:block sticky top-0">
              <p className="px-3 pb-2 text-xs font-medium text-slate-500">Setup steps</p>
              <ol className="border-l border-slate-200">
                {STEPS.map(([k, label], i) => {
                  const on = tab === k;
                  return (
                    <li key={k}>
                      <button type="button" aria-current={on ? 'step' : undefined} onClick={() => setTab(k)}
                        className={'-ml-px flex w-full items-baseline gap-2.5 border-l-2 px-3 py-1.5 text-left text-sm transition-colors cursor-pointer ' +
                          (on ? 'border-[#1b2f5c] bg-white font-medium text-[#1b2f5c]' : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900')}>
                        <span className={'w-4 shrink-0 text-xs tabular-nums ' + (on ? 'text-[#1499c7]' : 'text-slate-400')}>{i + 1}.</span>
                        {label}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>
            <div className="min-w-0">
          {tab === 'months' && <MonthsTab />}
          {tab === 'heads' && <HeadsTab />}
          {tab === 'structure' && <StructureTab />}
          {tab === 'students' && <StudentsTab />}
          {tab === 'concessions' && <ConcessionsTab />}
          {tab === 'transport' && <TransportTab />}
          {tab === 'late' && <LateFeeTab />}
          {tab === 'office' && <OfficeTab />}
            </div>
          </div>
        </>
      )}
    </>
  );
}

export default function FeeSetupPage() {
  return <Suspense fallback={<PageHeader title="Fee Setup" />}><SetupInner /></Suspense>;
}
