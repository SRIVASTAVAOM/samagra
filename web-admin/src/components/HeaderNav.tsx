'use client';

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { ChevronDown, LogOut, Menu } from 'lucide-react';
import { clearSession, getCurrentUser } from '@/lib/api';
import { useTenant } from '@/context/TenantContext';
import { schoolNav, superAdminNav, activeHref, type NavGroup, type NavLayout } from '@/lib/navConfig';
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
  // The open dropdown remembers the page it was opened on, so it closes by itself after navigation.
  const [open, setOpen] = React.useState<{ title: string; path: string } | null>(null);
  const openGroup = open && open.path === pathname ? open.title : null;
  const setOpenGroup = React.useCallback(
    (title: string | null) => setOpen(title ? { title, path: pathname } : null),
    [pathname],
  );
  const navRef = React.useRef<HTMLElement>(null);

  const isSuperAdmin = !!user?.roles?.includes('SUPER_ADMIN');
  const groups: NavGroup[] = isSuperAdmin ? superAdminNav : schoolNav;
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

  const handleLogout = () => {
    clearSession();
    router.push(isSuperAdmin ? '/super-admin/login' : '/login');
  };

  return (
    <header
      className="no-print relative z-40 h-14 shrink-0 flex items-center gap-2 px-3 xl:px-4"
      style={{ background: '#0f1d3a', borderBottom: '1px solid rgba(255,255,255,0.08)' }}
    >
      <button
        type="button"
        onClick={onMenuClick}
        aria-label="Open navigation menu"
        className="xl:hidden p-2 rounded-md text-white/70 hover:bg-white/10 transition-colors cursor-pointer"
      >
        <Menu className="w-5 h-5" />
      </button>

      {/* Brand */}
      <Link href={isSuperAdmin ? '/super-admin' : '/dashboard'} className="flex items-center gap-2 min-w-0 shrink-0 mr-2">
        <span className="w-8 h-8 rounded-lg bg-white flex items-center justify-center overflow-hidden shrink-0">
          <Image src="/samagra-mark.png" alt="Samagra" width={28} height={28} priority />
        </span>
        <span className="min-w-0 hidden sm:block">
          <span className="block text-white font-bold text-[13px] leading-tight truncate max-w-[130px]">
            {isSuperAdmin ? 'SAMAGRA HQ' : (branding?.name || 'School Name')}
          </span>
          <span className="block text-white/45 text-[10px]">{isSuperAdmin ? 'Platform HQ' : 'School ERP'}</span>
        </span>
      </Link>

      {/* Menu groups (only where they fit; smaller screens use the drawer) */}
      <nav ref={navRef} aria-label="Main menu" className="hidden xl:flex items-center gap-0.5 flex-1 min-w-0">
        {groups.map(group => {
          const GroupIcon = group.icon;
          const groupActive = group.items.some(i => i.href && i.href === currentHref);
          const baseBtn = `flex items-center gap-1.5 px-2 py-1.5 rounded-md text-[13px] whitespace-nowrap transition-colors cursor-pointer
            ${groupActive ? 'bg-[#f7920c]/15 text-white font-semibold' : 'text-white/65 hover:text-white hover:bg-white/10'}`;

          // A one-item group (Dashboard) is a plain link, no dropdown.
          if (group.items.length === 1 && group.items[0].href) {
            return (
              <Link key={group.title} href={group.items[0].href} className={baseBtn} aria-current={groupActive ? 'page' : undefined}>
                <GroupIcon className={`w-4 h-4 ${groupActive ? 'text-[#fdaa24]' : 'text-white/40'}`} />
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
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''} ${groupActive ? 'text-[#fdaa24]' : 'text-white/40'}`} />
              </button>

              {isOpen && (
                <div role="menu" className="absolute left-0 top-full mt-1.5 min-w-[220px] rounded-lg bg-white shadow-lg ring-1 ring-slate-200 py-1.5 z-50">
                  {group.items.map(item => {
                    const Icon = item.icon;
                    if (!item.href) {
                      return (
                        <div key={item.name} role="menuitem" aria-disabled="true" title="Jaldi aa raha hai"
                          className="flex items-center justify-between gap-3 px-3 py-2 text-[13px] text-slate-400 cursor-default">
                          <span className="flex items-center gap-2.5"><Icon className="w-4 h-4" />{item.name}</span>
                          <span className="text-[9.5px] font-bold tracking-wide px-1.5 py-px rounded bg-slate-100 text-slate-400">SOON</span>
                        </div>
                      );
                    }
                    const active = item.href === currentHref;
                    return (
                      <Link key={item.href} href={item.href} role="menuitem" aria-current={active ? 'page' : undefined}
                        className={`flex items-center gap-2.5 px-3 py-2 text-[13px] transition-colors
                          ${active ? 'bg-amber-50 text-slate-900 font-semibold' : 'text-slate-700 hover:bg-slate-50'}`}>
                        <Icon className={`w-4 h-4 ${active ? 'text-[#f7920c]' : 'text-slate-400'}`} />
                        {item.name}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="flex-1 xl:hidden" />

      {!isSuperAdmin && <HeaderActions layout={layout} onToggleLayout={onToggleLayout} tone="dark" />}

      {/* Logout: red icon chip that fills the whole pill on hover */}
      <button
        type="button"
        onClick={handleLogout}
        title="Log out"
        aria-label="Log out"
        className="group flex items-center gap-2 h-8 pl-1 pr-1 min-[1440px]:pr-3 rounded-full bg-white/5 ring-1 ring-white/15 text-white/80 text-xs font-semibold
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
