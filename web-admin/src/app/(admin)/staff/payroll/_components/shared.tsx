'use client';

import React from 'react';

export type HeadType = 'EARNING' | 'DEDUCTION';

export type SalaryHead = { id: number; name: string; head_type: HeadType; prorate: boolean; sort_order: number; is_active: boolean };

export type StaffSalary = {
  id: string;
  name: string;
  employee_code: string | null;
  designation: string | null;
  bank_account_no: string | null;
  bank_ifsc: string | null;
  structure: { structureId: number; effectiveFrom: string; items: Array<{ headId: number; amount: number }>; gross: number; deductions: number } | null;
};

export type LineItem = { headId: number; headName: string; headType: HeadType; prorate: boolean; fullAmount: number; amount: number; isManual: boolean };

export type PayrollLine = {
  id: number;
  staff_id: string;
  staff_name: string;
  employee_code: string | null;
  designation: string | null;
  days_in_month: number;
  present_days: number;
  absent_days: number;
  leave_days: number;
  half_days: number;
  payable_days: number;
  days_source: 'AUTO' | 'MANUAL';
  gross: number;
  deductions: number;
  net: number;
  payment_status: 'PAID' | 'UNPAID';
  paid_on: string | null;
  payment_mode: string | null;
  payment_ref: string | null;
  bank_account_no: string | null;
  bank_ifsc: string | null;
  items: LineItem[];
};

export type SheetHead = { head_id: number; head_name: string; head_type: HeadType };

export type MonthSheet = {
  month: string;
  sheet: { id: number; month: string; status: 'DRAFT' | 'FINAL'; finalized_at: string | null; finalized_by_name: string | null } | null;
  lines: PayrollLine[];
  heads: SheetHead[];
  daysInMonth: number;
};

const pad = (n: number) => String(n).padStart(2, '0');
export const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
export const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const monthLabel = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
};
export const rupees = (n: number | null | undefined) =>
  Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
export const fmtDate = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

export const inputCls = (err?: string) =>
  `w-full h-10 px-3 rounded-lg border bg-white text-sm text-slate-900 outline-none transition
   focus:ring-2 focus:ring-[#0060e0]/20 focus:border-[#0060e0] ${err ? 'border-red-400' : 'border-slate-200'}`;

export const btnPrimary = 'inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#0060e0] hover:bg-[#004fba] disabled:opacity-60 text-white text-sm font-semibold transition cursor-pointer';
export const btnSecondary = 'inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-700 text-sm font-semibold transition cursor-pointer';

export function Field({ label, required, error, children }: { label: string; required?: boolean; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-slate-600 mb-1">
        {label} {required && <span className="text-red-500">*</span>}
      </span>
      {children}
      {error && <span className="block mt-1 text-xs text-red-600">{error}</span>}
    </label>
  );
}

export function Notice({ msg }: { msg: { type: 'ok' | 'err'; text: string } | null }) {
  if (!msg) return null;
  return (
    <div className={`rounded-lg px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
      {msg.text}
    </div>
  );
}

export const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
