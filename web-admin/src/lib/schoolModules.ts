import { API_BASE_URL } from './api';

export type SchoolModuleKey =
  | 'dashboard'
  | 'settings'
  | 'admin_users'
  | 'profile'
  | 'support'
  | 'students'
  | 'staff'
  | 'admissions'
  | 'front_desk'
  | 'fees'
  | 'book_store'
  | 'uniform_store'
  | 'transport'
  | 'academics'
  | 'materials'
  | 'exams'
  | 'attendance'
  | 'leaves'
  | 'homework'
  | 'log_diary'
  | 'timetable'
  | 'timetable_generation'
  | 'exam_sitting'
  | 'daily_expense'
  | 'activities'
  | 'notices'
  | 'feedback'
  | 'documents';

export const CORE_SCHOOL_MODULES: ReadonlySet<SchoolModuleKey> = new Set<SchoolModuleKey>([
  'dashboard',
  'settings',
  'admin_users',
  'profile',
  'support',
  'students',
  'staff',
]);

/** Extra modules: OFF until Super Admin turns them on (same list as backend/src/config/modules.registry.ts). */
 feat/book-uniform-module
const OPT_IN_MODULES: ReadonlySet<SchoolModuleKey> = new Set<SchoolModuleKey>([
  'timetable_generation',
  'exam_sitting',
  'book_store',
  'uniform_store',
]);

const OPT_IN_MODULES: ReadonlySet<SchoolModuleKey> = new Set<SchoolModuleKey>(['timetable_generation', 'exam_sitting', 'daily_expense', 'activities']);
main

// Exact query-aware path mappings (checked before prefix matching)
const EXACT_PATH_MODULES: ReadonlyArray<[string, SchoolModuleKey]> = [
  ['/students/reports?r=attendance-register', 'attendance'],
];

const WEB_PREFIX_PAIRS: Array<[string, SchoolModuleKey]> = [
  ['/front-desk/admission-query', 'front_desk'],
  ['/front-desk/add-visitor', 'front_desk'],
  ['/front-desk/half-day', 'front_desk'],
  ['/front-desk/hrm', 'front_desk'],
  ['/front-desk', 'front_desk'],

  ['/students/admission', 'admissions'],
  ['/students/promote', 'students'],
  ['/students/reports', 'students'],
  ['/students/tc', 'students'],
  ['/students', 'students'],

  ['/masters/document-templates', 'documents'],
  ['/masters/session', 'settings'],
  ['/masters/classes', 'settings'],

  ['/academics/study-material', 'materials'],
  ['/academics/timetable-generation', 'timetable_generation'],
  ['/academics/exam-sitting', 'exam_sitting'],
  ['/expenses', 'daily_expense'],
  ['/academics/activity', 'activities'],
  ['/academics/allocations', 'academics'],
  ['/academics/exam-setup', 'exams'],
  ['/academics/marks-entry', 'exams'],
  ['/academics/subjects', 'academics'],
  ['/academics/uploads', 'students'],
  ['/allocations', 'academics'],
  ['/subjects', 'academics'],

  ['/reports/daily-transactions', 'fees'],
  ['/fees/books', 'book_store'],
  ['/fees/uniforms', 'uniform_store'],
  ['/fees/receipts', 'fees'],
  ['/fees/reports', 'fees'],
  ['/fees/setup', 'fees'],
  ['/fees', 'fees'],

  ['/attendance/students', 'attendance'],
  ['/attendance/staff', 'attendance'],
  ['/attendance', 'attendance'],

  ['/leaves/staff', 'leaves'],
  ['/leaves', 'leaves'],

  ['/settings/users', 'admin_users'],
  ['/settings', 'settings'],

  ['/notifications', 'notices'],
  ['/notices', 'notices'],
  ['/homework', 'homework'],
  ['/log-diary', 'log_diary'],
  ['/timetable', 'timetable'],
  ['/feedback', 'feedback'],
  ['/dashboard', 'dashboard'],
  ['/profile', 'profile'],
  ['/staff', 'staff'],
];

// Longest-prefix-first mapping matching backend/src/config/modules.registry.ts
const WEB_PREFIX_MODULES: ReadonlyArray<[string, SchoolModuleKey]> = [...WEB_PREFIX_PAIRS].sort(
  (a, b) => b[0].length - a[0].length
);

export const SCHOOL_MODULES_UPDATED_EVENT = 'samagra:modules-updated';

export function resolveModuleForWebPath(rawPath: string): SchoolModuleKey | null {
  if (!rawPath) return null;
  for (const [exact, key] of EXACT_PATH_MODULES) {
    if (rawPath === exact) return key;
  }
  const cleanPath = rawPath.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
  for (const [prefix, key] of WEB_PREFIX_MODULES) {
    if (cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)) {
      return key;
    }
  }
  return null;
}

export function isSchoolModuleEnabled(
  moduleKey: SchoolModuleKey | null,
  enabledModules: Record<string, boolean> | null | undefined = getStoredSchoolEnabledModules()
): boolean {
  if (!moduleKey || CORE_SCHOOL_MODULES.has(moduleKey)) {
    return true;
  }
  if (OPT_IN_MODULES.has(moduleKey)) {
    return enabledModules?.[moduleKey] === true;
  }
  if (!enabledModules) {
    return true;
  }
  const val = enabledModules[moduleKey];
  return typeof val === 'boolean' ? val : true;
}

export function isSchoolModuleEnabledForPath(
  path: string | undefined,
  enabledModules: Record<string, boolean> | null | undefined = getStoredSchoolEnabledModules()
): boolean {
  if (!path) return true;
  const moduleKey = resolveModuleForWebPath(path);
  return isSchoolModuleEnabled(moduleKey, enabledModules);
}

export function getStoredSchoolEnabledModules(): Record<string, boolean> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem('school_erp_user');
    if (!raw) return null;
    const user = JSON.parse(raw);
    const modules = user?.school?.enabledModules;
    return modules && typeof modules === 'object' ? modules : null;
  } catch {
    return null;
  }
}

export function setStoredSchoolEnabledModules(modules: Record<string, boolean> | null | undefined): void {
  const normalized = modules && typeof modules === 'object' ? modules : null;
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem('school_erp_user');
    if (raw) {
      const user = JSON.parse(raw);
      if (user && typeof user === 'object') {
        user.school = {
          ...(user.school || {}),
          enabledModules: normalized ?? undefined,
        };
        localStorage.setItem('school_erp_user', JSON.stringify(user));
      }
    }
    window.dispatchEvent(new Event(SCHOOL_MODULES_UPDATED_EVENT));
  } catch {
    /* ignore storage errors */
  }
}

/**
 * Refreshes `user.school.enabledModules` from `GET /api/v1/auth/me` on shell mount/navigation
 * so Super Admin toggle changes take effect immediately without forcing re-login.
 */
export async function syncSchoolEnabledModules(): Promise<Record<string, boolean> | null> {
  if (typeof window === 'undefined') return null;
  let hasStoredUser = false;
  try {
    hasStoredUser = Boolean(localStorage.getItem('school_erp_user'));
  } catch {
    /* ignore */
  }
  if (!hasStoredUser) return getStoredSchoolEnabledModules();

  try {
    const res = await fetch(`${API_BASE_URL}/auth/me`, {
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      cache: 'no-store',
    });
    if (res.status === 401) {
      localStorage.removeItem('school_erp_user');
      localStorage.removeItem('samagra_menu_access');
      if (!window.location.pathname.includes('/login')) {
        window.location.href = '/login';
      }
      return null;
    }
    if (res.ok) {
      const json = await res.json();
      const freshUser = json?.data;
      const enabledModules = freshUser?.school?.enabledModules;
      if (enabledModules && typeof enabledModules === 'object') {
        setStoredSchoolEnabledModules(enabledModules);
        return enabledModules;
      }
    }
  } catch {
    /* network error: keep last known enabledModules */
  }
  return getStoredSchoolEnabledModules();
}
