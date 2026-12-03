'use client';

/** Parent payment page opened from a payment link: /pay?order=...&t=... (no login). */
import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { feeApi, inr, fmtDate } from '@/lib/feeApi';

declare global { interface Window { Razorpay?: any } }

function loadRazorpay(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load the payment window. Check your internet connection.'));
    document.body.appendChild(s);
  });
}

function PayView() {
  const sp = useSearchParams();
  const order = sp.get('order') ?? '';
  const t = sp.get('t') ?? '';
  const q = `?t=${encodeURIComponent(t)}`;
  const [o, setO] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setO(await feeApi('GET', `/public/orders/${encodeURIComponent(order)}${q}`, undefined, { auth: false })); setErr(null); }
    catch (e: any) { setErr(e.message); }
  }, [order, q]);
  useEffect(() => { if (order) load(); else setErr('This payment link is incomplete.'); }, [order, load]);

  const verify = async (payload: { razorpay_payment_id: string; razorpay_signature: string }) => {
    await feeApi('POST', `/public/orders/${encodeURIComponent(order)}/verify${q}`, payload, { auth: false });
    await load();
  };

  const pay = async () => {
    setBusy(true); setErr(null);
    try {
      if (o.gateway === 'MOCK') {
        const sig = await feeApi('POST', `/public/orders/${encodeURIComponent(order)}/mock-pay${q}`, {}, { auth: false });
        await verify(sig);
        return;
      }
      await loadRazorpay();
      await new Promise<void>((resolve, reject) => {
        const rz = new window.Razorpay({
          key: o.keyId, order_id: o.gateway_order_id, amount: Math.round(Number(o.amount) * 100), currency: 'INR',
          name: o.school_name, description: `Fees for ${o.student_name} (${o.adm_no})`,
          handler: (resp: any) => verify(resp).then(resolve, reject),
          modal: { ondismiss: () => resolve() },
        });
        rz.on('payment.failed', (r: any) => reject(new Error(r?.error?.description || 'Payment failed')));
        rz.open();
      });
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <main className="min-h-screen bg-slate-100 flex items-start justify-center px-4 py-10">
      <div className="w-full max-w-sm bg-white border border-slate-200 rounded-lg p-6">
        {!o && !err && <p className="text-sm text-slate-500">Loading…</p>}
        {o && (
          <>
            <h1 className="text-lg font-semibold text-slate-900">{o.school_name}</h1>
            <p className="text-sm text-slate-600 mt-0.5">{o.student_name}, Adm. no {o.adm_no}, {o.class_name}</p>
            <div className="flex justify-between items-baseline border-y border-dashed border-slate-300 py-3 my-4">
              <span className="text-sm font-medium text-slate-700">{o.status === 'PAID' ? 'Amount paid' : 'Amount due'}</span>
              <span className="text-xl font-semibold tabular-nums">{inr(o.amount, 2)}</span>
            </div>
            {o.status === 'PAID' ? (
              <div className="rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm text-emerald-900">
                Payment received. Receipt {o.receipt_code}{o.receipt_date ? ` dated ${fmtDate(o.receipt_date)}` : ''}. You can close this page.
              </div>
            ) : o.status === 'REVIEW' ? (
              <div className="rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-900">
                Payment received. The school office will issue the receipt shortly.
              </div>
            ) : (
              <>
                <button onClick={pay} disabled={busy} className="w-full rounded-md bg-indigo-600 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60">
                  {busy ? 'Please wait…' : 'Pay now'}
                </button>
                {o.gateway === 'MOCK' && <p className="text-xs text-slate-500 mt-2">Test mode: no money will be charged.</p>}
              </>
            )}
          </>
        )}
        {err && <p role="alert" className="mt-3 text-sm text-red-700">{err}</p>}
      </div>
    </main>
  );
}

export default function PayPage() {
  return (
    <Suspense fallback={<main className="p-10 text-sm text-slate-500">Loading…</main>}>
      <PayView />
    </Suspense>
  );
}
