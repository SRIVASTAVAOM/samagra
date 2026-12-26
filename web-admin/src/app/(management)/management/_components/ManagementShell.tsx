'use client';

/**
 * Frame of the Management panel: only a MANAGEMENT login gets in.
 * Desktop: sidebar. Phone: top bar + bottom tab bar. Session switcher in the top bar.
 */
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LayoutDashboard, Wallet, GraduationCap, Users, ShieldCheck, History, LogOut, ReceiptIndianRupee } from 'lucide-react';
import { apiRequest, clearSession, getCurrentUser, logoutSession } from '@/lib/api';
import { TenantProvider, useTenant } from '@/context/TenantContext';
import { MgContext, Notice, type MgMe, errText } from './shared';
import { ExpenseProvider, useTodayExpense } from './expense';

const NAV = [
  { href: '/management', label: 'Dashboard', short: 'Home', icon: LayoutDashboard },
  { href: '/management/fees', label: 'Fees', short: 'Fees', icon: Wallet, fees: true },
  { href: '/management/expenses', label: 'Expenses', short: 'Expense', icon: ReceiptIndianRupee, expense: true },
  { href: '/management/students', label: 'Students', short: 'Students', icon: GraduationCap },
  { href: '/management/staff', label: 'Staff', short: 'Staff', icon: Users },
  { href: '/management/admins', label: 'Admin IDs', short: 'Admins', icon: ShieldCheck },
  { href: '/management/logs', label: 'Activity log', short: 'Log', icon: History },
];

const SESSION_KEY = 'samagra_mg_session';

function Frame({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { branding } = useTenant();
  const expense = useTodayExpense();
  const [allowed, setAllowed] = useState(false);
  const [me, setMe] = useState<MgMe | null>(null);
  const [sessionId, setSessionIdState] = useState('');
  const [error, setError] = useState<string | null>(null);

  const setSessionId = useCallback((id: string) => {
    setSessionIdState(id);
    try { localStorage.setItem(SESSION_KEY, id); } catch { /* storage off */ }
  }, []);

  useEffect(() => {
    const t = setTimeout(async () => {
      const user = getCurrentUser();
      if (!user?.roles?.includes('MANAGEMENT')) { router.replace('/login'); return; }
      setAllowed(true);
      try {
        const m = await apiRequest<MgMe>('/management/me');
        setMe(m);
        let saved = '';
        try { saved = localStorage.getItem(SESSION_KEY) || ''; } catch { /* storage off */ }
        const pick = m.sessions.find((s) => s.id === saved) ?? m.sessions.find((s) => s.is_current) ?? m.sessions[0];
        setSessionIdState(pick?.id ?? '');
      } catch (e) {
        setError(errText(e));
      }
    }, 0);
    return () => clearTimeout(t);
  }, [router]);

  const logout = async () => {
    await logoutSession();
    clearSession();
    router.replace('/login');
  };

  if (!allowed) return <div className="min-h-screen flex items-center justify-center text-sm text-slate-600">Loading...</div>;

  const nav = NAV.filter((n) => (!n.fees || me?.feesEnabled !== false) && (!n.expense || expense));
  const isOn = (href: string) => (href === '/management' ? pathname === href : pathname.startsWith(href));
  const schoolName = me?.school_name || branding.name;

  return (
    <MgContext.Provider value={{ me, sessionId, setSessionId }}>
      <div className="min-h-screen w-full bg-slate-50 md:flex">
        {/* Sidebar (desktop) */}
        <aside className="hidden md:flex md:flex-col w-56 shrink-0 bg-indigo-800 text-white h-screen sticky top-0">
          <div className="px-5 pt-6 pb-5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={branding.logoUrl} alt="" className="w-12 h-12 rounded-md object-contain bg-white p-1" />
            <div className="text-base font-bold leading-snug mt-3 break-words">{schoolName}</div>
            <div className="text-sm text-indigo-200">Management</div>
          </div>
          <nav className="flex-1 overflow-y-auto" aria-label="Management">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} aria-current={isOn(n.href) ? 'page' : undefined}
                className={`flex items-center gap-3 pl-4 pr-5 h-11 text-[15px] border-l-4 transition-colors ${isOn(n.href) ? 'border-purple-400 bg-indigo-700 font-bold' : 'border-transparent text-indigo-100 hover:bg-indigo-700'}`}>
                <n.icon className="w-[18px] h-[18px]" strokeWidth={1.75} /> {n.label}
              </Link>
            ))}
          </nav>
          <div className="px-5 py-4 border-t border-indigo-600">
            <div className="text-sm font-semibold truncate">{me?.full_name || me?.identifier || ''}</div>
            <div className="text-[13px] text-indigo-200 truncate">{me?.designation || 'Management'}</div>
            <button onClick={logout} className="mt-3 flex items-center gap-2 text-sm font-semibold text-indigo-100 hover:text-white cursor-pointer">
              <LogOut className="w-4 h-4" /> Logout
            </button>
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col">
          {/* Top bar */}
          <header className="sticky top-0 z-30 bg-indigo-800 text-white md:bg-white md:text-slate-900 md:border-b md:border-slate-300 px-4 sm:px-6 h-14 flex items-center gap-3">
            <div className="md:hidden flex items-center gap-2.5 min-w-0 flex-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={branding.logoUrl} alt="" className="w-8 h-8 rounded object-contain bg-white p-0.5" />
              <div className="text-[15px] font-bold truncate">{schoolName}</div>
            </div>
            <div className="hidden md:block flex-1" />
            {me && me.sessions.length > 0 && (
              <label className="flex items-center gap-2 text-sm md:text-slate-600">
                <span className="hidden sm:inline">Session</span>
                <select value={sessionId} onChange={(e) => setSessionId(e.target.value)} aria-label="Session"
                  className="h-9 text-sm font-semibold px-2 rounded-md border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-400">
                  {me.sessions.map((s) => <option key={s.id} value={s.id}>{s.label}{s.is_current ? ' (current)' : ''}</option>)}
                </select>
              </label>
            )}
            <button onClick={logout} className="md:hidden p-2 -mr-2 cursor-pointer" aria-label="Logout">
              <LogOut className="w-5 h-5" />
            </button>
          </header>

          <main className="flex-1 px-4 sm:px-6 pt-6 pb-28 md:pb-10 max-w-6xl w-full">
            {error ? <Notice kind="error">{error}</Notice> : (me && sessionId ? children : (
              <div className="py-16 text-sm text-slate-600">{me ? 'This school has no session yet' : 'Loading...'}</div>
            ))}
          </main>
        </div>

        {/* Bottom tabs (phone) */}
        <nav aria-label="Management" className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-300 grid" style={{ gridTemplateColumns: `repeat(${nav.length}, minmax(0, 1fr))` }}>
          {nav.map((n) => (
            <Link key={n.href} href={n.href} aria-current={isOn(n.href) ? 'page' : undefined}
              className={`flex flex-col items-center gap-1 pt-2 pb-2.5 text-[11px] border-t-[3px] -mt-px ${isOn(n.href) ? 'border-purple-500 text-slate-900 font-bold' : 'border-transparent text-slate-600 font-medium'}`}>
              <n.icon className="w-5 h-5" strokeWidth={1.75} /> {n.short}
            </Link>
          ))}
        </nav>
      </div>
    </MgContext.Provider>
  );
}

export default function ManagementShell({ children }: { children: React.ReactNode }) {
  return (
    <TenantProvider>
      <ExpenseProvider><Frame>{children}</Frame></ExpenseProvider>
    </TenantProvider>
  );
}
