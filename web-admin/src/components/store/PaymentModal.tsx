'use client';

/**
 * Reusable Payment Collection Modal for subsequent/partial payments on
 * an active Book or Uniform sale.
 * Enforces max-balance check, conditional reference/bank fields,
 * double-submit lock, and per-attempt Idempotency-Key.
 */
import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { inr, todayISO } from '@/lib/feeApi';
import { Btn, Field, Input, Notice, Select } from '@/components/fees/ui';
import {
  STORE_PAYMENT_MODES,
  StoreDomain,
  StorePaymentMode,
  StoreSaleDetail,
  errMsg,
  newIdempotencyKey,
  storeApi,
} from './storeApi';

export function PaymentModal({
  open,
  domain,
  sale,
  onClose,
  onSuccess,
}: {
  open: boolean;
  domain: StoreDomain;
  sale: { id: number; receipt_code: string; student_name: string; net_payable: string | number; paid_total: string | number; balance_due: string | number } | null;
  onClose: () => void;
  onSuccess: (updated: StoreSaleDetail) => void;
}) {
  const balance = Number(sale?.balance_due ?? 0);
  const [amount, setAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<StorePaymentMode>('CASH');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [referenceNo, setReferenceNo] = useState('');
  const [bankName, setBankName] = useState('');
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState('');

  useEffect(() => {
    if (open && sale) {
      setAmount(balance > 0 ? String(balance) : '');
      setPaymentMode('CASH');
      setPaymentDate(todayISO());
      setReferenceNo('');
      setBankName('');
      setRemarks('');
      setError(null);
      setIdemKey(newIdempotencyKey(domain === 'BOOK' ? 'bkpay' : 'unpay'));
    }
  }, [open, sale, balance, domain]);

  if (!open || !sale) return null;

  const numAmt = Number(amount);
  const remaining = Math.max(0, balance - (Number.isFinite(numAmt) && numAmt > 0 ? numAmt : 0));
  const needsRef = paymentMode !== 'CASH';
  const needsBank = paymentMode === 'CHEQUE' || paymentMode === 'BANK_TRANSFER' || paymentMode === 'CARD';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!sale) return;
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      setError('Enter a valid payment amount greater than zero.');
      return;
    }
    if (numAmt > balance + 0.001) {
      setError(`Payment cannot exceed balance due (${inr(balance)}).`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const prefix = domain === 'BOOK' ? 'books' : 'uniforms';
      const updated = await storeApi<StoreSaleDetail>(
        'POST',
        `/${prefix}/sales/${sale.id}/payments`,
        {
          amount: numAmt,
          paymentMode,
          paymentDate,
          referenceNo: referenceNo.trim() || null,
          bankName: bankName.trim() || null,
          remarks: remarks.trim() || null,
          idempotencyKey: idemKey,
        },
        { idempotencyKey: idemKey }
      );
      onSuccess(updated);
    } catch (err: unknown) {
      setError(errMsg(err, 'Failed to record payment'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#F0F1FA] px-5 py-3.5">
          <div>
            <h3 className="text-base font-semibold text-[#1F1F1F]">Collect Payment</h3>
            <p className="text-xs text-slate-500">{sale.receipt_code} • {sale.student_name}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#F5F7FF] p-3 text-center text-xs">
            <div>
              <div className="text-slate-500">Net Payable</div>
              <div className="mt-0.5 font-semibold text-slate-900">{inr(sale.net_payable)}</div>
            </div>
            <div>
              <div className="text-slate-500">Paid So Far</div>
              <div className="mt-0.5 font-semibold text-emerald-700">{inr(sale.paid_total)}</div>
            </div>
            <div>
              <div className="text-slate-500">Balance Due</div>
              <div className="mt-0.5 font-semibold text-red-700">{inr(balance)}</div>
            </div>
          </div>

          {error && <Notice kind="error">{error}</Notice>}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount (₹)" hint={`Max: ${inr(balance)}`}>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                max={balance}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
              />
            </Field>
            <Field label="Payment Date">
              <Input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} required />
            </Field>
          </div>

          <Field label="Payment Mode">
            <Select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as StorePaymentMode)}>
              {STORE_PAYMENT_MODES.map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
            </Select>
          </Field>

          {needsRef && (
            <div className={needsBank ? 'grid grid-cols-2 gap-3' : ''}>
              <Field label="Reference / UTR / Cheque No">
                <Input value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} placeholder="Optional ref no" />
              </Field>
              {needsBank && (
                <Field label="Bank Name">
                  <Input value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="Bank name" />
                </Field>
              )}
            </div>
          )}

          <Field label="Remarks">
            <Input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional note" />
          </Field>

          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <span>Remaining balance after payment:</span>
            <strong className={remaining > 0 ? 'text-amber-700' : 'text-emerald-700'}>{inr(remaining)}</strong>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Btn kind="secondary" onClick={onClose} disabled={submitting}>Cancel</Btn>
            <Btn kind="primary" type="submit" disabled={submitting || balance <= 0}>
              {submitting ? 'Saving…' : 'Save Payment'}
            </Btn>
          </div>
        </form>
      </div>
    </div>
  );
}
