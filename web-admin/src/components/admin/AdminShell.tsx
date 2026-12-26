'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { Sidebar } from '@/components/Sidebar';
import { Topbar } from '@/components/Topbar';
import { HeaderNav } from '@/components/HeaderNav';
import { readNavLayout, saveNavLayout, schoolNav, isTeacherOnly, normalizePathname, TEACHER_ACTIVITY, TEACHER_HOME, type NavLayout } from '@/lib/navConfig';
import { canOpenPath, loadMenuAccess } from '@/lib/menuAccess';
import {
  getStoredSchoolEnabledModules,
  isSchoolModuleEnabledForPath,
  SCHOOL_MODULES_UPDATED_EVENT,
  syncSchoolEnabledModules,
} from '@/lib/schoolModules';
import { api, clearSession, getCurrentUser } from '@/lib/api';
import { TenantProvider } from '@/context/TenantContext';

/** Pages a teacher can open on the web panel. */
const TEACHER_PAGES = [TEACHER_HOME, TEACHER_ACTIVITY, '/profile'];

/**
 * Client-side admin shell. The auth check and the layout are unchanged; this lives in a
 * client component so the route layout can be a server component that sets `instant`.
 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = normalizePathname(usePathname() ?? '/');
  const [authorized, setAuthorized] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [, setModuleSyncTick] = useState(0);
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
    const user = getCurrentUser();

    if (!user) {
      if (pathname.startsWith('/super-admin')) {
        router.replace('/super-admin/login');
      } else {
        router.replace('/login');
      }
      return;
    }

    const permittedRoles = ['SUPER_ADMIN', 'ADMIN', 'TEACHER'];
    const hasRole = user.roles?.some((r: string) => permittedRoles.includes(r));

    if (!hasRole) {
      if (user.roles?.includes('MANAGEMENT')) { router.replace('/management'); return; }
      if (pathname.startsWith('/super-admin')) {
        router.replace('/super-admin/login');
      } else {
        router.replace('/login');
      }
      return;
    }

    const isSuperAdmin = user.roles?.includes('SUPER_ADMIN');

    // Super-Admin may access Platform HQ routes and their own profile.
    if (isSuperAdmin && pathname !== '/profile' && pathname !== '/super-admin' && !pathname.startsWith('/super-admin/')) {
      router.replace('/super-admin');
      return;
    }

    // School Admin route lock: School Admin cannot access /super-admin
    if (!isSuperAdmin && (pathname === '/super-admin' || pathname.startsWith('/super-admin/'))) {
      router.replace('/dashboard');
      return;
    }

    // Teachers on the web panel use Marks Entry, Activity and their own profile.
    if (isTeacherOnly(user.roles)) {
      let live = true;
      syncSchoolEnabledModules().then((mods) => {
        if (!live) return;
        if (!TEACHER_PAGES.includes(pathname) && isSchoolModuleEnabledForPath(TEACHER_HOME, mods)) {
          router.replace(TEACHER_HOME);
        }
        setAuthorized(true);
      });
      return () => { live = false; };
    }

    // Sync school-level enabledModules + admin user menuAccess (and verify cookie session live via /auth/me)
    let live = true;
    (isSuperAdmin
      ? api.auth.me().catch(() => {
          clearSession();
          router.replace('/super-admin/login');
        })
      : Promise.all([syncSchoolEnabledModules(), loadMenuAccess()])
    ).finally(() => { if (live) setAuthorized(true); });
    return () => { live = false; };
  }, [pathname, router]);

  useEffect(() => {
    const onModulesUpdated = () => setModuleSyncTick((v) => v + 1);
    window.addEventListener(SCHOOL_MODULES_UPDATED_EVENT, onModulesUpdated);
    return () => window.removeEventListener(SCHOOL_MODULES_UPDATED_EVENT, onModulesUpdated);
  }, []);

  // A page outside the user's menus or disabled at the school level shows NoAccess (the server refuses its data too)
  const teacher = isTeacherOnly(getCurrentUser()?.roles);
  const schoolModules = getStoredSchoolEnabledModules();
  const teacherModuleAllowed = isSchoolModuleEnabledForPath(pathname, schoolModules);
  const blocked = authorized && (teacher
    ? (!teacherModuleAllowed || !TEACHER_PAGES.includes(pathname))
    : !canOpenPath(pathname, schoolNav, undefined, schoolModules) && !pathname.startsWith('/super-admin'));
  // A teacher on another page (while exams is enabled) is being sent to Marks Entry: show nothing meanwhile;
  // if the module itself is disabled for the school, show NoAccess cleanly.
  const page = blocked
    ? (teacher && teacherModuleAllowed ? null : <NoAccess />)
    : children;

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
            <div className="max-w-7xl mx-auto">{page}</div>
          </main>
        </div>
      ) : (
        <div className="flex h-screen overflow-hidden bg-slate-50 font-sans antialiased text-slate-900">
          <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
          <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
            <Topbar onMenuClick={() => setNavOpen(true)} layout={layout} onToggleLayout={toggleLayout} />
            <main className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8">
              <div className="max-w-7xl mx-auto">{page}</div>
            </main>
          </div>
        </div>
      )}
    </TenantProvider>
  );
}

function NoAccess() {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-lg border border-slate-200 bg-white p-8 text-center">
      <ShieldAlert className="mx-auto mb-3 text-amber-500" size={32} />
      <h1 className="text-base font-semibold text-slate-900">You do not have access to this page</h1>
      <p className="mt-1 text-sm text-slate-500">This menu is not given to your user. Ask the school admin to give access in Settings → Users &amp; Roles.</p>
      <Link href="/dashboard" className="mt-4 inline-block rounded-lg bg-[#4B49AC] px-4 py-2 text-sm font-medium text-white hover:bg-[#3f3d99]">Go to dashboard</Link>
    </div>
  );
}
