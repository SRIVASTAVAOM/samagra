'use client';

/**
 * Reusable Sales History table for Book & Stationery and School Uniform Store.
 * Supports filters, pagination, Add Partial/Balance Payment, View/Reprint Receipt,
 * and Soft-Cancel Sale with mandatory reason (all strictly permission-gated).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Receipt, Wallet, Ban } from 'lucide-react';
import { fmtDate, inr } from '@/lib/feeApi';
import { useFees } from '@/components/fees/FeeContext';
import { Btn, Empty, Field, Input, Notice, Panel, Select, Tag, useDialog, useToast } from '@/components/fees/ui';
import {
  STORE_PAYMENT_MODES,
  StoreDomain,
  StoreSaleDetail,
  StoreSaleSummary,
  buildQuery,
  errMsg,
  storeApi,
} from './storeApi';
import { STORE_PERM, hasStorePerm } from './PermissionGate';
import { PaymentModal } from './PaymentModal';
import { ReceiptModal } from './ReceiptModal';

export function SalesHistoryView({ domain }: { domain: StoreDomain }) {
  const { setup, yearId } = useFees();
  const toast = useToast();
  const dialog = useDialog();

  const canPay = hasStorePerm(domain === 'BOOK' ? STORE_PERM.BOOK_PAYMENT : STORE_PERM.UNIFORM_PAYMENT);
  const canCancel = hasStorePerm(domain === 'BOOK' ? STORE_PERM.BOOK_SALE_CANCEL : STORE_PERM.UNIFORM_SALE_CANCEL);

  const [classId, setClassId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [status, setStatus] = useState<'ALL' | 'ACTIVE' | 'CANCELLED'>('ALL');
  const [paymentMode, setPaymentMode] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState<StoreSaleSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [payTarget, setPayTarget] = useState<StoreSaleSummary | null>(null);
  const [receiptSaleId, setReceiptSaleId] = useState<number | null>(null);
  const [receiptInitial, setReceiptInitial] = useState<StoreSaleDetail | null>(null);

  const prefix = domain === 'BOOK' ? 'books' : 'uniforms';

  const load = useCallback(async () => {
    if (!yearId) return;
    setLoading(true);
    setError(null);
    try {
      const query = buildQuery({
        sessionId: yearId,
        classId,
        fromDate,
        toDate,
        status,
        paymentMode,
        q,
        page,
        limit: 20,
      });
      const res = await storeApi<{ rows: StoreSaleSummary[]; total: number }>('GET', `/${prefix}/sales${query}`);
      setRows(res.rows || []);
      setTotal(res.total || 0);
    } catch (e: unknown) {
      setError(errMsg(e, 'Failed to load sales history'));
    } finally {
      setLoading(false);
    }
  }, [yearId, classId, fromDate, toDate, status, paymentMode, q, page, prefix]);

  useEffect(() => { load(); }, [load]);

  async function handleCancel(sale: StoreSaleSummary) {
    const res = await dialog({
      heading: `Cancel ${sale.receipt_code}?`,
      text: `This will soft-cancel the sale for ${sale.student_name} and cancel all active payments linked to this receipt.`,
      fields: [{ name: 'reason', label: 'Cancellation Reason', type: 'textarea', placeholder: 'e.g. Wrong items selected / returned by parent', required: true }],
      confirm: 'Cancel Sale',
      danger: true,
    });
    if (!res) return;
    const reason = (res.reason || '').trim();
    if (reason.length < 2) {
      toast('Please provide a valid cancellation reason', true);
      return;
    }
    try {
      await storeApi('POST', `/${prefix}/sales/${sale.id}/cancel`, { reason });
      toast(`Cancelled ${sale.receipt_code}`);
      load();
    } catch (e: unknown) {
      toast(errMsg(e, 'Failed to cancel sale'), true);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div className="space-y-4">
      <Panel title="Filter Sales History">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <Field label="Search">
            <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Receipt, name, adm no" />
          </Field>
          <Field label="Class">
            <Select value={classId} onChange={(e) => { setClassId(e.target.value); setPage(1); }}>
              <option value="">All classes</option>
              {setup?.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="From Date">
            <Input type="date" value={fromDate} onChange={(e) => { setFromDate(e.target.value); setPage(1); }} />
          </Field>
          <Field label="To Date">
            <Input type="date" value={toDate} onChange={(e) => { setToDate(e.target.value); setPage(1); }} />
          </Field>
          <Field label="Payment Mode">
            <Select value={paymentMode} onChange={(e) => { setPaymentMode(e.target.value); setPage(1); }}>
              <option value="">All modes</option>
              {STORE_PAYMENT_MODES.map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
            </Select>
          </Field>
          <Field label="Status">
            <Select value={status} onChange={(e) => { setStatus(e.target.value as 'ALL' | 'ACTIVE' | 'CANCELLED'); setPage(1); }}>
              <option value="ALL">All</option>
              <option value="ACTIVE">Active</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
          </Field>
        </div>
      </Panel>

      {error && <Notice kind="error">{error}</Notice>}

      <Panel
        title={`Sales (${total})`}
        bodyClass="p-0"
        actions={<Btn size="sm" kind="secondary" onClick={load} disabled={loading}>Refresh</Btn>}
      >
        {loading && <p className="py-8 text-center text-sm text-slate-500">Loading sales…</p>}
        {!loading && rows.length === 0 && <Empty>No sales found for the selected filters.</Empty>}
        {!loading && rows.length > 0 && (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Receipt</th>
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-left">Student</th>
                <th className="px-4 py-3 text-left">Class</th>
                <th className="px-4 py-3 text-right">Net</th>
                <th className="px-4 py-3 text-right">Paid</th>
                <th className="px-4 py-3 text-right">Balance</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const bal = Number(r.balance_due);
                return (
                  <tr key={r.id} className="border-t border-slate-100 hover:bg-[#FAFBFF]">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#4B49AC]">{r.receipt_code}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-600">{fmtDate(r.sale_date)}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{r.student_name}</div>
                      <div className="text-xs text-slate-500">Adm: {r.admission_number}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {r.class_name || '-'}{r.section_name ? ` - ${r.section_name}` : ''}
                    </td>
                    <td className="px-4 py-3 text-right font-medium">{inr(r.net_payable)}</td>
                    <td className="px-4 py-3 text-right text-emerald-700 font-medium">{inr(r.paid_total)}</td>
                    <td className={`px-4 py-3 text-right font-semibold ${bal > 0 && r.status === 'ACTIVE' ? 'text-red-700' : 'text-slate-500'}`}>
                      {inr(r.balance_due)}
                    </td>
                    <td className="px-4 py-3">
                      <Tag tone={r.status === 'ACTIVE' ? 'ok' : 'bad'}>{r.status}</Tag>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Btn size="sm" kind="secondary" onClick={() => { setReceiptInitial(null); setReceiptSaleId(r.id); }}>
                          <span className="flex items-center gap-1"><Receipt className="h-3.5 w-3.5" /> Receipt</span>
                        </Btn>
                        {canPay && r.status === 'ACTIVE' && bal > 0 && (
                          <Btn size="sm" kind="primary" onClick={() => setPayTarget(r)}>
                            <span className="flex items-center gap-1"><Wallet className="h-3.5 w-3.5" /> Pay</span>
                          </Btn>
                        )}
                        {canCancel && r.status === 'ACTIVE' && (
                          <Btn size="sm" kind="danger" onClick={() => handleCancel(r)}>
                            <span className="flex items-center gap-1"><Ban className="h-3.5 w-3.5" /> Cancel</span>
                          </Btn>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-[#F0F1FA] px-4 py-3 text-xs text-slate-600">
            <span>Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <Btn size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Btn>
              <Btn size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Btn>
            </div>
          </div>
        )}
      </Panel>

      <PaymentModal
        open={Boolean(payTarget)}
        domain={domain}
        sale={payTarget}
        onClose={() => setPayTarget(null)}
        onSuccess={(updated) => {
          setPayTarget(null);
          toast('Payment recorded successfully');
          setReceiptInitial(updated);
          setReceiptSaleId(updated.id);
          load();
        }}
      />

      <ReceiptModal
        open={receiptSaleId !== null}
        domain={domain}
        saleId={receiptSaleId}
        initialSale={receiptInitial}
        onClose={() => { setReceiptSaleId(null); setReceiptInitial(null); }}
      />
    </div>
  );
}
