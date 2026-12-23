'use client';

/**
 * Frame of the Management panel: only a MANAGEMENT login gets in.
 * Desktop: sidebar. Phone: top bar + bottom tab bar. Session switcher in the top bar.
 */
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LayoutDashboard, Wallet, GraduationCap, Users, ShieldCheck, History, LogOut } from 'lucide-react';
import { apiRequest, clearSession, getCurrentUser, logoutSession } from '@/lib/api';
import { TenantProvider, useTenant } from '@/context/TenantContext';
import { MgContext, type MgMe, errText } from './shared';

const NAV = [
  { href: '/management', label: 'Dashboard', short: 'Home', icon: LayoutDashboard },
  { href: '/management/fees', label: 'Fees', short: 'Fees', icon: Wallet, fees: true },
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

  if (!allowed) return <div className="min-h-screen flex items-center justify-center text-sm text-slate-400">Loading...</div>;

  const nav = NAV.filter((n) => !n.fees || me?.feesEnabled !== false);
  const isOn = (href: string) => (href === '/management' ? pathname === href : pathname.startsWith(href));
  const schoolName = me?.school_name || branding.name;

  return (
    <MgContext.Provider value={{ me, sessionId, setSessionId }}>
      <div className="min-h-screen bg-slate-50 md:flex">
        {/* Sidebar (desktop) */}
        <aside className="hidden md:flex md:flex-col w-60 shrink-0 bg-white border-r border-slate-200 h-screen sticky top-0">
          <div className="p-4 border-b border-slate-100 flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={branding.logoUrl} alt="" className="w-9 h-9 rounded-lg object-contain bg-slate-50" />
            <div className="min-w-0">
              <div className="text-sm font-black text-slate-900 truncate">{schoolName}</div>
              <div className="text-[11px] text-indigo-600 font-bold uppercase tracking-wide">Management</div>
            </div>
          </div>
          <nav className="flex-1 p-3 space-y-1">
            {nav.map((n) => (
              <Link key={n.href} href={n.href}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-semibold transition ${isOn(n.href) ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50'}`}>
                <n.icon className="w-4 h-4" /> {n.label}
              </Link>
            ))}
          </nav>
          <div className="p-3 border-t border-slate-100">
            <div className="px-3 pb-2">
              <div className="text-xs font-bold text-slate-800 truncate">{me?.full_name || me?.identifier || ''}</div>
              <div className="text-[11px] text-slate-500 truncate">{me?.designation || 'Management'}</div>
            </div>
            <button onClick={logout} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer">
              <LogOut className="w-4 h-4" /> Logout
            </button>
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col">
          {/* Top bar */}
          <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-3 sm:px-5 py-2.5 flex items-center gap-3">
            <div className="md:hidden flex items-center gap-2 min-w-0 flex-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={branding.logoUrl} alt="" className="w-8 h-8 rounded-lg object-contain bg-slate-50" />
              <div className="text-sm font-black text-slate-900 truncate">{schoolName}</div>
            </div>
            <div className="hidden md:block flex-1" />
            {me && me.sessions.length > 0 && (
              <label className="flex items-center gap-1.5 text-xs text-slate-500">
                <span className="hidden sm:inline">Session</span>
                <select value={sessionId} onChange={(e) => setSessionId(e.target.value)}
                  className="text-xs font-semibold px-2 py-1.5 rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                  {me.sessions.map((s) => <option key={s.id} value={s.id}>{s.label}{s.is_current ? ' (current)' : ''}</option>)}
                </select>
              </label>
            )}
            <button onClick={logout} className="md:hidden p-2 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer" aria-label="Logout">
              <LogOut className="w-4 h-4" />
            </button>
          </header>

          <main className="flex-1 p-3 sm:p-5 pb-24 md:pb-6 max-w-7xl w-full mx-auto">
            {error ? <div className="p-3 rounded-lg border bg-rose-50 border-rose-200 text-xs text-rose-700">{error}</div> : (me && sessionId ? children : (
              <div className="py-16 text-center text-sm text-slate-400">{me ? 'Is school mein abhi koi session nahi hai' : 'Loading...'}</div>
            ))}
          </main>
        </div>

        {/* Bottom tabs (phone) */}
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid" style={{ gridTemplateColumns: `repeat(${nav.length}, minmax(0, 1fr))` }}>
          {nav.map((n) => (
            <Link key={n.href} href={n.href}
              className={`flex flex-col items-center gap-0.5 py-2 text-[10px] font-semibold ${isOn(n.href) ? 'text-indigo-700' : 'text-slate-500'}`}>
              <n.icon className="w-5 h-5" /> {n.short}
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
      <Frame>{children}</Frame>
    </TenantProvider>
  );
}
