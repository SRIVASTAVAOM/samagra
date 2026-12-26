export type ModuleKey =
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

export type ModuleCategory =
  | 'Core'
  | 'People'
  | 'Front Desk'
  | 'Finance'
  | 'Academics'
  | 'Operations'
  | 'Communication';

export interface ModuleDefinition {
  key: ModuleKey;
  label: string;
  description: string;
  category: ModuleCategory;
  isCore: boolean;
  apiPrefixes: string[];
  webPaths: string[];
}

/**
 * Single Source of Truth for all school-level modules.
 * Core modules (`isCore: true`) are always ON and cannot be disabled by Super Admin.
 */
export const MODULES_REGISTRY: readonly ModuleDefinition[] = [
  // Core (Always ON)
  {
    key: 'dashboard',
    label: 'Dashboard',
    description: 'Main school overview and analytics',
    category: 'Core',
    isCore: true,
    apiPrefixes: ['/api/v1/admin/dashboard'],
    webPaths: ['/dashboard'],
  },
  {
    key: 'settings',
    label: 'School Settings',
    description: 'School profile, branding, session, and class masters',
    category: 'Core',
    isCore: true,
    apiPrefixes: ['/api/v1/admin/tenant-config', '/api/v1/class-master', '/api/v1/fees/sessions'],
    webPaths: ['/settings', '/masters/session', '/masters/classes'],
  },
  {
    key: 'admin_users',
    label: 'Users & Roles',
    description: 'Manage school admin users and sub-role permissions',
    category: 'Core',
    isCore: true,
    apiPrefixes: ['/api/v1/admin-users'],
    webPaths: ['/settings/users'],
  },
  {
    key: 'profile',
    label: 'My Profile',
    description: 'User profile and password management',
    category: 'Core',
    isCore: true,
    apiPrefixes: ['/api/v1/profiles', '/api/v1/auth'],
    webPaths: ['/profile'],
  },
  {
    key: 'support',
    label: 'Platform Support',
    description: 'Raise and track support tickets',
    category: 'Core',
    isCore: true,
    apiPrefixes: ['/api/v1/support'],
    webPaths: [],
  },
  {
    key: 'students',
    label: 'Students',
    description: 'Student directory, promotion, TC, and student reports',
    category: 'People',
    isCore: true,
    apiPrefixes: [
      '/api/v1/admin/students',
      '/api/v1/student-reports',
      '/api/v1/fees/promotion',
      '/api/v1/documents/tc',
    ],
    webPaths: ['/students', '/students/promote', '/students/tc', '/students/reports'],
  },
  {
    key: 'staff',
    label: 'Staff Management',
    description: 'Staff directory, credentials and payroll',
    category: 'People',
    isCore: true,
    apiPrefixes: ['/api/v1/admin/staff', '/api/v1/payroll'],
    webPaths: ['/staff', '/staff/payroll'],
  },

  // Toggleable Modules
  {
    key: 'admissions',
    label: 'Admissions',
    description: 'New student admission workflow',
    category: 'People',
    isCore: false,
    apiPrefixes: ['/api/v1/admissions'],
    webPaths: ['/students/admission'],
  },
  {
    key: 'front_desk',
    label: 'Front Desk',
    description: 'Admission enquiries, visitors, half-day passes, and HRM',
    category: 'Front Desk',
    isCore: false,
    apiPrefixes: ['/api/v1/enquiries', '/api/v1/visitors', '/api/v1/half-days', '/api/v1/hrm'],
    webPaths: [
      '/front-desk/admission-query',
      '/front-desk/add-visitor',
      '/front-desk/half-day',
      '/front-desk/hrm',
    ],
  },
  {
    key: 'fees',
    label: 'Fee Management',
    description: 'Fee collection, receipts, fee structure, and due reports',
    category: 'Finance',
    isCore: false,
    apiPrefixes: ['/api/v1/fees'],
    webPaths: ['/fees', '/fees/receipts', '/fees/setup', '/fees/reports'],
  },
  {
 feat/book-uniform-module
    key: 'book_store',
    label: 'Book & Stationery Store',
    description: 'Session/class book sets, student sales, payments, receipts, and reports (off until turned on here)',
    category: 'Finance',
    isCore: false,
    apiPrefixes: ['/api/v1/store/books', '/api/v1/store/reports/books'],
    webPaths: ['/fees/books'],
  },
  {
    key: 'uniform_store',
    label: 'School Uniform Store',
    description: 'Summer/winter uniform items, sizes, student sales, payments, receipts, and reports (off until turned on here)',
    category: 'Finance',
    isCore: false,
    apiPrefixes: ['/api/v1/store/uniforms', '/api/v1/store/reports/uniforms'],
    webPaths: ['/fees/uniforms'],
    key: 'daily_expense',
    label: 'Daily Expense',
    description: 'Daily school and bus expenses, vouchers and reports (off until turned on here)',
    category: 'Finance',
    isCore: false,
    apiPrefixes: ['/api/v1/expenses', '/api/v1/management-expenses'],
    webPaths: ['/expenses'],
main
  },
  {
    key: 'transport',
    label: 'Transport',
    description: 'School transport routes and transport fee management',
    category: 'Operations',
    isCore: false,
    apiPrefixes: ['/api/v1/transport'],
    webPaths: [],
  },
  {
    key: 'academics',
    label: 'Subjects & Allocations',
    description: 'Subjects, curriculum, and teacher allocations',
    category: 'Academics',
    isCore: false,
    apiPrefixes: ['/api/v1/academics', '/api/v1/admin/academics/allocations', '/api/v1/curriculum'],
    webPaths: ['/subjects', '/academics/allocations'],
  },
  {
    key: 'materials',
    label: 'Study Materials',
    description: 'Upload and share study materials',
    category: 'Academics',
    isCore: false,
    apiPrefixes: ['/api/v1/admin/materials', '/api/v1/materials'],
    webPaths: ['/academics/study-material'],
  },
  {
    key: 'exams',
    label: 'Exams & Marks',
    description: 'Exam setup, marks entry, and report cards',
    category: 'Academics',
    isCore: false,
    apiPrefixes: ['/api/v1/exam-setup', '/api/v1/marks', '/api/v1/exams'],
    webPaths: ['/academics/exam-setup', '/academics/marks-entry'],
  },
  {
    key: 'attendance',
    label: 'Attendance',
    description: 'Student and staff daily attendance',
    category: 'Operations',
    isCore: false,
    apiPrefixes: ['/api/v1/attendance'],
    webPaths: ['/attendance/students', '/attendance/staff', '/students/reports?r=attendance-register'],
  },
  {
    key: 'leaves',
    label: 'Leave Management',
    description: 'Student and staff leave applications',
    category: 'Operations',
    isCore: false,
    apiPrefixes: ['/api/v1/leaves'],
    webPaths: ['/leaves/staff'],
  },
  {
    key: 'homework',
    label: 'Homework',
    description: 'Assign and track student homework',
    category: 'Academics',
    isCore: false,
    apiPrefixes: ['/api/v1/admin/homework', '/api/v1/homework'],
    webPaths: ['/homework'],
  },
  {
    key: 'log_diary',
    label: 'Log Diary',
    description: 'Daily class teaching log, classwork, homework, and remarks',
    category: 'Academics',
    isCore: false,
    apiPrefixes: ['/api/v1/log-diary'],
    webPaths: ['/log-diary'],
  },
  {
    key: 'timetable',
    label: 'Timetable & Schedule',
    description: 'Class timetables and substitutions',
    category: 'Academics',
    isCore: false,
    apiPrefixes: ['/api/v1/admin/timetable', '/api/v1/schedule'],
    webPaths: ['/timetable'],
  },
  {
    key: 'timetable_generation',
    label: 'Timetable Generation',
    description: 'Makes the school timetable automatically (off until turned on here)',
    category: 'Academics',
    isCore: false,
    apiPrefixes: ['/api/v1/timetable-generation'],
    webPaths: ['/academics/timetable-generation'],
  },
  {
    key: 'exam_sitting',
    label: 'Exam Sitting Arrangement',
    description: 'Exam rooms, seating, duty chart and roll numbers (off until turned on here)',
    category: 'Academics',
    isCore: false,
    apiPrefixes: ['/api/v1/exam-sitting'],
    webPaths: ['/academics/exam-sitting'],
  },
  {
    key: 'activities',
    label: 'Activity',
    description: 'Activity calendar and photos, also for the school website (off until turned on here)',
    category: 'Academics',
    isCore: false,
    apiPrefixes: ['/api/v1/activities'],
    webPaths: ['/academics/activity'],
  },
  {
    key: 'notices',
    label: 'Notices & Notifications',
    description: 'School circulars and push notifications',
    category: 'Communication',
    isCore: false,
    apiPrefixes: ['/api/v1/notices'],
    webPaths: ['/notices', '/notifications'],
  },
  {
    key: 'feedback',
    label: 'Feedback & Grievances',
    description: 'Parent/student complaints and feedback',
    category: 'Communication',
    isCore: false,
    apiPrefixes: ['/api/v1/admin/complaints', '/api/v1/admin/feedback'],
    webPaths: ['/feedback'],
  },
  {
    key: 'documents',
    label: 'Document Templates',
    description: 'Custom certificates and document templates',
    category: 'Operations',
    isCore: false,
    apiPrefixes: ['/api/v1/documents'],
    webPaths: ['/masters/document-templates'],
  },
] as const;

export const MODULE_MAP: ReadonlyMap<ModuleKey, ModuleDefinition> = new Map(
  MODULES_REGISTRY.map((m) => [m.key, m])
);

export const ALL_MODULE_KEYS: readonly ModuleKey[] = MODULES_REGISTRY.map((m) => m.key);
export const CORE_MODULE_KEYS: ReadonlySet<ModuleKey> = new Set(
  MODULES_REGISTRY.filter((m) => m.isCore).map((m) => m.key)
);

/** Extra modules: OFF for every school until Super Admin turns them on. All other modules stay ON by default. */
feat/book-uniform-module
export const OPT_IN_MODULE_KEYS: ReadonlySet<ModuleKey> = new Set<ModuleKey>([
  'timetable_generation',
  'exam_sitting',
  'book_store',
  'uniform_store',
]);

export const OPT_IN_MODULE_KEYS: ReadonlySet<ModuleKey> = new Set<ModuleKey>(['timetable_generation', 'exam_sitting', 'daily_expense', 'activities']);
main

/** Returns a fresh Record with every module enabled (`true`), except the opt-in ones. */
export function getDefaultEnabledModules(): Record<ModuleKey, boolean> {
  const result = {} as Record<ModuleKey, boolean>;
  for (const mod of MODULES_REGISTRY) {
    result[mod.key] = true;
  }
  for (const key of OPT_IN_MODULE_KEYS) result[key] = false;
  return result;
}

/**
 * Normalizes a partial/nullable module map into a complete `Record<ModuleKey, boolean>`.
 * - `null` / `undefined` -> all modules `true` (backward compatibility).
 * - Unknown keys are stripped.
 * - Non-boolean values are ignored (fall back to `true`).
 * - Core modules are ALWAYS forced to `true`.
 */
export function normalizeEnabledModules(
  input?: Record<string, unknown> | null
): Record<ModuleKey, boolean> {
  const result = getDefaultEnabledModules();
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return result;
  }
  for (const mod of MODULES_REGISTRY) {
    if (mod.isCore) {
      result[mod.key] = true;
      continue;
    }
    const val = input[mod.key];
    if (typeof val === 'boolean') {
      result[mod.key] = val;
    }
  }
  return result;
}

/**
 * Strict validator for Super Admin API payloads.
 * Rejects non-object inputs, unknown keys, non-boolean values, and attempts to disable core modules.
 */
export function validateEnabledModulesInput(
  input: unknown
): { valid: true; normalized: Record<ModuleKey, boolean> } | { valid: false; errors: string[] } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { valid: false, errors: ['enabledModules must be a plain object'] };
  }

  const errors: string[] = [];
  const record = input as Record<string, unknown>;

  for (const [key, val] of Object.entries(record)) {
    const def = MODULE_MAP.get(key as ModuleKey);
    if (!def) {
      errors.push(`Unknown module key: "${key}"`);
      continue;
    }
    if (typeof val !== 'boolean') {
      errors.push(`Module "${key}" must be a boolean`);
      continue;
    }
    if (def.isCore && val === false) {
      errors.push(`Core module "${key}" cannot be disabled`);
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, normalized: normalizeEnabledModules(record) };
}

/** Checks whether a module is enabled. `null`/`undefined` or core modules always return `true`. */
export function isModuleEnabled(
  enabledModules: Record<string, boolean> | null | undefined,
  moduleKey: ModuleKey
): boolean {
  if (CORE_MODULE_KEYS.has(moduleKey)) {
    return true;
  }
  if (OPT_IN_MODULE_KEYS.has(moduleKey)) {
    return enabledModules?.[moduleKey] === true;
  }
  if (!enabledModules) {
    return true;
  }
  const val = enabledModules[moduleKey];
  return typeof val === 'boolean' ? val : true;
}

// Precompute longest-prefix-first pairs so specific routes (e.g. /api/v1/fees/promotion, /api/v1/documents/tc)
// match before broader prefixes (e.g. /api/v1/fees, /api/v1/documents).
const API_PREFIX_INDEX: Array<{ prefix: string; key: ModuleKey }> = MODULES_REGISTRY.flatMap((mod) =>
  mod.apiPrefixes.map((prefix) => ({
    prefix: prefix.replace(/\/+$/, '') || '/',
    key: mod.key,
  }))
).sort((a, b) => b.prefix.length - a.prefix.length);

/**
 * Maps an API request path (e.g. `/api/v1/fees/collect`) to its canonical `ModuleKey`, or `null` if unmapped.
 * Uses longest-prefix-first matching with strict segment boundaries (exact match or followed by `/` or `?`).
 */
export function resolveModuleForApiPath(apiPath: string): ModuleKey | null {
  const withoutQuery = apiPath.split('?')[0].split('#')[0];
  const cleanPath = withoutQuery.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
  for (const { prefix, key } of API_PREFIX_INDEX) {
    if (cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)) {
      return key;
    }
  }
  return null;
}
