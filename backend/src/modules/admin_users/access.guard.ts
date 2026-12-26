/**
 * Server-side menu access for admin users with limited menus.
 *
 * Applies only to ADMIN users who have a profile with full_access = false.
 * Each API area needs one of the listed menu keys. Read calls that many
 * screens share (class lists, sessions, fee setup context, signature images)
 * stay open; changes need the menu that owns them.
 */
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.config';
import { pool as dbPool } from '../../config/db.config';
import {
  CORE_MODULE_KEYS,
  isModuleEnabled,
  normalizeEnabledModules,
  resolveModuleForApiPath,
} from '../../config/modules.registry';
import { feePool as pool } from '../fees/fee.lib';
import { TokenPayload } from '../../types/auth.types';
import { extractAuthToken } from '../../utils/authCookie';
import { FEE_KEYS } from './menu.catalog';

type Rule = { prefix: string; methods: 'ALL' | 'WRITE' | 'READ'; keys: string[] | null /* null = open */ };

const ATT_REPORT = '/students/reports?r=attendance-register';

// First matching rule wins
const RULES: Rule[] = [
  { prefix: '/api/v1/auth', methods: 'ALL', keys: null },
  { prefix: '/api/v1/support', methods: 'ALL', keys: null },
  { prefix: '/api/v1/admin-users/me', methods: 'READ', keys: null },
  { prefix: '/api/v1/admin-users', methods: 'ALL', keys: ['/settings/users'] },

  { prefix: '/api/v1/fees/setup/context', methods: 'READ', keys: null },
  { prefix: '/api/v1/fees/sessions', methods: 'READ', keys: null },
  { prefix: '/api/v1/fees/sessions', methods: 'WRITE', keys: ['/masters/session'] },
  { prefix: '/api/v1/fees/years/', methods: 'READ', keys: null },
  { prefix: '/api/v1/fees/promotion', methods: 'ALL', keys: ['/students/promote'] },
  { prefix: '/api/v1/fees/my-', methods: 'ALL', keys: null },
  { prefix: '/api/v1/fees/public', methods: 'ALL', keys: null },
  { prefix: '/api/v1/fees', methods: 'ALL', keys: FEE_KEYS },
  // Store routes enforce fine-grained action permissions inside store.routes.ts via requireStorePermission()
  { prefix: '/api/v1/store', methods: 'ALL', keys: null },

  { prefix: '/api/v1/documents/types', methods: 'READ', keys: null },
  { prefix: '/api/v1/documents/assets/', methods: 'READ', keys: null },
  { prefix: '/api/v1/documents/tc', methods: 'ALL', keys: ['/students/tc'] },
  { prefix: '/api/v1/documents/assets', methods: 'ALL', keys: ['/masters/document-templates', '/academics/exam-setup'] },
  { prefix: '/api/v1/documents', methods: 'ALL', keys: ['/masters/document-templates'] },

  { prefix: '/api/v1/student-reports', methods: 'ALL', keys: ['/students/reports', ATT_REPORT] },
  { prefix: '/api/v1/exam-setup', methods: 'ALL', keys: ['/academics/exam-setup'] },
  { prefix: '/api/v1/marks', methods: 'ALL', keys: ['/academics/marks-entry'] },
  { prefix: '/api/v1/class-master', methods: 'READ', keys: null },
  { prefix: '/api/v1/class-master', methods: 'WRITE', keys: ['/masters/classes'] },
  { prefix: '/api/v1/admissions', methods: 'ALL', keys: ['/students/admission'] },
  { prefix: '/api/v1/enquiries', methods: 'READ', keys: ['/front-desk/admission-query', '/students/admission'] },
  { prefix: '/api/v1/enquiries', methods: 'WRITE', keys: ['/front-desk/admission-query'] },
  { prefix: '/api/v1/visitors', methods: 'ALL', keys: ['/front-desk/add-visitor'] },
  { prefix: '/api/v1/half-days', methods: 'ALL', keys: ['/front-desk/half-day'] },
  { prefix: '/api/v1/hrm', methods: 'ALL', keys: ['/front-desk/hrm'] },
  // Salary data is private: reading needs the Payroll menu too
  { prefix: '/api/v1/payroll', methods: 'ALL', keys: ['/staff/payroll'] },
  { prefix: '/api/v1/timetable-generation', methods: 'ALL', keys: ['/academics/timetable-generation'] },
  { prefix: '/api/v1/exam-sitting', methods: 'ALL', keys: ['/academics/exam-sitting'] },
  { prefix: '/api/v1/expenses', methods: 'ALL', keys: ['/expenses'] },

  { prefix: '/api/v1/activities', methods: 'ALL', keys: ['/academics/activity'] },
  { prefix: '/api/v1/admin/students', methods: 'WRITE', keys: ['/students'] },
  { prefix: '/api/v1/admin/staff', methods: 'WRITE', keys: ['/staff'] },
  { prefix: '/api/v1/admin/timetable', methods: 'WRITE', keys: ['/timetable'] },
  { prefix: '/api/v1/admin/homework', methods: 'WRITE', keys: ['/homework'] },
  { prefix: '/api/v1/admin/materials', methods: 'WRITE', keys: ['/academics/study-material'] },
  { prefix: '/api/v1/admin/academics/allocations', methods: 'WRITE', keys: ['/academics/allocations'] },
  { prefix: '/api/v1/admin/tenant-config', methods: 'WRITE', keys: ['/settings'] },
  { prefix: '/api/v1/admin/complaints', methods: 'WRITE', keys: ['/feedback'] },
  { prefix: '/api/v1/admin/upload', methods: 'WRITE', keys: ['/students', '/staff', '/students/admission'] },
  { prefix: '/api/v1/notices', methods: 'WRITE', keys: ['/notices', '/notifications'] },
  { prefix: '/api/v1/academics', methods: 'WRITE', keys: ['/subjects', '/academics/allocations'] },
  { prefix: '/api/v1/attendance', methods: 'WRITE', keys: ['/attendance/students', '/attendance/staff'] },
  { prefix: '/api/v1/leaves', methods: 'WRITE', keys: ['/leaves/staff'] },
  { prefix: '/api/v1/schedule', methods: 'WRITE', keys: ['/timetable'] },
];

export interface Access { limited: boolean; keys: Set<string> }
const cache = new Map<string, { at: number; access: Access }>();
const TTL = 30_000;

export function clearAccessCache(userId?: string) { if (userId) cache.delete(userId); else cache.clear(); }

export async function accessOf(userId: string): Promise<Access> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL) return hit.access;
  const r = await pool.query('SELECT full_access, menu_access FROM admin_user_profiles WHERE user_id = $1', [userId]);
  const row = r.rows[0];
  const access: Access = !row || row.full_access ? { limited: false, keys: new Set() } : { limited: true, keys: new Set<string>(row.menu_access ?? []) };
  cache.set(userId, { at: Date.now(), access });
  return access;
}

export function ruleFor(method: string, path: string): Rule | null {
  const write = !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
  for (const r of RULES) {
    // "/api/v1/fees" matches itself and "/api/v1/fees/..."; a prefix ending in "/" or "-" matches as plain text
    const open = r.prefix.endsWith('/') || r.prefix.endsWith('-');
    if (!(path === r.prefix || path.startsWith(open ? r.prefix : `${r.prefix}/`))) continue;
    if (r.methods === 'WRITE' && !write) continue;
    if (r.methods === 'READ' && write) continue;
    return r;
  }
  return null;
}

export async function schoolModuleGuard(req: Request, res: Response, next: NextFunction) {
  const moduleKey = resolveModuleForApiPath(req.originalUrl || req.path);
  if (!moduleKey || CORE_MODULE_KEYS.has(moduleKey)) {
    return next();
  }

  // If authenticateToken already ran and attached schoolEnabledModules, use it directly
  if (req.schoolEnabledModules) {
    const reqUser = (req as any).user as TokenPayload | undefined;
    if (reqUser?.roles?.includes('SUPER_ADMIN')) {
      return next();
    }
    if (!isModuleEnabled(req.schoolEnabledModules, moduleKey)) {
      res.status(403).json({
        success: false,
        code: 'MODULE_DISABLED',
        module: moduleKey,
        error: 'This module is disabled for your school.',
      });
      return;
    }
    return next();
  }

  // When mounted at app level before route-level authenticateToken, verify Bearer or cookie token and check live DB state
  const auth = extractAuthToken(req);
  if (!auth) return next();
  let user: TokenPayload;
  try {
    user = jwt.verify(auth.token, env.JWT_SECRET, { algorithms: ['HS256'] }) as TokenPayload;
  } catch {
    return next();
  }
  if (!user || user.roles?.includes('SUPER_ADMIN')) return next();

  try {
    const r = await dbPool.query(
      `SELECT s.enabled_modules
       FROM users u
       JOIN schools s ON u.school_id = s.id
       WHERE u.id = $1`,
      [user.userId]
    );
    if (r.rows.length === 0) return next();
    const enabledModules = normalizeEnabledModules(r.rows[0].enabled_modules);
    req.schoolEnabledModules = enabledModules;
    if (!isModuleEnabled(enabledModules, moduleKey)) {
      res.status(403).json({
        success: false,
        code: 'MODULE_DISABLED',
        module: moduleKey,
        error: 'This module is disabled for your school.',
      });
      return;
    }
    return next();
  } catch (e) {
    return next(e);
  }
}

export async function menuAccessGuard(req: Request, res: Response, next: NextFunction) {
  const auth = extractAuthToken(req);
  if (!auth) return next();
  let user: TokenPayload;
  try { user = jwt.verify(auth.token, env.JWT_SECRET, { algorithms: ['HS256'] }) as TokenPayload; } catch { return next(); }
  if (!user?.roles?.includes('ADMIN') || user.roles.includes('SUPER_ADMIN')) return next();
  const rule = ruleFor(req.method, req.path);
  if (!rule || rule.keys === null) return next();
  try {
    const a = await accessOf(user.userId);
    if (!a.limited || rule.keys.some((k) => a.keys.has(k))) return next();
    res.status(403).json({ success: false, code: 'NO_MENU_ACCESS', error: 'You do not have access to this menu. Ask the school admin.' });
  } catch (e) { next(e); }
}
