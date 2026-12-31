'use client';

/** Payments Received tab: old receipts, one row per receipt and month. */
import React from 'react';
import { fmtDate, inr, modeLabel } from '@/lib/feeApi';
import { Tag } from '@/components/fees/ui';
import { BaseResult, BaseRow, UploadSteps } from './FeeDetailsUpload';

interface PaymentRow extends BaseRow {
  receiptNo: string; date: string; month: string; amount: number | null; mode: string;
  receiptStatus: string; receiptCode: string | null; balance: number | null;
}
interface PaymentResult extends BaseResult<PaymentRow> { receipts: number; notCounted: number }

const receipts = (n: number) => `${n} receipt${n === 1 ? '' : 's'}`;

export default function PaymentUpload({ yearId }: { yearId: string }) {
  return (
    <UploadSteps<PaymentRow, PaymentResult>
      yearId={yearId} path="payments" fileName="payments-received.xlsx"
      about={<>For receipts issued before joining Samagra. Write one row per receipt and month, with each amount under its fee head. Extra money goes to the next month of the same fee head.</>}
      cells={[
        { label: 'Old receipt', show: (r) => <>{r.receiptNo}{['CANCELLED', 'BOUNCED'].includes(r.receiptStatus) && <span className="ml-2"><Tag tone="hold">{r.receiptStatus === 'CANCELLED' ? 'Cancelled' : 'Bounced'}</Tag></span>}</> },
        { label: 'Date', show: (r) => (/^\d{4}-\d{2}-\d{2}$/.test(r.date) ? fmtDate(r.date) : r.date) },
        { label: 'Month', show: (r) => r.month },
        { label: 'Mode', show: (r) => r.mode && modeLabel(r.mode) },
        { label: 'Total', right: true, show: (r) => (r.amount === null ? '' : inr(r.amount)) },
        { label: 'Balance after', right: true, show: (r) => (r.balance === null ? '' : inr(r.balance)) },
      ]}
      count={(t) => receipts(t.receipts)}
      summary={(t) => <>{receipts(t.receipts)}, {inr(t.totalAmount)} received{t.notCounted > 0 && ` (${receipts(t.notCounted)} cancelled or bounced, not counted)`}</>}
      okText={(r) => r.receiptCode}
    />
  );
}
