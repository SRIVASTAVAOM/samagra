/**
 * Menu access of the signed-in school admin.
 *
 * Admin users created in Settings → Users & Roles can be limited to chosen
 * menus and sub-menus. The menu, the page guard and the header session switch
 * read it from here. The server checks the same access on every API call, so
 * this only decides what is shown.
 */
import { API_BASE_URL, authFetch } from './api';
import type { NavGroup } from './navConfig';
import {
  getStoredSchoolEnabledModules,
  isSchoolModuleEnabled,
  isSchoolModuleEnabledForPath,
} from './schoolModules';

export interface MenuAccess { fullAccess: boolean; menuAccess: string[]; canManageUsers: boolean }

const KEY = 'samagra_menu_access';
const FULL: MenuAccess = { fullAccess: true, menuAccess: [], canManageUsers: true };
export const ATTENDANCE_REPORT = '/students/reports?r=attendance-register';

let current: MenuAccess | null = null;

function read(): MenuAccess | null {
  try { const raw = localStorage.getItem(KEY); return raw ? (JSON.parse(raw) as MenuAccess) : null; } catch { return null; }
}

/** Access for the screens. Full access until it is loaded. */
export function getMenuAccess(): MenuAccess {
  if (!current && typeof window !== 'undefined') current = read();
  return current ?? FULL;
}

export function clearMenuAccess() {
  current = null;
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

/** Loads my access from the server. If the server is older and has no such call, the menus stay full. */
export async function loadMenuAccess(): Promise<MenuAccess> {
  try {
    const res = await authFetch(`${API_BASE_URL}/admin-users/me`);
    if (res.ok) {
      const j = await res.json();
      current = j.data as MenuAccess;
      try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* ignore */ }
      return current;
    }
    if (res.status === 404) { current = FULL; return current; }
  } catch { /* network: use the last known access */ }
  return getMenuAccess();
}

/** A menu item can be shown. School-level module toggles act as the upper ceiling over user menu access. */
export function canOpenHref(
  href: string | undefined,
  a: MenuAccess = getMenuAccess(),
  schoolModules: Record<string, boolean> | null | undefined = getStoredSchoolEnabledModules(),
  section?: string
): boolean {
  if (href === '/fees/books') {
    if (!isSchoolModuleEnabled('book_store', schoolModules)) return false;
    return a.fullAccess || a.menuAccess.includes('store:book:menu') || a.menuAccess.some((k) => k.startsWith('store:book:'));
  }
  if (href === '/fees/uniforms') {
    if (!isSchoolModuleEnabled('uniform_store', schoolModules)) return false;
    return a.fullAccess || a.menuAccess.includes('store:uniform:menu') || a.menuAccess.some((k) => k.startsWith('store:uniform:'));
  }
  if (href === '/fees/store-reports') {
    const bookOk = isSchoolModuleEnabled('book_store', schoolModules) && (a.fullAccess || a.menuAccess.includes('store:book:reports'));
    const uniformOk = isSchoolModuleEnabled('uniform_store', schoolModules) && (a.fullAccess || a.menuAccess.includes('store:uniform:reports'));
    return bookOk || uniformOk;
  }
  if (href && !isSchoolModuleEnabledForPath(href, schoolModules)) return false;
  if (!href && section === 'Exams' && !isSchoolModuleEnabled('exams', schoolModules)) return false;
  if (a.fullAccess) return true;
  if (!href) return false;
  if (href === '/dashboard') return true;
  return a.menuAccess.includes(href);
}

export function filterNav(
  groups: NavGroup[],
  a: MenuAccess = getMenuAccess(),
  schoolModules: Record<string, boolean> | null | undefined = getStoredSchoolEnabledModules()
): NavGroup[] {
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => canOpenHref(i.href, a, schoolModules, i.section)),
    }))
    .filter((g) => g.items.length > 0);
}

// Pages that are not in the menu but belong to a menu
const EXTRA: [string, string[]][] = [
  ['/reports/daily-transactions', ['/fees', '/fees/receipts', '/fees/reports']],
  ['/allocations', ['/academics/allocations']],
  ['/academics/subjects', ['/subjects']],
  ['/academics/uploads', ['/students', '/staff', '/students/admission']],
  ['/students/reports', ['/students/reports', ATTENDANCE_REPORT]],
  ['/log-diary', ['/log-diary']],
];

/** The page at `pathname` can be opened. School-level enabledModules act as upper ceiling above user menu_access. */
export function canOpenPath(
  pathname: string,
  groups: NavGroup[],
  a: MenuAccess = getMenuAccess(),
  schoolModules: Record<string, boolean> | null | undefined = getStoredSchoolEnabledModules()
): boolean {
  if (pathname === '/dashboard' || pathname === '/profile') return true;
  if (pathname === '/fees/books' || pathname.startsWith('/fees/books/')) {
    return canOpenHref('/fees/books', a, schoolModules);
  }
  if (pathname === '/fees/uniforms' || pathname.startsWith('/fees/uniforms/')) {
    return canOpenHref('/fees/uniforms', a, schoolModules);
  }
  if (pathname === '/fees/store-reports' || pathname.startsWith('/fees/store-reports/')) {
    return canOpenHref('/fees/store-reports', a, schoolModules);
  }
  if (!isSchoolModuleEnabledForPath(pathname, schoolModules)) return false;
  if (a.fullAccess) return true;
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  for (const [base, keys] of EXTRA) if (under(base)) return keys.some((k) => a.menuAccess.includes(k));
  let owner: string | null = null;
  for (const g of groups) for (const i of g.items) {
    const base = i.href?.split('?')[0];
    if (base && under(base) && (!owner || base.length > owner.length)) owner = i.href!;
  }
  return owner === null || a.menuAccess.includes(owner);
}
