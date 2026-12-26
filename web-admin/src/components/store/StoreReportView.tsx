'use client';

/**
 * Reusable Store Report View with KPI Cards, Domain Breakdown, Filters,
 * and Authenticated Excel / PDF Exports.
 * Used by: Book Reports tab, Uniform Reports tab, and Combined Store Dashboard.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { inr, fmtDate } from '@/lib/feeApi';
import { useFees } from '@/components/fees/FeeContext';
import { Btn, Empty, Field, Input, Notice, Panel, Select, Tag, useToast } from '@/components/fees/ui';
import {
  STORE_PAYMENT_MODES,
  StoreReportClassRow,
  StoreReportData,
  StoreReportDomainRow,
  StoreReportPaymentModeRow,
  StoreReportTopItemRow,
  StoreReportTransactionRow,
  buildQuery,
  downloadStoreFile,
  errMsg,
  storeApi,
  storeModeLabel,
} from './storeApi';

export type ReportEndpoint = 'books' | 'uniforms' | 'combined';

export function StoreReportView({ endpoint, title }: { endpoint: ReportEndpoint; title: string }) {
  const { setup, yearId } = useFees();
  const toast = useToast();

  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [itemName, setItemName] = useState('');
  const [paymentMode, setPaymentMode] = useState('');
  const [status, setStatus] = useState<'ACTIVE' | 'CANCELLED' | 'ALL'>('ACTIVE');

  const [data, setData] = useState<StoreReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<'xlsx' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sections = setup?.classes.find((c) => c.id === classId)?.sections ?? [];

  const queryStr = buildQuery({
    sessionId: yearId,
    classId,
    sectionId,
    fromDate,
    toDate,
    itemName,
    paymentMode,
    status,
  });

  const load = useCallback(async () => {
    if (!yearId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await storeApi<StoreReportData>('GET', `/reports/${endpoint}${queryStr}`);
      setData(res);
    } catch (e: unknown) {
      setError(errMsg(e, 'Failed to load report'));
    } finally {
      setLoading(false);
    }
  }, [endpoint, queryStr, yearId]);

  useEffect(() => { load(); }, [load]);

  async function handleExport(format: 'xlsx' | 'pdf') {
    setExporting(format);
    try {
      const sep = queryStr ? '&' : '?';
      await downloadStoreFile(`/reports/${endpoint}${queryStr}${sep}format=${format}`, `store_${endpoint}_report.${format}`);
      toast(`Exported ${format.toUpperCase()} report`);
    } catch (e: unknown) {
      toast(errMsg(e, `Failed to export ${format.toUpperCase()}`), true);
    } finally {
      setExporting(null);
    }
  }

  const s = data?.summary || {};
  const isCombined = endpoint === 'combined';

  return (
    <div className="space-y-4">
      <Panel
        title={title}
        actions={
          <div className="flex flex-wrap gap-2">
            <Btn size="sm" kind="secondary" disabled={exporting !== null} onClick={() => handleExport('xlsx')}>
              <span className="flex items-center gap-1">
                <FileSpreadsheet className="h-3.5 w-3.5" /> {exporting === 'xlsx' ? 'Exporting…' : 'Export Excel'}
              </span>
            </Btn>
            <Btn size="sm" kind="primary" disabled={exporting !== null} onClick={() => handleExport('pdf')}>
              <span className="flex items-center gap-1">
                <FileText className="h-3.5 w-3.5" /> {exporting === 'pdf' ? 'Exporting…' : 'Export PDF'}
              </span>
            </Btn>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
          <Field label="From Date">
            <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </Field>
          <Field label="To Date">
            <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </Field>
          <Field label="Class">
            <Select value={classId} onChange={(e) => { setClassId(e.target.value); setSectionId(''); }}>
              <option value="">All classes</option>
              {setup?.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Section">
            <Select value={sectionId} onChange={(e) => setSectionId(e.target.value)} disabled={!classId}>
              <option value="">All sections</option>
              {sections.map((sec) => <option key={sec.id} value={sec.id}>{sec.name}</option>)}
            </Select>
          </Field>
          <Field label="Item Name">
            <Input value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="Search item" />
          </Field>
          <Field label="Payment Mode">
            <Select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
              <option value="">All modes</option>
              {STORE_PAYMENT_MODES.map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
            </Select>
          </Field>
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'CANCELLED' | 'ALL')}>
              <option value="ACTIVE">Active</option>
              <option value="ALL">All</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
          </Field>
        </div>
      </Panel>

      {error && <Notice kind="error">{error}</Notice>}

      {/* KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl bg-white p-4 shadow-[0_4px_20px_rgba(75,73,172,0.06)]">
          <div className="text-xs font-medium text-slate-500">Total Sales (Net Payable)</div>
          <div className="mt-1 text-2xl font-bold text-[#1F1F1F]">{inr(s.net_payable)}</div>
          <div className="mt-1 text-xs text-slate-500">Discount: {inr(s.discount_total)}</div>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-[0_4px_20px_rgba(75,73,172,0.06)]">
          <div className="text-xs font-medium text-slate-500">Total Collected</div>
          <div className="mt-1 text-2xl font-bold text-emerald-700">{inr(s.paid_total)}</div>
          <div className="mt-1 text-xs text-slate-500">Active receipts</div>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-[0_4px_20px_rgba(75,73,172,0.06)]">
          <div className="text-xs font-medium text-slate-500">Total Outstanding</div>
          <div className="mt-1 text-2xl font-bold text-red-700">{inr(s.balance_due)}</div>
          <div className="mt-1 text-xs text-slate-500">Balance due</div>
        </div>
        <div className="rounded-2xl bg-white p-4 shadow-[0_4px_20px_rgba(75,73,172,0.06)]">
          <div className="text-xs font-medium text-slate-500">Total Transactions</div>
          <div className="mt-1 text-2xl font-bold text-[#4B49AC]">{Number(s.total_bills ?? 0)}</div>
          <div className="mt-1 text-xs text-slate-500">
            {isCombined && data?.domains ? `Domains: ${data.domains.join(', ')}` : `Gross: ${inr(s.gross_total)}`}
          </div>
        </div>
      </div>

      {isCombined && data && data.byDomain.length > 0 && (
        <Panel title="Book vs Uniform Comparison" bodyClass="p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5 text-left">Domain</th>
                <th className="px-4 py-2.5 text-right">Bills</th>
                <th className="px-4 py-2.5 text-right">Gross</th>
                <th className="px-4 py-2.5 text-right">Discount</th>
                <th className="px-4 py-2.5 text-right">Net Payable</th>
                <th className="px-4 py-2.5 text-right">Collected</th>
                <th className="px-4 py-2.5 text-right">Outstanding</th>
              </tr>
            </thead>
            <tbody>
              {data.byDomain.map((d: StoreReportDomainRow) => (
                <tr key={d.domain} className="border-t border-slate-100">
                  <td className="px-4 py-2.5 font-semibold">{d.domain === 'BOOK' ? 'Book & Stationery' : 'School Uniform'}</td>
                  <td className="px-4 py-2.5 text-right">{d.total_bills}</td>
                  <td className="px-4 py-2.5 text-right">{inr(d.gross_total)}</td>
                  <td className="px-4 py-2.5 text-right">{inr(d.discount_total)}</td>
                  <td className="px-4 py-2.5 text-right font-medium">{inr(d.net_payable)}</td>
                  <td className="px-4 py-2.5 text-right text-emerald-700 font-medium">{inr(d.paid_total)}</td>
                  <td className="px-4 py-2.5 text-right text-red-700 font-medium">{inr(d.balance_due)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Collection by Payment Mode" bodyClass="p-0">
          {!data?.byPaymentMode?.length ? (
            <Empty>No payments in this period.</Empty>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 text-left">Mode</th>
                  <th className="px-4 py-2.5 text-right">Txns</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.byPaymentMode.map((p: StoreReportPaymentModeRow) => (
                  <tr key={p.payment_mode} className="border-t border-slate-100">
                    <td className="px-4 py-2.5">{storeModeLabel(p.payment_mode)}</td>
                    <td className="px-4 py-2.5 text-right">{p.txn_count}</td>
                    <td className="px-4 py-2.5 text-right font-semibold">{inr(p.total_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel title="Sales by Class" bodyClass="p-0">
          {!data?.byClass?.length ? (
            <Empty>No class sales data yet.</Empty>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 text-left">Class</th>
                  <th className="px-4 py-2.5 text-right">Bills</th>
                  <th className="px-4 py-2.5 text-right">Net</th>
                  <th className="px-4 py-2.5 text-right">Paid</th>
                  <th className="px-4 py-2.5 text-right">Due</th>
                </tr>
              </thead>
              <tbody>
                {data.byClass.map((c: StoreReportClassRow) => (
                  <tr key={c.class_name} className="border-t border-slate-100">
                    <td className="px-4 py-2.5 font-medium">{c.class_name}</td>
                    <td className="px-4 py-2.5 text-right">{c.total_bills}</td>
                    <td className="px-4 py-2.5 text-right">{inr(c.net_payable)}</td>
                    <td className="px-4 py-2.5 text-right text-emerald-700">{inr(c.paid_total)}</td>
                    <td className="px-4 py-2.5 text-right text-red-700">{inr(c.balance_due)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      <Panel title="Top Items Sold" bodyClass="p-0">
        {!data?.topItems?.length ? (
          <Empty>No item sales data yet.</Empty>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5 text-left">Domain</th>
                <th className="px-4 py-2.5 text-left">Item</th>
                <th className="px-4 py-2.5 text-left">Category</th>
                <th className="px-4 py-2.5 text-left">Size</th>
                <th className="px-4 py-2.5 text-right">Qty</th>
                <th className="px-4 py-2.5 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.topItems.map((it: StoreReportTopItemRow, idx: number) => (
                <tr key={idx} className="border-t border-slate-100">
                  <td className="px-4 py-2"><Tag tone={it.domain === 'BOOK' ? 'info' : 'neutral'}>{it.domain}</Tag></td>
                  <td className="px-4 py-2 font-medium">{it.item_name}</td>
                  <td className="px-4 py-2 text-xs text-slate-600">{it.category}</td>
                  <td className="px-4 py-2 text-xs text-slate-600">{it.size_label}</td>
                  <td className="px-4 py-2 text-right">{it.qty_sold}</td>
                  <td className="px-4 py-2 text-right font-semibold">{inr(it.total_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <Panel
        title={`Transactions (${data?.transactions?.length ?? 0})`}
        bodyClass="p-0"
        actions={
          <Btn size="sm" kind="link" onClick={() => handleExport('xlsx')}>
            <span className="flex items-center gap-1"><Download className="h-3.5 w-3.5" /> Excel</span>
          </Btn>
        }
      >
        {loading && <p className="py-8 text-center text-sm text-slate-500">Loading report…</p>}
        {!loading && !data?.transactions?.length && <Empty>No transactions found.</Empty>}
        {!loading && data && data.transactions.length > 0 && (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5 text-left">Receipt</th>
                <th className="px-4 py-2.5 text-left">Type</th>
                <th className="px-4 py-2.5 text-left">Date</th>
                <th className="px-4 py-2.5 text-left">Student</th>
                <th className="px-4 py-2.5 text-left">Class</th>
                <th className="px-4 py-2.5 text-right">Net</th>
                <th className="px-4 py-2.5 text-right">Paid</th>
                <th className="px-4 py-2.5 text-right">Balance</th>
                <th className="px-4 py-2.5 text-left">Mode</th>
                <th className="px-4 py-2.5 text-left">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.transactions.map((r: StoreReportTransactionRow, idx: number) => (
                <tr key={idx} className="border-t border-slate-100">
                  <td className="px-4 py-2 font-mono text-xs text-[#4B49AC]">{r.receipt_code}</td>
                  <td className="px-4 py-2 text-xs">{r.domain}</td>
                  <td className="px-4 py-2 text-xs whitespace-nowrap">{fmtDate(r.sale_date)}</td>
                  <td className="px-4 py-2">{r.student_name}</td>
                  <td className="px-4 py-2 text-xs">{r.class_name}{r.section_name && r.section_name !== '-' ? `-${r.section_name}` : ''}</td>
                  <td className="px-4 py-2 text-right">{inr(r.net_payable)}</td>
                  <td className="px-4 py-2 text-right text-emerald-700">{inr(r.paid_total)}</td>
                  <td className="px-4 py-2 text-right text-red-700">{inr(r.balance_due)}</td>
                  <td className="px-4 py-2 text-xs">{r.payment_modes}</td>
                  <td className="px-4 py-2"><Tag tone={r.status === 'ACTIVE' ? 'ok' : 'bad'}>{r.status}</Tag></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
