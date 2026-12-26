'use client';

/**
 * Combined Store Reports Dashboard (/fees/store-reports)
 * Strictly shows only the domain(s) the signed-in admin has report permission for:
 *  - Combined Overview (book_reports OR uniform_reports)
 *  - Book Reports drill-down (store:book:reports)
 *  - Uniform Reports drill-down (store:uniform:reports)
 */
import React, { useMemo, useState } from 'react';
import { useFees } from '@/components/fees/FeeContext';
import { Notice, PageHeader, Tabs } from '@/components/fees/ui';
import { STORE_PERM, hasStorePerm } from '@/components/store/PermissionGate';
import { StoreReportView } from '@/components/store/StoreReportView';

type ReportTab = 'combined' | 'books' | 'uniforms';

export default function StoreReportsPage() {
  const { setup, yearId } = useFees();
  const canBook = hasStorePerm(STORE_PERM.BOOK_REPORTS);
  const canUniform = hasStorePerm(STORE_PERM.UNIFORM_REPORTS);

  const items = useMemo<[ReportTab, string][]>(() => {
    const list: [ReportTab, string][] = [];
    if (canBook || canUniform) list.push(['combined', 'Combined Dashboard']);
    if (canBook) list.push(['books', 'Book Reports']);
    if (canUniform) list.push(['uniforms', 'Uniform Reports']);
    return list;
  }, [canBook, canUniform]);

  const [tab, setTab] = useState<ReportTab>(items[0]?.[0] ?? 'combined');

  if (!yearId || !setup) return <Notice kind="info">Loading academic session…</Notice>;
  if (!canBook && !canUniform) {
    return <Notice kind="warn">You do not have permission to view Book or Uniform reports.</Notice>;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Store Reports Dashboard"
        sub="Consolidated sales, collections, balances, item breakdowns, and Excel/PDF exports."
      />
      <Tabs value={tab} onChange={setTab} items={items} />

      {tab === 'combined' && <StoreReportView endpoint="combined" title="Combined Book & Uniform Report" />}
      {tab === 'books' && canBook && <StoreReportView endpoint="books" title="Book & Stationery Report" />}
      {tab === 'uniforms' && canUniform && <StoreReportView endpoint="uniforms" title="School Uniform Report" />}
    </div>
  );
}
