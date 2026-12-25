'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { getCurrentUser, logoutSession } from '@/lib/api';
import { useTenant } from '@/context/TenantContext';
import { schoolNav, superAdminNav, teacherNav, isTeacherOnly, activeHref } from '@/lib/navConfig';
import { filterNav } from '@/lib/menuAccess';
import { getStoredSchoolEnabledModules, SCHOOL_MODULES_UPDATED_EVENT } from '@/lib/schoolModules';
import { UserAvatar } from '@/components/UserAvatar';

type SidebarProps = {
  open?: boolean;
  onClose?: () => void;
  /** Header layout: the sidebar is only the slide-in drawer on screens where the header menu is hidden (below xl). */
  drawerOnly?: boolean;
};

export function Sidebar({ open = false, onClose, drawerOnly = false }: SidebarProps) {
  const pathname = usePathname();
  const router   = useRouter();
  const [user, setUser] = React.useState<any>(null);
  const [schoolModules, setSchoolModules] = React.useState<Record<string, boolean> | null>(null);
  const { branding } = useTenant();

  React.useEffect(() => {
    setUser(getCurrentUser());
    setSchoolModules(getStoredSchoolEnabledModules());
    const onModulesUpdated = () => setSchoolModules(getStoredSchoolEnabledModules());
    const onUserUpdated = () => setUser(getCurrentUser());
    window.addEventListener(SCHOOL_MODULES_UPDATED_EVENT, onModulesUpdated);
    window.addEventListener('samagra-user-updated', onUserUpdated);
    window.addEventListener('storage', onUserUpdated);
    return () => {
      window.removeEventListener(SCHOOL_MODULES_UPDATED_EVENT, onModulesUpdated);
      window.removeEventListener('samagra-user-updated', onUserUpdated);
      window.removeEventListener('storage', onUserUpdated);
    };
  }, []);

  const isSuperAdmin = user?.roles?.includes('SUPER_ADMIN');
  const rawLogoUrl = branding?.logoUrl?.trim() || '';
  const customLogoUrl = rawLogoUrl && rawLogoUrl !== '/logo-icon.png' ? rawLogoUrl : '';
  const [logoFailed, setLogoFailed] = React.useState(false);
  React.useEffect(() => {
    setLogoFailed(false);
  }, [customLogoUrl]);
  const logoSrc = !isSuperAdmin && !logoFailed && customLogoUrl ? customLogoUrl : '/samagra-mark.png';

  const handleLogout = async () => {
    const wasSuper = isSuperAdmin;
    await logoutSession();
    router.push(wasSuper ? '/super-admin/login' : '/login');
  };

  const sectionsToRender = React.useMemo(() => {
    if (isSuperAdmin) return superAdminNav;
    if (isTeacherOnly(user?.roles)) return teacherNav;
    return filterNav(schoolNav, undefined, schoolModules);
  }, [isSuperAdmin, user, schoolModules]);
  const currentHref = activeHref(pathname, sectionsToRender);

  return (
    <>
      {/* Mobile backdrop */}
      {open && (
        <div
          className={`no-print fixed inset-0 z-30 bg-slate-900/40 ${drawerOnly ? 'xl:hidden' : 'md:hidden'}`}
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 flex flex-col h-screen select-none shrink-0
          transition-transform duration-200
          ${drawerOnly ? 'xl:hidden' : 'md:static md:translate-x-0'}
          ${open ? 'translate-x-0' : '-translate-x-full'}`}
        style={{ width: 220, background: '#0f1d3a', borderRight: '1px solid rgba(255,255,255,0.07)' }}
      >
        {/* ── Brand header ──────────────────────────────────────────── */}
        <div style={{
          height: 64,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '0 18px',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
          flexShrink: 0,
        }}>
          {/* School / Samagra logo badge */}
          <div style={{
            width: 36, height: 36, borderRadius: 10,
            background: '#fff',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            flexShrink: 0, overflow: 'hidden',
            boxShadow: '0 0 0 1px rgba(255,255,255,0.12)',
          }}>
            <img
              src={logoSrc}
              alt={branding?.name || 'Samagra'}
              onError={() => {
                if (logoSrc !== '/samagra-mark.png') setLogoFailed(true);
              }}
              className="h-8 w-8 shrink-0 rounded-lg object-contain"
            />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ color: '#fff', fontWeight: 700, fontSize: 14, letterSpacing: '-0.01em', lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {isSuperAdmin ? 'SAMAGRA HQ' : (branding?.name || 'School Name')}
            </div>
            <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 10.5, marginTop: 2, letterSpacing: 0 }}>
              {isSuperAdmin ? 'Platform HQ' : 'School ERP'}
            </div>
          </div>
        </div>

        {/* ── Nav ───────────────────────────────────────────────────── */}
        <nav style={{ flex: 1, overflowY: 'auto', padding: '12px 10px' }}>
          {sectionsToRender.map(section => (
            <div key={section.title} style={{ marginBottom: 16 }}>
              {/* Section label (skipped for a one-item group such as Dashboard) */}
              {!(section.items.length === 1 && section.items[0].name === section.title) && <div style={{
                fontSize: 10,
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: 'rgba(255,255,255,0.28)',
                padding: '0 10px',
                marginBottom: 4,
              }}>
                {section.title}
              </div>}

              {section.items.map(item => {
                const isActive = !!item.href && item.href === currentHref;
                const Icon = item.icon;

                if (!item.href) {
                  return (
                    <div
                      key={item.name}
                      aria-disabled="true"
                      title="Coming soon"
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
                        padding: '8px 10px', borderRadius: 8, marginBottom: 2, fontSize: 13,
                        color: 'rgba(255,255,255,0.3)', cursor: 'default',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                        <Icon size={15} style={{ flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</span>
                      </div>
                      <span style={{
                        fontSize: 9.5, fontWeight: 700, padding: '1px 6px', borderRadius: 4, flexShrink: 0,
                        background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.35)', letterSpacing: '0.04em',
                      }}>SOON</span>
                    </div>
                  );
                }

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onClose}
                    aria-current={isActive ? 'page' : undefined}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 8,
                      marginBottom: 2,
                      fontSize: 13,
                      fontWeight: isActive ? 600 : 400,
                      textDecoration: 'none',
                      transition: 'background 0.15s, color 0.15s',
                      background: isActive ? 'rgba(247,146,12,0.12)' : 'transparent',
                      color: isActive ? '#ffffff' : 'rgba(255,255,255,0.58)',
                      position: 'relative',
                    }}
                    onMouseEnter={e => {
                      if (!isActive) (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.06)';
                      if (!isActive) (e.currentTarget as HTMLElement).style.color = 'rgba(255,255,255,0.85)';
                    }}
                    onMouseLeave={e => {
                      if (!isActive) (e.currentTarget as HTMLElement).style.background = 'transparent';
                      if (!isActive) (e.currentTarget as HTMLElement).style.color = 'rgba(255,255,255,0.58)';
                    }}
                  >
                    {/* Active left bar */}
                    {isActive && (
                      <span style={{
                        position: 'absolute', left: 0, top: 6, bottom: 6,
                        width: 3, borderRadius: '0 3px 3px 0',
                        background: '#f7920c',
                      }} />
                    )}

                    <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                      <Icon size={15} style={{ flexShrink: 0, color: isActive ? '#fdaa24' : 'rgba(255,255,255,0.35)' }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.name}
                      </span>
                    </div>

                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* ── User footer ───────────────────────────────────────────── */}
        <div style={{
          padding: '10px 12px',
          borderTop: '1px solid rgba(255,255,255,0.08)',
          flexShrink: 0,
        }}>
          {isSuperAdmin ? <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 10px',
            borderRadius: 10,
            background: 'rgba(255,255,255,0.06)',
            border: '1px solid rgba(255,255,255,0.08)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
              {/* Avatar */}
              <UserAvatar
                src={user?.photoUrl || user?.photo_url || user?.avatar_url}
                name={
                  user?.name?.trim() ||
                  user?.displayName?.trim() ||
                  [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() ||
                  (isSuperAdmin ? 'Head Quarters' : 'School Admin')
                }
                sizeClass="w-8 h-8"
                textClass="text-[11px] font-bold text-white tracking-[0.03em]"
                bgClass={isSuperAdmin ? 'bg-[#f7920c]' : 'bg-[#023e8a]'}
              />
              <div style={{ minWidth: 0 }}>
                <div style={{ color: '#fff', fontSize: 12, fontWeight: 600, lineHeight: 1.3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {isSuperAdmin ? 'Platform Owner' : 'School Administrator'}
                </div>
                <div style={{ color: 'rgba(255,255,255,0.4)', fontSize: 10.5, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {isSuperAdmin ? 'Platform Super Admin' : (branding?.name || 'School Name')}
                </div>
              </div>
            </div>

            <button
              onClick={handleLogout}
              title="Log out"
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                padding: 6, borderRadius: 6,
                color: 'rgba(255,255,255,0.35)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'color 0.15s, background 0.15s',
                flexShrink: 0,
              }}
              onMouseEnter={e => {
                (e.currentTarget as HTMLElement).style.color = '#f87171';
                (e.currentTarget as HTMLElement).style.background = 'rgba(248,113,113,0.12)';
              }}
              onMouseLeave={e => {
                (e.currentTarget as HTMLElement).style.color = 'rgba(255,255,255,0.35)';
                (e.currentTarget as HTMLElement).style.background = 'none';
              }}
            >
              <LogOut size={15} />
            </button>
          </div> : (
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 h-9 rounded-[10px] border border-red-400/30 bg-red-400/10 hover:bg-red-400/20 text-red-300 text-[13px] font-semibold transition-colors cursor-pointer"
            >
              <LogOut size={15} /> Logout
            </button>
          )}
          <div
            style={{
              marginTop: 8,
              textAlign: 'center',
              fontSize: 10,
              fontWeight: 600,
              letterSpacing: '0.06em',
              color: 'rgba(255,255,255,0.35)',
              textTransform: 'uppercase',
            }}
          >
            Powered by Samagra
          </div>
        </div>
      </aside>
    </>
  );
}
