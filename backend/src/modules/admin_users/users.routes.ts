/**
 * Admin users of a school with menu access, mounted at /api/v1/admin-users.
 *
 *   GET   /me                     my access (any admin)
 *   GET   /menu                   menus and sub-menus that can be given
 *   GET   /                       admin users of the school
 *   POST  /                       create an admin user (details + menus)
 *   PUT   /:id                    change details and menus
 *   PATCH /:id/status             active / inactive
 *   POST  /:id/reset-password     set a new password
 *   GET   /logs                   change log
 *
 * Rules: nobody changes their own menus or status; menus given cannot exceed
 * the giver's own; the school always keeps at least one active full-access admin.
 */
import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcrypt';
import { authenticateToken, invalidateUserStatusCache } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { feePool as pool, withTx, one, many, h, ok, me, badRequest, notFound, conflict, feeErrorHandler, AppError, Db } from '../fees/fee.lib';
import { BCRYPT_SALT_ROUNDS } from '../../config/security.constants';
import { MENU, MENU_KEYS } from './menu.catalog';
import { accessOf, clearAccessCache } from './access.guard';

const router = Router();
const IS_ADMIN = `EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.name = 'ADMIN')
  AND NOT EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.name = 'SUPER_ADMIN')`;
router.use(authenticateToken, requireRole(['ADMIN']) as any);

const uuid = z.string().uuid();
const detail = {
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  designation: z.string().trim().max(100).optional().default(''),
  mobile: z.string().trim().regex(/^[0-9]{10}$/, 'Mobile must be 10 digits').or(z.literal('')).optional().default(''),
  email: z.string().trim().email('Invalid email').max(255).or(z.literal('')).optional().default(''),
};
const access = {
  fullAccess: z.boolean(),
  menuAccess: z.array(z.string().max(120)).max(100).default([]),
};
const password = z.string().min(8, 'Password must be at least 8 characters').max(72);

async function log(db: Db, schoolId: string, userId: string | null, by: string, action: string, message: string) {
  await db.query('INSERT INTO admin_user_logs (school_id, user_id, action, message, changed_by) VALUES ($1,$2,$3,$4,$5)', [schoolId, userId, action, message, by]);
}

/** Menu keys a user may give: their own, or all with full access. Unknown keys are refused. */
async function checkGrant(giverId: string, fullAccess: boolean, keys: string[]) {
  const bad = keys.find((k) => !MENU_KEYS.has(k));
  if (bad) throw badRequest('BAD_MENU', `Unknown menu: ${bad}`);
  const a = await accessOf(giverId);
  if (!a.limited) return;
  if (fullAccess) throw new AppError(403, 'FORBIDDEN', 'Only a full-access admin can give full access');
  const extra = keys.find((k) => !a.keys.has(k));
  if (extra) throw new AppError(403, 'FORBIDDEN', 'You can give only the menus you have yourself');
}

/** Active admins with full access (no profile = full) other than `exceptId`. */
async function otherFullAdmins(db: Db, schoolId: string, exceptId: string) {
  const r = await one(db, `
    SELECT count(*)::int AS n FROM users u 
      LEFT JOIN admin_user_profiles p ON p.user_id = u.id
     WHERE u.school_id = $1 AND u.is_active AND u.id <> $2 AND ${IS_ADMIN} AND (p.user_id IS NULL OR p.full_access)`, [schoolId, exceptId]);
  return r.n as number;
}

async function target(db: Db, schoolId: string, id: string) {
  const t = await one(db, `
    SELECT u.id, u.identifier, u.email, u.phone, u.is_active, p.user_id AS has_profile, p.full_name, p.designation, p.full_access, p.menu_access
      FROM users u 
      LEFT JOIN admin_user_profiles p ON p.user_id = u.id
     WHERE u.id = $1 AND u.school_id = $2 AND ${IS_ADMIN}`, [id, schoolId]);
  if (!t) throw notFound('Admin user');
  return t;
}

async function uniqueLogin(db: Db, f: { username?: string; email?: string; mobile?: string }, exceptId: string | null) {
  if (f.username && await one(db, 'SELECT 1 FROM users WHERE lower(identifier) = lower($1) AND ($2::uuid IS NULL OR id <> $2)', [f.username, exceptId])) throw conflict('USERNAME_TAKEN', `Username ${f.username} is already in use`);
  if (f.email && await one(db, 'SELECT 1 FROM users WHERE lower(email) = lower($1) AND ($2::uuid IS NULL OR id <> $2)', [f.email, exceptId])) throw conflict('EMAIL_TAKEN', `Email ${f.email} is already used by another login`);
  if (f.mobile && await one(db, 'SELECT 1 FROM users WHERE phone = $1 AND ($2::uuid IS NULL OR id <> $2)', [f.mobile, exceptId])) throw conflict('MOBILE_TAKEN', `Mobile ${f.mobile} is already used by another login`);
}

const describe = (full: boolean, keys: string[]) => full ? 'full access' : `${keys.length} menu${keys.length === 1 ? '' : 's'}`;

// ---------------------------------------------------------------------------
router.get('/me', h(async (req, res) => {
  const u = me(req);
  const a = await accessOf(u.userId);
  ok(res, { fullAccess: !a.limited, menuAccess: [...a.keys], canManageUsers: !a.limited || a.keys.has('/settings/users') });
}));

router.get('/menu', h(async (req, res) => { me(req); ok(res, MENU); }));

router.get('/', h(async (req, res) => {
  const u = me(req);
  ok(res, (await many(pool, `
    SELECT u.id, u.identifier AS username, u.email, u.phone AS mobile, u.is_active, u.created_at,
           COALESCE(p.full_name, NULLIF(TRIM(CONCAT(sp.first_name, ' ', sp.last_name)), ''), u.identifier) AS full_name,
           p.designation, COALESCE(p.full_access, TRUE) AS full_access, COALESCE(p.menu_access, '[]'::jsonb) AS menu_access,
           (p.user_id IS NULL) AS legacy, p.updated_at
      FROM users u 
      LEFT JOIN admin_user_profiles p ON p.user_id = u.id LEFT JOIN staff_profiles sp ON sp.user_id = u.id
     WHERE u.school_id = $1 AND ${IS_ADMIN} ORDER BY u.is_active DESC, COALESCE(p.full_access, TRUE) DESC, full_name`, [u.schoolId]))
    .map((r) => ({ ...r, is_self: r.id === u.userId })));
}));

router.post('/', h(async (req, res) => {
  const u = me(req);
  const b = z.object({ ...detail, ...access, username: z.string().trim().min(3).max(60).regex(/^[A-Za-z0-9._@-]+$/, 'Username: letters, numbers and . _ @ - only'), password }).parse(req.body);
  const keys = [...new Set(b.fullAccess ? [] : b.menuAccess)];
  if (!b.fullAccess && !keys.length) throw badRequest('NO_MENUS', 'Choose at least one menu, or give full access');
  await checkGrant(u.userId, b.fullAccess, keys);
  const out = await withTx(async (c) => {
    await uniqueLogin(c, { username: b.username, email: b.email, mobile: b.mobile }, null);
    const hash = await bcrypt.hash(b.password, BCRYPT_SALT_ROUNDS);
    const nu = await one(c, `INSERT INTO users (school_id, identifier, email, phone, password_hash, is_active) VALUES ($1,$2,$3,$4,$5,TRUE) RETURNING id`,
      [u.schoolId, b.username, b.email || null, b.mobile || null, hash]);
    await c.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = 'ADMIN'`, [nu.id]);
    await c.query(`INSERT INTO admin_user_profiles (user_id, school_id, full_name, designation, full_access, menu_access, created_by, updated_by)
                   VALUES ($1,$2,$3,$4,$5,$6,$7,$7)`, [nu.id, u.schoolId, b.fullName, b.designation || null, b.fullAccess, JSON.stringify(keys), u.userId]);
    await log(c, u.schoolId, nu.id, u.userId, 'CREATE', `Created admin user ${b.fullName} (${b.username}) with ${describe(b.fullAccess, keys)}`);
    return { id: nu.id };
  });
  ok(res, out, 201);
}));

router.put('/:id', h(async (req, res) => {
  const u = me(req); const tid = uuid.parse(req.params.id);
  const b = z.object({ ...detail, ...access }).parse(req.body);
  const keys = [...new Set(b.fullAccess ? [] : b.menuAccess)];
  if (!b.fullAccess && !keys.length) throw badRequest('NO_MENUS', 'Choose at least one menu, or give full access');
  const out = await withTx(async (c) => {
    const t = await target(c, u.schoolId, tid);
    const was = { full: t.has_profile ? t.full_access : true, keys: (t.menu_access ?? []) as string[] };
    if (tid !== u.userId && was.full && (await accessOf(u.userId)).limited) throw new AppError(403, 'FORBIDDEN', 'Only a full-access admin can change a full-access admin');
    const accessChanged = was.full !== b.fullAccess || [...keys].sort().join() !== [...was.keys].sort().join();
    if (accessChanged) {
      if (tid === u.userId) throw badRequest('SELF', 'You cannot change your own menus. Ask another full-access admin');
      await checkGrant(u.userId, b.fullAccess, keys);
      if (!b.fullAccess && t.is_active && was.full && (await otherFullAdmins(c, u.schoolId, tid)) === 0) {
        throw badRequest('LAST_FULL_ADMIN', 'At least one active admin must keep full access');
      }
    }
    await uniqueLogin(c, { email: b.email, mobile: b.mobile }, tid);
    await c.query('UPDATE users SET email = $2, phone = $3, updated_at = now() WHERE id = $1', [tid, b.email || null, b.mobile || null]);
    await c.query(`
      INSERT INTO admin_user_profiles (user_id, school_id, full_name, designation, full_access, menu_access, created_by, updated_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$7)
      ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name, designation = EXCLUDED.designation, full_access = EXCLUDED.full_access,
        menu_access = EXCLUDED.menu_access, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [tid, u.schoolId, b.fullName, b.designation || null, b.fullAccess, JSON.stringify(keys), u.userId]);
    const parts: string[] = [];
    if (accessChanged) {
      const added = keys.filter((k) => !was.keys.includes(k)); const removed = was.keys.filter((k) => !keys.includes(k));
      const label = (k: string) => MENU.flatMap((g) => g.items).find((i) => i.key === k)?.label ?? k;
      if (was.full !== b.fullAccess) parts.push(b.fullAccess ? 'gave full access' : `limited to ${describe(false, keys)}`);
      else { if (added.length) parts.push(`added ${added.map(label).join(', ')}`); if (removed.length) parts.push(`removed ${removed.map(label).join(', ')}`); }
    }
    await log(c, u.schoolId, tid, u.userId, accessChanged ? 'ACCESS' : 'EDIT', `Updated ${b.fullName} (${t.identifier})${parts.length ? ': ' + parts.join('; ') : ': details'}`);
    return { id: tid };
  });
  clearAccessCache(tid);
  ok(res, out);
}));

router.patch('/:id/status', h(async (req, res) => {
  const u = me(req); const tid = uuid.parse(req.params.id);
  const b = z.object({ isActive: z.boolean() }).parse(req.body);
  if (tid === u.userId) throw badRequest('SELF', 'You cannot change your own status');
  await withTx(async (c) => {
    const t = await target(c, u.schoolId, tid);
    if (t.is_active === b.isActive) return;
    const full = t.has_profile ? t.full_access : true;
    const giver = await accessOf(u.userId);
    if (giver.limited && full) throw new AppError(403, 'FORBIDDEN', 'Only a full-access admin can change a full-access admin');
    if (!b.isActive && full && (await otherFullAdmins(c, u.schoolId, tid)) === 0) throw badRequest('LAST_FULL_ADMIN', 'At least one active admin must keep full access');
    await c.query(
      'UPDATE users SET is_active = $2, token_version = CASE WHEN $2 IS FALSE THEN COALESCE(token_version, 1) + 1 ELSE token_version END, updated_at = now() WHERE id = $1',
      [tid, b.isActive]
    );
    await log(c, u.schoolId, tid, u.userId, b.isActive ? 'ACTIVATE' : 'DEACTIVATE', `${b.isActive ? 'Activated' : 'Deactivated'} ${t.full_name ?? t.identifier} (${t.identifier})`);
  });
  invalidateUserStatusCache(tid);
  ok(res, { id: tid, isActive: b.isActive });
}));

router.post('/:id/reset-password', h(async (req, res) => {
  const u = me(req); const tid = uuid.parse(req.params.id);
  const b = z.object({ password }).parse(req.body);
  await withTx(async (c) => {
    const t = await target(c, u.schoolId, tid);
    const giver = await accessOf(u.userId);
    if (giver.limited && (t.has_profile ? t.full_access : true)) throw new AppError(403, 'FORBIDDEN', 'Only a full-access admin can reset a full-access admin\'s password');
    await c.query(
      'UPDATE users SET password_hash = $2, token_version = COALESCE(token_version, 1) + 1, updated_at = now() WHERE id = $1',
      [tid, await bcrypt.hash(b.password, BCRYPT_SALT_ROUNDS)]
    );
    await log(c, u.schoolId, tid, u.userId, 'PASSWORD', `Reset the password of ${t.full_name ?? t.identifier} (${t.identifier})`);
  });
  invalidateUserStatusCache(tid);
  ok(res, { id: tid });
}));

router.get('/logs', h(async (req, res) => {
  const u = me(req);
  ok(res, await many(pool, `
    SELECT l.id, l.action, l.message, l.changed_at, COALESCE(p.full_name, fu.full_name, 'System') AS changed_by_name
      FROM admin_user_logs l LEFT JOIN admin_user_profiles p ON p.user_id = l.changed_by LEFT JOIN v_fee_users fu ON fu.id = l.changed_by
     WHERE l.school_id = $1 ORDER BY l.changed_at DESC, l.id DESC LIMIT 300`, [u.schoolId]));
}));

router.use(feeErrorHandler);
export default router;
