'use client';

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  CalendarDays,
  FileSpreadsheet,
  LogOut,
  Users,
  UserCheck,
  BookOpen,
  Library,
  UserCog,
  ClipboardCheck,
  CalendarCheck2,
  Receipt,
  Megaphone,
  Bell,
  MessageSquare,
  FolderOpen,
  Building2,
  SlidersHorizontal,
  Wallet,
  BarChart3,
} from 'lucide-react';
import { clearSession, getCurrentUser } from '@/lib/api';
import { useTenant } from '@/context/TenantContext';

type NavItem    = { name: string; href: string; icon: any; badge?: string; };
type NavSection = { title: string; items: NavItem[]; };

const superAdminSections: NavSection[] = [
  {
    title: 'Platform',
    items: [
      { name: 'Schools', href: '/super-admin', icon: Building2 },
    ],
  },
];

const navSections: NavSection[] = [
  {
    title: 'Overview',
    items: [
      { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    ],
  },
  {
    title: 'Students & Academics',
    items: [
      { name: 'Student Directory',       href: '/students',                  icon: Users         },
      { name: 'Subject Master',          href: '/subjects',                  icon: Library       },
      { name: 'Teacher Allocations',     href: '/academics/allocations',     icon: UserCog       },
      { name: 'Class Timetable',         href: '/timetable',                 icon: CalendarDays  },
      { name: 'Report Cards',            href: '/reports/greensheet',        icon: FileSpreadsheet },
      { name: 'Student Attendance',      href: '/attendance/students',       icon: UserCheck     },
      { name: 'Homework & Assignments',  href: '/homework',                  icon: BookOpen      },
      { name: 'Study Material',          href: '/academics/study-material',  icon: FolderOpen    },
    ],
  },
  {
    title: 'Staff Management',
    items: [
      { name: 'Staff Directory',   href: '/staff',            icon: UserCog        },
      { name: 'Staff Attendance',  href: '/attendance/staff', icon: ClipboardCheck },
      { name: 'Teacher Leaves',    href: '/leaves/staff',     icon: CalendarCheck2 },
    ],
  },
  {
    title: 'Fees',
    items: [
      { name: 'Fee Collection',      href: '/fees',          icon: Receipt       },
      { name: 'Receipts & Cheques',  href: '/fees/receipts', icon: Wallet        },
      { name: 'Fee Reports',         href: '/fees/reports',  icon: BarChart3     },
      { name: 'Fee Setup',           href: '/fees/setup',    icon: SlidersHorizontal },
    ],
  },
  {
    title: 'Communication',
    items: [
      { name: 'Notices & Circulars', href: '/notices',       icon: Megaphone    },
      { name: 'Push Notifications',  href: '/notifications', icon: Bell         },
      { name: 'Feedback & Grievances', href: '/feedback',    icon: MessageSquare },
      { name: 'School Contact & Settings', href: '/settings', icon: Building2   },
    ],
  },
];

/** The menu item for a path is the one with the longest matching href, so /fees/setup does not also light up /fees. */
function activeHref(pathname: string, sections: NavSection[]): string | null {
  let best: string | null = null;
  for (const s of sections) for (const i of s.items) {
    if (pathname === i.href || pathname.startsWith(i.href + '/')) {
      if (!best || i.href.length > best.length) best = i.href;
    }
  }
  return best;
}

type SidebarProps = { open?: boolean; onClose?: () => void; };

export function Sidebar({ open = false, onClose }: SidebarProps) {
  const pathname = usePathname();
  const router   = useRouter();
  const [user, setUser] = React.useState<any>(null);
  const { branding } = useTenant();

  React.useEffect(() => { setUser(getCurrentUser()); }, []);

  const isSuperAdmin = user?.roles?.includes('SUPER_ADMIN');

  const handleLogout = () => {
    const wasSuper = isSuperAdmin;
    clearSession();
    router.push(wasSuper ? '/super-admin/login' : '/login');
  };

  const sectionsToRender = React.useMemo(() => {
    if (isSuperAdmin) {
      return superAdminSections;
    }
    return navSections;
  }, [isSuperAdmin]);
  const currentHref = activeHref(pathname, sectionsToRender);

  return (
    <>
      {/* Mobile backdrop */}
      {open && (
        <div
          className="no-print fixed inset-0 z-30 bg-slate-900/40 md:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 flex flex-col h-screen select-none shrink-0
          transition-transform duration-200 md:static md:translate-x-0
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
          {/* Samagra logo badge */}
          <div style={{
            width: 36, height: 36, borderRadius: 10,
            background: '#fff',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            flexShrink: 0, overflow: 'hidden',
            boxShadow: '0 0 0 1px rgba(255,255,255,0.12)',
          }}>
            <Image src="/samagra-mark.png" alt="Samagra" width={32} height={32} priority />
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
            <div key={section.title} style={{ marginBottom: 20 }}>
              {/* Section label */}
              <div style={{
                fontSize: 10,
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: 'rgba(255,255,255,0.28)',
                padding: '0 10px',
                marginBottom: 4,
              }}>
                {section.title}
              </div>

              {section.items.map(item => {
                const isActive = item.href === currentHref;
                const Icon = item.icon;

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

                    {item.badge && (
                      <span style={{
                        fontSize: 9.5,
                        fontWeight: 700,
                        padding: '1px 6px',
                        borderRadius: 4,
                        flexShrink: 0,
                        background: isActive ? 'rgba(247,146,12,0.2)' : 'rgba(255,255,255,0.08)',
                        color: isActive ? '#ffbf4d' : 'rgba(255,255,255,0.45)',
                        letterSpacing: '0.04em',
                      }}>
                        {item.badge}
                      </span>
                    )}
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
          <div style={{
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
              <div style={{
                width: 32, height: 32, borderRadius: '50%',
                background: isSuperAdmin ? '#f7920c' : '#023e8a',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0,
                fontSize: 11, fontWeight: 700, color: '#fff', letterSpacing: '0.03em',
              }}>
                {isSuperAdmin ? 'HQ' : 'SA'}
              </div>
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
          </div>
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
