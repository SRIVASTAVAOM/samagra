'use client';

/** Management dashboard: students, staff, admin IDs and fees at a glance (chosen session). */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Bar, Card, Empty, Figures, Notice, PageTitle, Stat, errText, fmtDate, num, qs, rupees, td, th, tr, useMg } from './_components/shared';
import { ExpensePanel } from './_components/expense';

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

/** One line of a list panel that opens another page. */
function Line({ href, label, hint, value, tone = 'text-slate-900' }: { href: string; label: string; hint?: string; value: string; tone?: string }) {
  return (
    <Link href={href} className="group flex items-center gap-3 px-4 py-3 border-t border-slate-200 hover:bg-slate-50">
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium text-slate-900">{label}</span>
        {hint && <span className="block text-[13px] text-slate-600">{hint}</span>}
      </span>
      <span className={`text-lg font-bold tabular-nums ${tone}`}>{value}</span>
      <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-slate-900" aria-hidden="true" />
    </Link>
  );
}

export default function ManagementDashboard() {
  const router = useRouter();
  const { sessionId } = useMg();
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

  const maxStrength = Math.max(1, ...classes.map((c) => Number(c.strength || 0)));

  return (
    <div className="space-y-6">
      <PageTitle title="School overview" sub={data ? `Session ${data.session.label}${f ? `, fees as of ${fmtDate(f.asOf)}` : ''}` : error ? undefined : 'Loading...'} />
      {error && <Notice kind="error">{error}</Notice>}

      {data && (
        <>
          {f && (
            <section className="bg-white rounded-md border border-slate-300 grid lg:grid-cols-2">
              <Link href="/management/fees?tab=dues" className="block p-5 sm:p-6 hover:bg-slate-50">
                <h2 className="text-base font-bold text-slate-900">Fees collected this session</h2>
                <div className="text-4xl sm:text-5xl font-bold tracking-tight tabular-nums text-slate-900 mt-3 break-words">{rupees(f.session.paid)}</div>
                <p className="text-sm text-slate-600 mt-1">out of {rupees(f.session.net)}</p>
                <div className="flex h-4 mt-6 bg-amber-200" role="img" aria-label={`${paidPct}% collected`}>
                  <div className="bg-emerald-600" style={{ width: `${Math.min(100, paidPct)}%` }} />
                </div>
                <div className="flex justify-between gap-3 text-sm mt-2">
                  <span className="text-emerald-700 font-semibold">{paidPct}% collected</span>
                  <span className="text-amber-800 font-semibold">{rupees(f.session.balance)} balance</span>
                </div>
              </Link>
              <div className="border-t lg:border-t-0 lg:border-l border-slate-300 flex flex-col justify-center [&>a:first-child]:border-t-0">
                <Line href="/management/fees" label="Today" hint={`${num(f.today.receipts)} receipts`} value={rupees(f.today.amount)} />
                <Line href="/management/fees" label="This month" hint={`${num(f.month.receipts)} receipts`} value={rupees(f.month.amount)} />
                <Line href="/management/fees?tab=defaulters" label="Overdue till today" hint={`${num(f.overdue.students)} students`} value={rupees(f.overdue.amount)} tone="text-rose-700" />
              </div>
            </section>
          )}

          <ExpensePanel />

          <section>
            <h2 className="text-base font-bold text-slate-900 mb-2.5">Students</h2>
            <Figures>
              <Stat label="Studying now" value={num(data.students.strength)} onClick={() => go('/management/students?status=ACTIVE')} />
              <Stat label="New admissions" value={num(data.students.new_admissions)} onClick={() => go('/management/students?status=NEW')} />
              <Stat label="TC issued" value={num(data.students.tc)} onClick={() => go('/management/students?status=TC')} />
              <Stat label="Left or passed out" value={num(data.students.left_count)} onClick={() => go('/management/students?status=LEFT')} />
              <Stat label="Inactive" value={num(data.students.inactive)} tone={data.students.inactive > 0 ? 'rose' : 'slate'} onClick={() => go('/management/students?status=INACTIVE')} />
            </Figures>
          </section>

          <div className="grid lg:grid-cols-3 gap-6 items-start">
            <Card title="Class strength" className="lg:col-span-2 overflow-hidden">
              {classes.length === 0 ? <Empty>No students enrolled in this session</Empty> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm tabular-nums">
                    <thead>
                      <tr className={tr}>
                        <th className={`${th} text-left`}>Class</th>
                        <th className={`${th} text-left w-2/5`}>Strength</th>
                        <th className={`${th} text-right`}>Boys</th>
                        <th className={`${th} text-right`}>Girls</th>
                        <th className={`${th} text-right`}>New</th>
                        <th className={`${th} text-right`}>TC</th>
                        <th className={`${th} text-right`}>Inactive</th>
                      </tr>
                    </thead>
                    <tbody>
                      {classes.map((c) => (
                        <tr key={c.class_id} className={`${tr} hover:bg-slate-50 cursor-pointer`} onClick={() => go(`/management/students?classId=${c.class_id}`)}>
                          <td className={`${td} font-semibold`}>
                            <Link href={`/management/students?classId=${c.class_id}`} onClick={(e) => e.stopPropagation()} className="hover:underline">{c.class}</Link>
                          </td>
                          <td className={td}>
                            <span className="flex items-center gap-3 min-w-32">
                              <span className="w-9 text-right font-bold">{num(c.strength)}</span>
                              <Bar percent={(100 * Number(c.strength || 0)) / maxStrength} />
                            </span>
                          </td>
                          <td className={`${td} text-right`}>{num(c.boys)}</td>
                          <td className={`${td} text-right`}>{num(c.girls)}</td>
                          <td className={`${td} text-right`}>{num(c.new_admissions)}</td>
                          <td className={`${td} text-right`}>{num(c.tc)}</td>
                          <td className={`${td} text-right`}>{num(c.inactive)}</td>
                        </tr>
                      ))}
                      <tr className="border-t-2 border-slate-900 font-bold">
                        <td className={td}>Total</td>
                        {(['strength', 'boys', 'girls', 'new_admissions', 'tc', 'inactive'] as const).map((k) => (
                          <td key={k} className={`${td} ${k === 'strength' ? '' : 'text-right'}`}>
                            <span className={k === 'strength' ? 'inline-block w-9 text-right' : ''}>{num(classes.reduce((a, r) => a + Number(r[k] || 0), 0))}</span>
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
            <Card title="Staff and admin IDs">
              <Line href="/management/staff" label="Active staff" value={num(data.staff.active)} />
              <Line href="/management/staff?status=INACTIVE" label="Inactive staff" value={num(data.staff.inactive)} />
              <Line href="/management/admins" label="Active admin IDs" value={num(data.admins.active)} />
              <Line href="/management/admins" label="Inactive admin IDs" value={num(data.admins.inactive)} />
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
