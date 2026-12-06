'use client';

/**
 * Shared state for the fee screens: school fee setup (years, classes, heads,
 * categories, banks), the selected academic year and its billing months, and
 * the signed-in user's counter shift.
 */
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { feeApi } from '@/lib/feeApi';

export interface FeeYear { id: string; label: string; start_date: string; end_date: string; is_current: boolean; periods: number }
export interface FeeClass { id: string; name: string; sections: { id: string; name: string }[] }
export interface FeeHead { id: number; code: string; name: string; head_type: string; is_refundable: boolean; priority: number; is_system: boolean; is_active: boolean }
export interface FeePeriod { id: number; code: string; name: string; sort_order: number; due_date: string; transport_applicable: boolean }
export interface FeeSetup {
  school: { id: string; name: string; code: string; address: string | null; contact_phone: string | null; receipt_prefix: string };
  years: FeeYear[]; currentYearId: string | null; classes: FeeClass[]; heads: FeeHead[];
  categories: { id: number; name: string; description: string | null }[]; banks: { id: number; name: string }[];
}
export interface Shift { id: number; opening_cash: string; opened_at: string; expected: string; receipts: number; by_mode: Record<string, string> }

interface Ctx {
  setup: FeeSetup | null; error: string | null;
  yearId: string | null; setYearId: (id: string) => void; year: FeeYear | null;
  periods: FeePeriod[];
  reload: () => Promise<void>;
  shift: Shift | null; refreshShift: () => Promise<void>;
}

const FeeCtx = createContext<Ctx | null>(null);

export function useFees(): Ctx {
  const c = useContext(FeeCtx);
  if (!c) throw new Error('useFees must be used inside FeeProvider');
  return c;
}

const YEAR_KEY = 'samagra_fee_year';

export function FeeProvider({ children }: { children: React.ReactNode }) {
  const [setup, setSetup] = useState<FeeSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [yearId, setYearIdState] = useState<string | null>(null);
  const [periods, setPeriods] = useState<FeePeriod[]>([]);
  const [shift, setShift] = useState<Shift | null>(null);

  const reload = useCallback(async () => {
    try {
      const s = await feeApi<FeeSetup>('GET', '/setup/context');
      setSetup(s);
      setError(null);
      setYearIdState((cur) => {
        if (cur && s.years.some((y) => y.id === cur)) return cur;
        let saved: string | null = null;
        try { saved = localStorage.getItem(YEAR_KEY); } catch { /* ignore */ }
        return saved && s.years.some((y) => y.id === saved) ? saved : s.currentYearId;
      });
    } catch (e: any) {
      setError(e.statusCode === 404
        ? 'The fee module is not available on the server yet. Deploy the latest backend from this repository, then reload this page.'
        : e.message || 'Could not load fee setup');
    }
  }, []);

  const refreshShift = useCallback(async () => {
    try { setShift(await feeApi<Shift | null>('GET', '/shifts/current')); } catch { /* not critical */ }
  }, []);

  useEffect(() => { reload(); refreshShift(); }, [reload, refreshShift]);

  useEffect(() => {
    if (!yearId) { setPeriods([]); return; }
    let live = true;
    feeApi<FeePeriod[]>('GET', `/years/${yearId}/periods`).then((p) => { if (live) setPeriods(p); }).catch(() => { if (live) setPeriods([]); });
    return () => { live = false; };
  }, [yearId, setup]);

  const setYearId = (id: string) => {
    setYearIdState(id);
    try { localStorage.setItem(YEAR_KEY, id); } catch { /* ignore */ }
  };

  const year = setup?.years.find((y) => y.id === yearId) ?? null;
  return (
    <FeeCtx.Provider value={{ setup, error, yearId, setYearId, year, periods, reload, shift, refreshShift }}>
      {children}
    </FeeCtx.Provider>
  );
}
