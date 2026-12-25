'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ChevronDown, LogOut, Menu } from 'lucide-react';
import { getCurrentUser, logoutSession } from '@/lib/api';
import { useTenant } from '@/context/TenantContext';
import { schoolNav, superAdminNav, teacherNav, isTeacherOnly, TEACHER_HOME, activeHref, type NavGroup, type NavLayout } from '@/lib/navConfig';
import { canOpenHref, filterNav } from '@/lib/menuAccess';
import { getStoredSchoolEnabledModules, SCHOOL_MODULES_UPDATED_EVENT } from '@/lib/schoolModules';
import { HeaderActions } from '@/components/Topbar';
import { HeaderSearch } from '@/components/header/HeaderSearch';
import { UserMenu } from '@/components/header/UserMenu';

type HeaderNavProps = {
  /** Opens the slide-in menu drawer on screens where the header menu does not fit (below xl). */
  onMenuClick?: () => void;
  layout: NavLayout;
  onToggleLayout: () => void;
};

/**
 * Two-row header. Top: school, search, session and user menu.
 * Bottom: one button per menu group, its sub-menus open in a dropdown on click.
 */
export function HeaderNav({ onMenuClick, layout, onToggleLayout }: HeaderNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { branding } = useTenant();
  // The admin shell only renders this after its client-side auth check, so reading the user here is safe.
  const [user] = React.useState<{ roles?: string[]; displayName?: string | null; identifier?: string } | null>(() => getCurrentUser());
  const [schoolModules, setSchoolModules] = React.useState<Record<string, boolean> | null>(() =>
    getStoredSchoolEnabledModules()
  );
  // The open dropdown remembers the page it was opened on, so it closes by itself after navigation.
  const [open, setOpen] = React.useState<{ title: string; path: string } | null>(null);
  const openGroup = open && open.path === pathname ? open.title : null;
  const setOpenGroup = React.useCallback(
    (title: string | null) => setOpen(title ? { title, path: pathname } : null),
    [pathname],
  );
  const navRef = React.useRef<HTMLElement>(null);

  const isSuperAdmin = !!user?.roles?.includes('SUPER_ADMIN');
  const teacher = isTeacherOnly(user?.roles);
  const rawLogoUrl = branding?.logoUrl?.trim() || '';
  const customLogoUrl = rawLogoUrl && rawLogoUrl !== '/logo-icon.png' ? rawLogoUrl : '';
  const [logoFailed, setLogoFailed] = React.useState(false);
  React.useEffect(() => {
    setLogoFailed(false);
  }, [customLogoUrl]);
  const logoSrc = !isSuperAdmin && !logoFailed && customLogoUrl ? customLogoUrl : '/samagra-mark.png';
  React.useEffect(() => {
    const onModulesUpdated = () => setSchoolModules(getStoredSchoolEnabledModules());
    window.addEventListener(SCHOOL_MODULES_UPDATED_EVENT, onModulesUpdated);
    return () => window.removeEventListener(SCHOOL_MODULES_UPDATED_EVENT, onModulesUpdated);
  }, []);
  const groups: NavGroup[] = React.useMemo(() => {
    return isSuperAdmin ? superAdminNav : teacher ? teacherNav : filterNav(schoolNav, undefined, schoolModules);
  }, [isSuperAdmin, teacher, schoolModules]);
  const currentHref = activeHref(pathname, groups);
  // Students appear in the search only for users who can open Student List
  const searchStudents = !isSuperAdmin && !teacher && canOpenHref('/students', undefined, schoolModules);

  // Close the open dropdown on outside click and Escape.
  React.useEffect(() => {
    if (!openGroup) return;
    const onDown = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) setOpenGroup(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenGroup(null); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [openGroup, setOpenGroup]);

  const handleLogout = async () => {
    await logoutSession();
    router.push(isSuperAdmin ? '/super-admin/login' : '/login');
  };

  return (
    <header className="no-print relative z-40 shrink-0">
      {/* Row 1: school, search, session, actions, user */}
      <div
        className="h-14 flex items-center gap-2 sm:gap-3 px-3 xl:px-5 bg-white text-slate-900 border-b border-slate-200"
      >
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Open navigation menu"
          className="xl:hidden p-2 -ml-1 rounded-md text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Logo click opens the dashboard */}
        <Link
          href={isSuperAdmin ? '/super-admin' : teacher ? TEACHER_HOME : '/dashboard'}
          title="Dashboard"
          aria-label="Go to dashboard"
          className="flex items-center gap-2.5 min-w-0 shrink rounded-xl"
        >
          <span className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
            <img
              src={logoSrc}
              alt={branding?.name || 'Samagra'}
              onError={() => {
                if (logoSrc !== '/samagra-mark.png') setLogoFailed(true);
              }}
              className="h-[34px] w-[34px] shrink-0 rounded-lg object-contain"
            />
          </span>
          <span className="min-w-0 hidden sm:block">
            <span className="block font-bold text-[15px] leading-tight line-clamp-2 max-w-[280px]">
              {isSuperAdmin ? 'SAMAGRA HQ' : (branding?.name || 'School Name')}
            </span>
            <span className="block text-slate-500 text-[11px]">{isSuperAdmin ? 'Platform HQ' : 'School ERP'}</span>
          </span>
        </Link>

        <div className="flex-1 min-w-0 flex justify-end lg:justify-center px-1">
          <div className="hidden md:block w-full max-w-[340px]">
            <HeaderSearch groups={groups} students={searchStudents} />
          </div>
        </div>

        {!isSuperAdmin && <HeaderActions layout={layout} onToggleLayout={onToggleLayout} tone="light" />}

        {isSuperAdmin ? (
          <UserMenu user={user} showProfile={false} onLogout={handleLogout} />
        ) : (
          <button
            type="button"
            onClick={handleLogout}
            title="Logout"
            aria-label="Logout"
            className="flex items-center gap-1.5 h-8 px-2.5 rounded-full border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 text-xs font-semibold transition cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        )}
      </div>

      {/* Row 2: menu groups (only where they fit; smaller screens use the drawer) */}
      <nav
        ref={navRef}
        aria-label="Main menu"
        className="hidden xl:flex items-stretch gap-1 h-11 px-5 bg-slate-50 border-b border-slate-200"
      >
        {groups.map(group => {
          const GroupIcon = group.icon;
          const groupActive = group.items.some(i => i.href && i.href === currentHref);
          const baseBtn = `relative flex items-center gap-1.5 px-3 text-[13px] whitespace-nowrap transition-colors cursor-pointer
            after:absolute after:left-2 after:right-2 after:bottom-0 after:h-[2.5px] after:rounded-full
            ${groupActive
              ? 'text-[#0284c7] font-semibold after:bg-[#0284c7]'
              : 'text-slate-700 font-medium hover:text-slate-900 hover:bg-white after:bg-transparent'}`;

          // A one-item group (Dashboard) is a plain link, no dropdown. Expenses keeps its dropdown like the other menus.
          if (group.items.length === 1 && group.items[0].href && group.title !== 'Expenses') {
            return (
              <Link key={group.title} href={group.items[0].href} className={baseBtn} aria-current={groupActive ? 'page' : undefined}>
                <GroupIcon className={`w-4 h-4 ${groupActive ? 'text-[#0284c7]' : 'text-slate-400'}`} />
                {group.title}
              </Link>
            );
          }

          const isOpen = openGroup === group.title;
          return (
            <div key={group.title} className="relative flex">
              <button
                type="button"
                className={`${baseBtn} ${isOpen ? 'bg-white' : ''}`}
                aria-haspopup="menu"
                aria-expanded={isOpen}
                onClick={() => setOpenGroup(isOpen ? null : group.title)}
              >
                {group.title}
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''} ${groupActive ? 'text-[#0284c7]' : 'text-slate-400'}`} />
              </button>

              {isOpen && (
                <div role="menu" className="absolute left-0 top-full mt-1 min-w-[220px] rounded-lg bg-white shadow-lg ring-1 ring-slate-200 py-1.5 z-50">
                  {group.items.map((item, idx) => {
                    const Icon = item.icon;
                    const heading = item.section && item.section !== group.items[idx - 1]?.section ? (
                      <div key={`h-${item.section}`} className="mt-1.5 pt-2 border-t border-slate-100 px-3 pb-1 text-[10.5px] font-bold uppercase tracking-wider text-[#0060e0]">
                        {item.section}
                      </div>
                    ) : null;
                    if (!item.href) {
                      return (
                        <React.Fragment key={item.name}>{heading}<div role="menuitem" aria-disabled="true" title="Coming soon"
                          className="flex items-center justify-between gap-3 px-3 py-2 text-[13px] text-slate-400 cursor-default">
                          <span className="flex items-center gap-2.5"><Icon className="w-4 h-4" />{item.name}</span>
                          <span className="text-[9.5px] font-bold tracking-wide px-1.5 py-px rounded bg-slate-100 text-slate-400">SOON</span>
                        </div></React.Fragment>
                      );
                    }
                    const active = item.href === currentHref;
                    return (
                      <React.Fragment key={item.href}>{heading}<Link href={item.href} role="menuitem" onClick={() => setOpenGroup(null)} aria-current={active ? 'page' : undefined}
                        className={`flex items-center gap-2.5 px-3 py-2 text-[13px] transition-colors
                          ${active ? 'bg-sky-50 text-slate-900 font-semibold' : 'text-slate-700 hover:bg-slate-50'}`}>
                        <Icon className={`w-4 h-4 ${active ? 'text-[#0284c7]' : 'text-slate-400'}`} />
                        {item.name}
                      </Link></React.Fragment>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    </header>
  );
}
