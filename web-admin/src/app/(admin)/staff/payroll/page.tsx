'use client';

import React from 'react';
import { Wallet, CalendarDays, Users, ListTree, History } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useTenant } from '@/context/TenantContext';
import { SalaryHead, StaffSalary, errText } from './_components/shared';
import MonthlyTab from './_components/MonthlyTab';
import StaffSalaryTab from './_components/StaffSalaryTab';
import HeadsTab from './_components/HeadsTab';
import LogTab from './_components/LogTab';

type Tab = 'month' | 'staff' | 'heads' | 'log';
const TABS: Array<[Tab, string, typeof Wallet]> = [
  ['month', 'Monthly Salary', CalendarDays],
  ['staff', 'Staff Salary', Users],
  ['heads', 'Salary Heads', ListTree],
  ['log', 'Activity Log', History],
];

export default function PayrollPage() {
  const { branding } = useTenant();
  const school = {
    name: branding?.name ?? '',
    logoUrl: branding?.logoUrl ?? '',
    address: branding?.address ?? '',
    phone: branding?.phone ?? '',
  };
  const [tab, setTab] = React.useState<Tab>('month');
  const [heads, setHeads] = React.useState<SalaryHead[]>([]);
  const [staff, setStaff] = React.useState<StaffSalary[]>([]);
  const [error, setError] = React.useState('');

  const loadHeads = React.useCallback(async () => {
    try { setHeads(await apiRequest<SalaryHead[]>('/payroll/heads')); } catch (e) { setError(errText(e, 'Could not load payroll')); }
  }, []);
  const loadStaff = React.useCallback(async () => {
    try { setStaff(await apiRequest<StaffSalary[]>('/payroll/staff')); } catch (e) { setError(errText(e, 'Could not load payroll')); }
  }, []);

  React.useEffect(() => {
    const t = setTimeout(() => { void loadHeads(); void loadStaff(); }, 0);
    return () => clearTimeout(t);
  }, [loadHeads, loadStaff]);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#eaf4ff] text-[#0060e0] flex items-center justify-center">
          <Wallet className="w-5 h-5" />
        </span>
        <h1 className="text-xl font-bold text-[#0f1d3a]">Payroll</h1>
      </div>

      <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1">
        {TABS.map(([value, label, Icon]) => (
          <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)}
            className={`inline-flex items-center gap-1.5 h-8 px-4 rounded-md text-sm font-semibold transition cursor-pointer ${tab === value ? 'bg-white text-[#0f1d3a] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
            <Icon className="w-4 h-4" /> {label}
          </button>
        ))}
      </div>

      {error && <div className="rounded-lg px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200">{error}</div>}

      {tab === 'month' && <MonthlyTab heads={heads} school={school} />}
      {tab === 'staff' && <StaffSalaryTab heads={heads} staff={staff} reload={loadStaff} />}
      {tab === 'heads' && <HeadsTab heads={heads} reload={loadHeads} />}
      {tab === 'log' && <LogTab />}
    </div>
  );
}
