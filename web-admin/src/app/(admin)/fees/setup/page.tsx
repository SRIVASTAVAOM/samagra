'use client';

/** Fee setup: billing months, heads, structure, students, concessions, transport, late fee, banks and receipts. */
import React, { Suspense, useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useFees } from '@/components/fees/FeeContext';
import { Btn, Notice, PageHeader, Tabs } from '@/components/fees/ui';
import { MonthsTab, HeadsTab, StructureTab, StudentsTab, ConcessionsTab, TransportTab, LateFeeTab, OfficeTab } from '@/components/fees/SetupTabs';

type T = 'months' | 'heads' | 'structure' | 'students' | 'concessions' | 'transport' | 'late' | 'office';

const STEPS: [T, string][] = [
  ['months', 'Billing months'], ['heads', 'Fee heads'], ['structure', 'Fee structure'], ['students', 'Students'],
  ['concessions', 'Concessions'], ['transport', 'Transport'], ['late', 'Late fee'], ['office', 'Banks & receipts'],
];

/** What to do next, for the steps whose state is known from the shared fee setup. */
function nextStep(done: ReadonlySet<T>, yearLabel: string): { tab: T; title: string; text: string } {
  if (!done.has('months')) return { tab: 'months', title: 'Create billing months', text: `Start by creating the twelve billing months for ${yearLabel} and the day fees fall due.` };
  if (!done.has('heads')) return { tab: 'heads', title: 'Add your fee heads', text: 'Add the fees the school charges, such as Tuition, Admission, Annual and Computer fee.' };
  return { tab: 'structure', title: 'Set the class-wise fee structure', text: 'Enter the amount of each fee head for every class, then update the students’ fees.' };
}

function SetupInner() {
  const { setup, year, periods } = useFees();
  const sp = useSearchParams();
  const [tab, setTab] = useState<T>((sp.get('tab') as T) || 'months');
  const done = useMemo(() => {
    const d = new Set<T>();
    if (periods.length) d.add('months');
    if (setup?.heads.some((h) => !h.is_system)) d.add('heads');
    if (setup?.banks.length) d.add('office');
    return d;
  }, [periods, setup]);
  if (!setup) return <PageHeader title="Fee Setup" />;
  return (
    <>
      <PageHeader title="Fee Setup" sub={year ? `Academic year ${year.label} · go through the steps in order. Fee heads, banks and receipt settings apply to all years.` : undefined} />
      {!setup.years.length ? (
        <Notice kind="warn">No academic year exists yet. Add one under School Contact &amp; Settings first.</Notice>
      ) : (
        <>
          {(() => {
            const n = nextStep(done, year?.label ?? 'this year');
            if (n.tab === tab) return null;
            return (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#ECEFFF] px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#4B49AC]">Next step</p>
                  <p className="text-sm font-semibold text-[#1F1F1F]">{n.title}</p>
                  <p className="text-xs text-slate-600">{n.text}</p>
                </div>
                <Btn kind="primary" onClick={() => setTab(n.tab)} className="inline-flex items-center gap-1.5">Go to step <ArrowRight size={14} /></Btn>
              </div>
            );
          })()}
          <Tabs<T> numbered done={done} value={tab} onChange={setTab} items={STEPS} />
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
