'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ChevronDown, LogOut, Menu } from 'lucide-react';
import { getCurrentUser, logoutSession } from '@/lib/api';
import { useTenant } from '@/context/TenantContext';
import { schoolNav, superAdminNav, teacherNav, isTeacherOnly, TEACHER_HOME, activeHref, type NavGroup, type NavLayout } from '@/lib/navConfig';
import { filterNav } from '@/lib/menuAccess';
import { getStoredSchoolEnabledModules, SCHOOL_MODULES_UPDATED_EVENT } from '@/lib/schoolModules';
import { HeaderActions } from '@/components/Topbar';

type HeaderNavProps = {
  /** Opens the slide-in menu drawer on screens where the header menu does not fit (below xl). */
  onMenuClick?: () => void;
  layout: NavLayout;
  onToggleLayout: () => void;
};

/** Top header menu: one button per menu group, its sub-menus open in a dropdown on click. */
export function HeaderNav({ onMenuClick, layout, onToggleLayout }: HeaderNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { branding } = useTenant();
  // The admin shell only renders this after its client-side auth check, so reading the user here is safe.
  const [user] = React.useState<{ roles?: string[] } | null>(() => getCurrentUser());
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
    <header
      className="no-print relative z-40 h-16 shrink-0 flex items-center gap-2 px-3 xl:px-4"
      style={{ background: '#eaf4ff', borderBottom: '1px solid #cfe3fb' }}
    >
      <button
        type="button"
        onClick={onMenuClick}
        aria-label="Open navigation menu"
        className="xl:hidden p-2 rounded-md text-[#0f1d3a] hover:bg-white transition-colors cursor-pointer"
      >
        <Menu className="w-5 h-5" />
      </button>

      {/* Brand */}
      {/* Logo click opens the dashboard (Dashboard has no separate header menu item) */}
      <Link
        href={isSuperAdmin ? '/super-admin' : teacher ? TEACHER_HOME : '/dashboard'}
        title="Dashboard"
        aria-label="Go to dashboard"
        className="flex items-center gap-2 min-w-0 shrink-0 mr-2 rounded-xl"
      >
        <span className="w-11 h-11 rounded-xl bg-white ring-1 ring-[#cfe3fb] flex items-center justify-center overflow-hidden shrink-0">
          <img
            src={logoSrc}
            alt={branding?.name || 'Samagra'}
            onError={() => {
              if (logoSrc !== '/samagra-mark.png') setLogoFailed(true);
            }}
            className="h-[38px] w-[38px] shrink-0 rounded-lg object-contain"
          />
        </span>
        <span className="min-w-0 hidden sm:block">
          <span className="block text-[#0f1d3a] font-bold text-base leading-tight truncate max-w-[170px]">
            {isSuperAdmin ? 'SAMAGRA HQ' : (branding?.name || 'School Name')}
          </span>
          <span className="block text-[#0060e0] text-[11px] font-medium">{isSuperAdmin ? 'Platform HQ' : 'School ERP'}</span>
        </span>
      </Link>

      {/* Menu groups (only where they fit; smaller screens use the drawer) */}
      <nav ref={navRef} aria-label="Main menu" className="hidden xl:flex items-center justify-center gap-0.5 flex-1 min-w-0 mx-2">
        {/* Dashboard is reached from the logo, so it is not listed in the header menu. */}
        {groups.filter(g => isSuperAdmin || g.title !== 'Dashboard').map(group => {
          const GroupIcon = group.icon;
          const groupActive = group.items.some(i => i.href && i.href === currentHref);
          const baseBtn = `flex items-center gap-1 px-1.5 min-[1440px]:gap-1.5 min-[1440px]:px-2 py-1.5 rounded-md text-[13px] whitespace-nowrap transition-colors cursor-pointer
            ${groupActive ? 'bg-white text-[#0f1d3a] font-semibold shadow-sm ring-1 ring-[#f7920c]/40' : 'text-[#1e293b] font-medium hover:text-[#0f1d3a] hover:bg-white/80'}`;

          // A one-item group (Dashboard) is a plain link, no dropdown.
          if (group.items.length === 1 && group.items[0].href) {
            return (
              <Link key={group.title} href={group.items[0].href} className={baseBtn} aria-current={groupActive ? 'page' : undefined}>
                <GroupIcon className={`w-4 h-4 ${groupActive ? 'text-[#f7920c]' : 'text-[#0060e0]'}`} />
                {group.title}
              </Link>
            );
          }

          const isOpen = openGroup === group.title;
          return (
            <div key={group.title} className="relative">
              <button
                type="button"
                className={baseBtn}
                aria-haspopup="menu"
                aria-expanded={isOpen}
                onClick={() => setOpenGroup(isOpen ? null : group.title)}
              >
                {group.title}
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''} ${groupActive ? 'text-[#f7920c]' : 'text-slate-500'}`} />
              </button>

              {isOpen && (
                <div role="menu" className="absolute left-0 top-full mt-1.5 min-w-[220px] rounded-lg bg-white shadow-lg ring-1 ring-slate-200 py-1.5 z-50">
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
                          ${active ? 'bg-amber-50 text-slate-900 font-semibold' : 'text-slate-700 hover:bg-slate-50'}`}>
                        <Icon className={`w-4 h-4 ${active ? 'text-[#f7920c]' : 'text-slate-400'}`} />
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

      <div className="flex-1 xl:hidden" />

      {!isSuperAdmin && <HeaderActions layout={layout} onToggleLayout={onToggleLayout} tone="light" />}

      {/* Logout: red icon chip that fills the whole pill on hover */}
      <button
        type="button"
        onClick={handleLogout}
        title="Log out"
        aria-label="Log out"
        className="group flex items-center gap-2 h-8 pl-1 pr-1 min-[1440px]:pr-3 rounded-full bg-white ring-1 ring-[#cfe3fb] text-slate-700 text-xs font-semibold
          hover:bg-red-500 hover:ring-red-500 hover:text-white transition-colors cursor-pointer shrink-0"
      >
        <span className="w-6 h-6 rounded-full bg-red-500 group-hover:bg-white/20 flex items-center justify-center transition-colors">
          <LogOut className="w-3.5 h-3.5 text-white" />
        </span>
        <span className="hidden min-[1440px]:inline">Logout</span>
      </button>
    </header>
  );
}
