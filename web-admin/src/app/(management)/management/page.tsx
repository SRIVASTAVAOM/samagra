'use client';

/** Management dashboard: students, staff, admin IDs and fees at a glance (chosen session). */
import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import { Card, Notice, PageTitle, Stat, errText, num, qs, rupees, useMg, fmtDate } from './_components/shared';

type Counts = { enrolled: number; strength: number; new_admissions: number; tc: number; left_count: number; inactive: number };
type Dash = {
  session: { label: string };
  students: Counts;
  staff: { active: number; inactive: number };
  admins: { active: number; inactive: number };
  fees: null | {
    asOf: string;
    today: { amount: number; receipts: number };
    month: { amount: number; receipts: number };
    session: { net: number; paid: number; balance: number };
    overdue: { amount: number; students: number };
  };
};
type ClassRow = { class_id: string; class: string; strength: number; boys: number; girls: number; new_admissions: number; tc: number; inactive: number };

export default function ManagementDashboard() {
  const router = useRouter();
  const { me, sessionId } = useMg();
  const [data, setData] = useState<Dash | null>(null);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const [d, s] = await Promise.all([
          apiRequest<Dash>(`/management/dashboard${qs({ sessionId })}`),
          apiRequest<{ classes: ClassRow[] }>(`/management/students/summary${qs({ sessionId })}`),
        ]);
        setData(d); setClasses(s.classes); setError(null);
      } catch (e) { setError(errText(e)); }
    }, 0);
    return () => clearTimeout(t);
  }, [sessionId]);

  const go = (path: string) => router.push(path);
  const f = data?.fees;
  const paidPct = f && f.session.net > 0 ? Math.round((100 * f.session.paid) / f.session.net) : 0;

  return (
    <div className="space-y-5">
      <PageTitle title={`Welcome${me?.full_name ? `, ${me.full_name}` : ''}`} sub={data ? `Overview of session ${data.session.label}` : 'Loading...'} />
      {error && <Notice kind="error">{error}</Notice>}

      {data && (
        <>
          <section>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Students</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
              <Stat label="Strength" value={num(data.students.strength)} tone="indigo" hint="Active students" onClick={() => go('/management/students?status=ACTIVE')} />
              <Stat label="New admission" value={num(data.students.new_admissions)} tone="emerald" onClick={() => go('/management/students?status=NEW')} />
              <Stat label="TC" value={num(data.students.tc)} tone="amber" onClick={() => go('/management/students?status=TC')} />
              <Stat label="Left / passed out" value={num(data.students.left_count)} onClick={() => go('/management/students?status=LEFT')} />
              <Stat label="Inactive" value={num(data.students.inactive)} tone="rose" onClick={() => go('/management/students?status=INACTIVE')} />
            </div>
          </section>

          <section>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Staff &amp; admin</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <Stat label="Staff active" value={num(data.staff.active)} tone="indigo" onClick={() => go('/management/staff')} />
              <Stat label="Staff inactive" value={num(data.staff.inactive)} tone="rose" onClick={() => go('/management/staff?status=INACTIVE')} />
              <Stat label="Admin IDs active" value={num(data.admins.active)} tone="emerald" onClick={() => go('/management/admins')} />
              <Stat label="Admin IDs inactive" value={num(data.admins.inactive)} tone="rose" onClick={() => go('/management/admins')} />
            </div>
          </section>

          {f && (
            <section>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Fees</h2>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <Stat label="Today's collection" value={rupees(f.today.amount)} hint={`${num(f.today.receipts)} receipts · ${fmtDate(f.asOf)}`} tone="emerald" onClick={() => go('/management/fees')} />
                <Stat label="This month" value={rupees(f.month.amount)} hint={`${num(f.month.receipts)} receipts`} tone="emerald" onClick={() => go('/management/fees')} />
                <Stat label="Overdue (till today)" value={rupees(f.overdue.amount)} hint={`${num(f.overdue.students)} students`} tone="rose" onClick={() => go('/management/fees?tab=defaulters')} />
                <Stat label="Session balance" value={rupees(f.session.balance)} hint={`${paidPct}% collected`} tone="amber" onClick={() => go('/management/fees?tab=dues')} />
              </div>
              <Card className="p-4 mt-2.5">
                <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-600 mb-2">
                  <span>Session fee: <b className="text-slate-900">{rupees(f.session.net)}</b></span>
                  <span>Collected: <b className="text-emerald-700">{rupees(f.session.paid)}</b></span>
                  <span>Balance: <b className="text-amber-700">{rupees(f.session.balance)}</b></span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden" role="img" aria-label={`${paidPct}% collected`}>
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${Math.min(100, paidPct)}%` }} />
                </div>
              </Card>
            </section>
          )}

          <section>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Class-wise strength</h2>
            <Card className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-500 text-xs">
                  <tr>
                    <th className="text-left font-semibold px-3 py-2">Class</th>
                    <th className="text-right font-semibold px-3 py-2">Strength</th>
                    <th className="text-right font-semibold px-3 py-2">Boys</th>
                    <th className="text-right font-semibold px-3 py-2">Girls</th>
                    <th className="text-right font-semibold px-3 py-2">New</th>
                    <th className="text-right font-semibold px-3 py-2">TC</th>
                    <th className="text-right font-semibold px-3 py-2">Inactive</th>
                  </tr>
                </thead>
                <tbody>
                  {classes.map((c) => (
                    <tr key={c.class_id} className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer" onClick={() => go(`/management/students?classId=${c.class_id}`)}>
                      <td className="px-3 py-2 font-semibold text-slate-800">{c.class}</td>
                      <td className="px-3 py-2 text-right font-bold text-indigo-700">{num(c.strength)}</td>
                      <td className="px-3 py-2 text-right">{num(c.boys)}</td>
                      <td className="px-3 py-2 text-right">{num(c.girls)}</td>
                      <td className="px-3 py-2 text-right">{num(c.new_admissions)}</td>
                      <td className="px-3 py-2 text-right">{num(c.tc)}</td>
                      <td className="px-3 py-2 text-right">{num(c.inactive)}</td>
                    </tr>
                  ))}
                  {classes.length > 0 && (
                    <tr className="border-t-2 border-slate-200 font-bold bg-slate-50">
                      <td className="px-3 py-2">Total</td>
                      {(['strength', 'boys', 'girls', 'new_admissions', 'tc', 'inactive'] as const).map((k) => (
                        <td key={k} className="px-3 py-2 text-right">{num(classes.reduce((a, r) => a + Number(r[k] || 0), 0))}</td>
                      ))}
                    </tr>
                  )}
                  {classes.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-400">No students enrolled in this session</td></tr>}
                </tbody>
              </table>
            </Card>
          </section>
        </>
      )}
    </div>
  );
}
