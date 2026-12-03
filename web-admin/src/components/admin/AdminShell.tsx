'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Sidebar } from '@/components/Sidebar';
import { Topbar } from '@/components/Topbar';
import { HeaderNav } from '@/components/HeaderNav';
import { readNavLayout, saveNavLayout, type NavLayout } from '@/lib/navConfig';
import { getCurrentUser } from '@/lib/api';
import { TenantProvider } from '@/context/TenantContext';

/**
 * Client-side admin shell. The auth check and the layout are unchanged; this lives in a
 * client component so the route layout can be a server component that sets `instant`.
 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  // Menu position can be switched at run time (header <-> sidebar) without a reload; the choice is remembered.
  // Safe on the server too (falls back to 'header'); the first render is the auth screen either way.
  const [layout, setLayout] = useState<NavLayout>(readNavLayout);
  const toggleLayout = () => {
    const next: NavLayout = layout === 'header' ? 'sidebar' : 'header';
    setLayout(next);
    saveNavLayout(next);
    setNavOpen(false);
  };

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('school_erp_token') : null;
    const user = getCurrentUser();

    const pathname = typeof window !== 'undefined' ? window.location.pathname : '';

    if (!token || !user) {
      if (pathname.startsWith('/super-admin')) {
        router.replace('/super-admin/login');
      } else {
        router.replace('/login');
      }
      return;
    }

    const permittedRoles = ['SUPER_ADMIN', 'ADMIN'];
    const hasRole = user.roles?.some((r: string) => permittedRoles.includes(r));

    if (!hasRole) {
      if (pathname.startsWith('/super-admin')) {
        router.replace('/super-admin/login');
      } else {
        router.replace('/login');
      }
      return;
    }

    const isSuperAdmin = user.roles?.includes('SUPER_ADMIN');

    // Super-Admin route lock: Super-Admin must stay within Platform HQ (/super-admin)
    if (isSuperAdmin && pathname !== '/super-admin' && !pathname.startsWith('/super-admin/')) {
      router.replace('/super-admin');
      return;
    }

    // School Admin route lock: School Admin cannot access /super-admin
    if (!isSuperAdmin && (pathname === '/super-admin' || pathname.startsWith('/super-admin/'))) {
      router.replace('/dashboard');
      return;
    }

    setAuthorized(true);
  }, [router]);

  if (!authorized) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-xs">
        Verifying administrative authorization...
      </div>
    );
  }

  return (
    <TenantProvider>
      {layout === 'header' ? (
        <div className="flex flex-col h-screen overflow-hidden bg-slate-50 font-sans antialiased text-slate-900">
          <HeaderNav onMenuClick={() => setNavOpen(true)} layout={layout} onToggleLayout={toggleLayout} />
          <Sidebar open={navOpen} onClose={() => setNavOpen(false)} drawerOnly />
          <main className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8">
            <div className="max-w-7xl mx-auto">{children}</div>
          </main>
        </div>
      ) : (
        <div className="flex h-screen overflow-hidden bg-slate-50 font-sans antialiased text-slate-900">
          <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
          <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
            <Topbar onMenuClick={() => setNavOpen(true)} layout={layout} onToggleLayout={toggleLayout} />
            <main className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8">
              <div className="max-w-7xl mx-auto">{children}</div>
            </main>
          </div>
        </div>
      )}
    </TenantProvider>
  );
}
