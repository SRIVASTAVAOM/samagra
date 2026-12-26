/**
 * Independent RBAC permission keys and guards for Book & Stationery
 * and School Uniform Store modules.
 *
 * All 16 keys are registered in menu.catalog.ts so they surface in the
 * existing Settings -> Users & Roles permissions UI and default to OFF
 * for every limited admin user. At the school level, both `book_store`
 * and `uniform_store` are in OPT_IN_MODULE_KEYS (default OFF).
 */
import { Request, Response, NextFunction, RequestHandler } from 'express';
import { AppError } from '../fees/fee.lib';
import { accessOf } from '../admin_users/access.guard';
import { isModuleEnabled, normalizeEnabledModules, ModuleKey } from '../../config/modules.registry';
import { pool as dbPool } from '../../config/db.config';
import { AuthenticatedRequest } from '../../types/auth.types';

export const STORE_PERM = {
  // Book & Stationery (8 independent keys)
  BOOK_MENU: 'store:book:menu',
  BOOK_MASTER_VIEW: 'store:book:master_view',
  BOOK_MASTER_EDIT: 'store:book:master_edit',
  BOOK_SALE_CREATE: 'store:book:sale_create',
  BOOK_SALES_VIEW: 'store:book:sales_view',
  BOOK_PAYMENT: 'store:book:payment',
  BOOK_REPORTS: 'store:book:reports',
  BOOK_SALE_CANCEL: 'store:book:sale_cancel',

  // School Uniform (8 independent keys)
  UNIFORM_MENU: 'store:uniform:menu',
  UNIFORM_MASTER_VIEW: 'store:uniform:master_view',
  UNIFORM_MASTER_EDIT: 'store:uniform:master_edit',
  UNIFORM_SALE_CREATE: 'store:uniform:sale_create',
  UNIFORM_SALES_VIEW: 'store:uniform:sales_view',
  UNIFORM_PAYMENT: 'store:uniform:payment',
  UNIFORM_REPORTS: 'store:uniform:reports',
  UNIFORM_SALE_CANCEL: 'store:uniform:sale_cancel',
} as const;

export type StorePermissionKey = (typeof STORE_PERM)[keyof typeof STORE_PERM];

export const BOOK_PERM_KEYS: StorePermissionKey[] = [
  STORE_PERM.BOOK_MENU,
  STORE_PERM.BOOK_MASTER_VIEW,
  STORE_PERM.BOOK_MASTER_EDIT,
  STORE_PERM.BOOK_SALE_CREATE,
  STORE_PERM.BOOK_SALES_VIEW,
  STORE_PERM.BOOK_PAYMENT,
  STORE_PERM.BOOK_REPORTS,
  STORE_PERM.BOOK_SALE_CANCEL,
];

export const UNIFORM_PERM_KEYS: StorePermissionKey[] = [
  STORE_PERM.UNIFORM_MENU,
  STORE_PERM.UNIFORM_MASTER_VIEW,
  STORE_PERM.UNIFORM_MASTER_EDIT,
  STORE_PERM.UNIFORM_SALE_CREATE,
  STORE_PERM.UNIFORM_SALES_VIEW,
  STORE_PERM.UNIFORM_PAYMENT,
  STORE_PERM.UNIFORM_REPORTS,
  STORE_PERM.UNIFORM_SALE_CANCEL,
];

export const ALL_STORE_PERM_KEYS: StorePermissionKey[] = [...BOOK_PERM_KEYS, ...UNIFORM_PERM_KEYS];

export function moduleForPermission(key: StorePermissionKey): ModuleKey {
  return key.startsWith('store:book:') ? 'book_store' : 'uniform_store';
}

export async function getEnabledModulesForSchool(req: Request, schoolId: string): Promise<Record<ModuleKey, boolean>> {
  if (req.schoolEnabledModules) {
    return req.schoolEnabledModules as Record<ModuleKey, boolean>;
  }
  const r = await dbPool.query('SELECT enabled_modules FROM schools WHERE id = $1', [schoolId]);
  const normalized = normalizeEnabledModules(r.rows[0]?.enabled_modules ?? null);
  req.schoolEnabledModules = normalized;
  return normalized;
}

/**
 * Checks whether the signed-in user currently has `key` AND the corresponding
 * school-level opt-in module is enabled.
 */
export async function userHasStorePerm(req: AuthenticatedRequest, key: StorePermissionKey): Promise<boolean> {
  const user = req.user;
  if (!user?.schoolId || !user.userId) return false;
  if (!user.roles?.includes('ADMIN') && !user.roles?.includes('SUPER_ADMIN')) return false;

  const isSuper = user.roles.includes('SUPER_ADMIN');
  if (!isSuper) {
    const enabled = await getEnabledModulesForSchool(req, user.schoolId);
    if (!isModuleEnabled(enabled, moduleForPermission(key))) return false;
  }

  const access = await accessOf(user.userId);
  if (!access.limited) return true; // full_access admin when school module is enabled
  return access.keys.has(key);
}

/**
 * Express middleware requiring ANY ONE of the provided store permission keys.
 * Also enforces school-level `enabled_modules` ceiling and tenant presence.
 */
export function requireStorePermission(...keys: StorePermissionKey[]): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const user = authReq.user;
      if (!user) return next(new AppError(401, 'UNAUTHORIZED', 'Please sign in'));
      if (!user.schoolId) return next(new AppError(403, 'FORBIDDEN', 'No school is linked to this account'));

      const isSuper = user.roles?.includes('SUPER_ADMIN') ?? false;
      const enabled = isSuper ? null : await getEnabledModulesForSchool(req, user.schoolId);
      const access = await accessOf(user.userId);

      // Filter keys to those whose school-level opt-in module is enabled
      const moduleEnabledKeys = isSuper
        ? keys
        : keys.filter((k) => isModuleEnabled(enabled, moduleForPermission(k)));

      if (moduleEnabledKeys.length === 0) {
        return next(
          new AppError(
            403,
            'MODULE_DISABLED',
            'This store module is disabled for your school.'
          )
        );
      }

      if (!access.limited) {
        return next();
      }

      const granted = moduleEnabledKeys.some((k) => access.keys.has(k));
      if (!granted) {
        return next(
          new AppError(
            403,
            'NO_PERMISSION',
            'You do not have permission for this store action.'
          )
        );
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
