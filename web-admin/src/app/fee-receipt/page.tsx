'use client';

/** Printable fee receipt: /fee-receipt?id=123 (staff login required). */
import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { feeApi, inr, fmtDate, title, modeLabel, rupeesInWords } from '@/lib/feeApi';
import { getCurrentUser } from '@/lib/api';

function ReceiptView() {
  const id = useSearchParams().get('id');
  const [r, setR] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (typeof window !== 'undefined' && !getCurrentUser()) { window.location.href = `${window.location.origin}/login`; return; }
    if (!id) { setErr('No receipt selected.'); return; }
    feeApi('GET', `/receipts/${encodeURIComponent(id)}`).then(setR).catch((e) => setErr(e.message));
  }, [id]);

  if (err) return <p className="p-8 text-sm text-red-700">{err}</p>;
  if (!r) return <p className="p-8 text-sm text-slate-500">Loading receipt…</p>;

  // Group items by fee head, listing months
  const groups = new Map<string, { months: string[]; amount: number }>();
  for (const it of r.items) {
    // Previous year's dues collected on this receipt print as "Last Year Balance"
    const key = it.is_last_year ? `Last Year Balance (${it.due_session_name}) - ${it.head_name}` : it.head_name;
    const g = groups.get(key) ?? { months: [], amount: 0 };
    if (it.period_code) g.months.push(title(it.period_code));
    g.amount += Number(it.amount);
    groups.set(key, g);
  }
  const voided = r.status !== 'ACTIVE';

  return (
    <div className="min-h-screen bg-slate-100 print:bg-white py-6 print:py-0">
      <div className="no-print max-w-[720px] mx-auto mb-3 flex justify-end gap-2 px-4">
        <button onClick={() => window.print()} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">Print</button>
        <button onClick={() => window.close()} className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm">Close</button>
      </div>
      <article className="relative max-w-[720px] mx-auto bg-white border border-slate-300 print:border-0 px-8 py-7 text-[13px] text-slate-900 overflow-hidden">
        {voided && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="rotate-[-20deg] border-4 border-red-500/60 px-6 py-2 text-5xl font-bold tracking-widest text-red-500/60">
              {r.status === 'BOUNCED' ? 'CHEQUE RETURNED' : 'CANCELLED'}
            </span>
          </div>
        )}
        <header className="text-center border-b border-slate-300 pb-3">
          <h1 className="text-xl font-bold uppercase tracking-wide">{r.school_name}</h1>
          {r.school_address && <p className="text-slate-600">{r.school_address}</p>}
          {r.school_phone && <p className="text-slate-600">Phone: {r.school_phone}</p>}
          <p className="mt-2 inline-block border border-slate-400 px-3 py-0.5 text-xs font-semibold uppercase tracking-widest">Fee Receipt</p>
        </header>

        <dl className="grid grid-cols-2 gap-x-8 gap-y-1 py-3 border-b border-slate-200">
          <div className="flex gap-2"><dt className="text-slate-500 w-24">Receipt no.</dt><dd className="font-semibold">{r.receipt_code}</dd></div>
          <div className="flex gap-2"><dt className="text-slate-500 w-24">Date</dt><dd>{fmtDate(r.receipt_date)}</dd></div>
          <div className="flex gap-2"><dt className="text-slate-500 w-24">Student</dt><dd className="font-semibold">{r.student_name}</dd></div>
          <div className="flex gap-2"><dt className="text-slate-500 w-24">Adm. no.</dt><dd>{r.adm_no}</dd></div>
          <div className="flex gap-2"><dt className="text-slate-500 w-24">Class</dt><dd>{r.class_name}{r.section ? ` ${r.section}` : ''}</dd></div>
          <div className="flex gap-2"><dt className="text-slate-500 w-24">Session</dt><dd>{r.session_name}</dd></div>
          {r.old_receipt_no && <div className="flex gap-2 col-span-2"><dt className="text-slate-500 w-24">Old receipt no.</dt><dd>{r.old_receipt_no}</dd></div>}
          {r.father_name && <div className="flex gap-2 col-span-2"><dt className="text-slate-500 w-24">Father</dt><dd>{r.father_name}</dd></div>}
        </dl>

        <table className="w-full mt-3">
          <thead>
            <tr className="border-b border-slate-400 text-left">
              <th className="py-1.5 w-10 font-semibold">#</th>
              <th className="py-1.5 font-semibold">Particulars</th>
              <th className="py-1.5 text-right font-semibold">Amount (₹)</th>
            </tr>
          </thead>
          <tbody>
            {[...groups].map(([h, g], i) => (
              <tr key={h} className="border-b border-slate-100">
                <td className="py-1.5">{i + 1}</td>
                <td className="py-1.5">{h}{g.months.length > 0 && <span className="text-slate-600"> ({g.months.join(', ')})</span>}</td>
                <td className="py-1.5 text-right tabular-nums">{g.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-400">
              <td />
              <td className="py-2 font-semibold">Total received</td>
              <td className="py-2 text-right font-bold tabular-nums">{Number(r.total_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
            </tr>
          </tfoot>
        </table>
        <p className="mt-1"><span className="text-slate-500">In words:</span> {rupeesInWords(Number(r.total_amount))}</p>

        <div className="mt-3">
          <span className="text-slate-500">Paid by: </span>
          {r.payments.map((p: any, i: number) => (
            <span key={p.id}>
              {i > 0 && ', '}
              {modeLabel(p.mode)} {inr(p.amount, 2)}
              {p.instrument_no && ` (${p.mode === 'CHEQUE' || p.mode === 'DD' ? 'No. ' : 'Ref. '}${p.instrument_no}${p.bank_name ? ', ' + title(p.bank_name) : ''})`}
              {p.status === 'PENDING' && ' – subject to clearance'}
              {p.status === 'BOUNCED' && ' – returned'}
            </span>
          ))}
        </div>
        {r.remarks && <p className="mt-1"><span className="text-slate-500">Remarks:</span> {r.remarks}</p>}
        {r.status === 'CANCELLED' && <p className="mt-1 text-red-700">Cancelled on {fmtDate(String(r.cancelled_at).slice(0, 10))}: {r.cancel_reason}</p>}

        <footer className="mt-10 flex items-end justify-between text-slate-600">
          <p className="text-xs">{r.channel === 'ONLINE' ? 'Paid online. This is a computer-generated receipt.' : `Received by ${r.collected_by_name ?? 'office'}.`}</p>
          <p className="border-t border-slate-400 pt-1 px-6 text-xs">Authorised signatory</p>
        </footer>
      </article>
    </div>
  );
}

export default function FeeReceiptPage() {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-slate-500">Loading receipt…</p>}>
      <ReceiptView />
    </Suspense>
  );
}
