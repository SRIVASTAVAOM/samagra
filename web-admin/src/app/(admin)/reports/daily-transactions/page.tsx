'use client';

/**
 * The daily transactions list now lives in Fees → Receipts & Cheques.
 * This route is kept so existing dashboard links keep working.
 */
import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

function Redirect() {
  const router = useRouter();
  const sp = useSearchParams();
  useEffect(() => {
    const q = new URLSearchParams({ tab: 'receipts' });
    const mode = sp.get('mode'); const date = sp.get('date');
    if (mode) q.set('mode', mode);
    if (date) q.set('date', date);
    router.replace(`/fees/receipts?${q}`);
  }, [router, sp]);
  return <p className="p-8 text-sm text-slate-500">Opening receipts…</p>;
}

export default function DailyTransactionsRedirect() {
  return <Suspense fallback={null}><Redirect /></Suspense>;
}
