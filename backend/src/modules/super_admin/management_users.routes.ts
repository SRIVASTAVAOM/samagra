/**
 * Management users of a school, managed only by the Super Admin.
 * Mounted inside the Super Admin router at /api/v1/super-admin/schools/:schoolId/management,
 * so the SUPER_ADMIN check of that router applies.
 *
 *   GET   /                      management users of the school, with recent log
 *   POST  /                      create one (name, designation, login id, password)
 *   PUT   /:id                   change name / designation / email / mobile
 *   PATCH /:id/status            active / inactive (inactive logs the user out at once)
 *   POST  /:id/reset-password    set a new password (logs the user out at once)
 *
 * Every change is written to management_activity_logs.
 */
import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcrypt';
import { invalidateUserStatusCache } from '../../middlewares/auth.middleware';
import { feePool as pool, withTx, one, many, h, ok, badRequest, notFound, conflict, feeErrorHandler, AppError, Db } from '../fees/fee.lib';
import { BCRYPT_SALT_ROUNDS } from '../../config/security.constants';
import type { AuthenticatedRequest } from '../../types/auth.types';

const router = Router({ mergeParams: true });

const uuid = z.string().uuid();
const password = z.string().min(8, 'Password must be at least 8 characters').max(72);
const detail = {
  fullName: z.string().trim().min(2, 'Name is required').max(150),
  designation: z.string().trim().max(100).optional().default(''),
  mobile: z.string().trim().regex(/^[0-9]{10}$/, 'Mobile must be 10 digits').or(z.literal('')).optional().default(''),
  email: z.string().trim().email('Invalid email').max(255).or(z.literal('')).optional().default(''),
};

type Actor = { userId: string; identifier: string };
function actor(req: AuthenticatedRequest): Actor {
  const u = req.user;
  if (!u) throw new AppError(401, 'UNAUTHORIZED', 'Please sign in');
  return { userId: u.userId, identifier: u.identifier ?? '' };
}

async function school(db: Db, id: string) {
  const s = await one(db, 'SELECT id, name FROM schools WHERE id = $1', [id]);
  if (!s) throw notFound('School not found');
  return s as { id: string; name: string };
}

async function target(db: Db, schoolId: string, id: string) {
  const t = await one(db, `
    SELECT u.id, u.identifier, u.is_active, mp.full_name, mp.designation
      FROM users u JOIN management_profiles mp ON mp.user_id = u.id
     WHERE u.id = $1 AND mp.school_id = $2`, [id, schoolId]);
  if (!t) throw notFound('Management user not found');
  return t as { id: string; identifier: string; is_active: boolean; full_name: string; designation: string | null };
}

async function uniqueLogin(db: Db, f: { username?: string; email?: string; mobile?: string }, exceptId: string | null) {
  if (f.username && await one(db, 'SELECT 1 FROM users WHERE lower(identifier) = lower($1) AND ($2::uuid IS NULL OR id <> $2)', [f.username, exceptId])) throw conflict('USERNAME_TAKEN', `Login ID ${f.username} is already in use`);
  if (f.email && await one(db, 'SELECT 1 FROM users WHERE lower(email) = lower($1) AND ($2::uuid IS NULL OR id <> $2)', [f.email, exceptId])) throw conflict('EMAIL_TAKEN', `Email ${f.email} is already used by another login`);
  if (f.mobile && await one(db, 'SELECT 1 FROM users WHERE phone = $1 AND ($2::uuid IS NULL OR id <> $2)', [f.mobile, exceptId])) throw conflict('MOBILE_TAKEN', `Mobile ${f.mobile} is already used by another login`);
}

async function log(db: Db, a: Actor, schoolId: string, action: 'CREATE' | 'UPDATE' | 'ACTIVE' | 'INACTIVE' | 'PASSWORD_RESET',
  t: { id: string; name: string; identifier: string }, reason?: string | null, details?: unknown) {
  await db.query(`
    INSERT INTO management_activity_logs
      (school_id, user_id, user_identifier, user_name, user_role, action, target_type, target_user_id, target_name, target_ref, reason, details)
    VALUES ($1, $2, $3, $3, 'SUPER_ADMIN', $4, 'MANAGEMENT', $5, $6, $7, $8, $9)`,
  [schoolId, a.userId, a.identifier || 'super-admin', action, t.id, t.name, t.identifier, reason || null, details ? JSON.stringify(details) : null]);
}

// ---------------------------------------------------------------------------
router.get('/', h(async (req, res) => {
  const schoolId = uuid.parse(req.params.schoolId);
  const s = await school(pool, schoolId);
  const users = await many(pool, `
    SELECT u.id, u.identifier, u.email, u.phone, u.is_active, mp.full_name, mp.designation, mp.created_at, mp.updated_at
      FROM management_profiles mp JOIN users u ON u.id = mp.user_id
     WHERE mp.school_id = $1
     ORDER BY u.is_active DESC, mp.full_name`, [schoolId]);
  const logs = await many(pool, `
    SELECT id, user_name, user_identifier, user_role, action, target_name, target_ref, reason, created_at
      FROM management_activity_logs
     WHERE school_id = $1 AND target_type = 'MANAGEMENT'
     ORDER BY created_at DESC LIMIT 50`, [schoolId]);
  ok(res, { school: s, users, logs });
}));

router.post('/', h(async (req, res) => {
  const a = actor(req as AuthenticatedRequest);
  const schoolId = uuid.parse(req.params.schoolId);
  const b = z.object({
    ...detail,
    username: z.string().trim().min(3).max(60).regex(/^[A-Za-z0-9._@-]+$/, 'Login ID: letters, numbers and . _ @ - only'),
    password,
  }).parse(req.body);
  const out = await withTx(async (c) => {
    await school(c, schoolId);
    await uniqueLogin(c, { username: b.username, email: b.email, mobile: b.mobile }, null);
    const hash = await bcrypt.hash(b.password, BCRYPT_SALT_ROUNDS);
    const nu = await one(c, `INSERT INTO users (school_id, identifier, email, phone, password_hash, is_active) VALUES ($1,$2,$3,$4,$5,TRUE) RETURNING id`,
      [schoolId, b.username, b.email || null, b.mobile || null, hash]);
    const role = await one(c, `INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = 'MANAGEMENT' RETURNING role_id`, [nu.id]);
    if (!role) throw badRequest('ROLE_MISSING', 'MANAGEMENT role is missing. Run migration 055_management_role.sql first');
    await c.query(`INSERT INTO management_profiles (user_id, school_id, full_name, designation, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$5)`,
      [nu.id, schoolId, b.fullName, b.designation || null, a.userId]);
    await log(c, a, schoolId, 'CREATE', { id: nu.id, name: b.fullName, identifier: b.username }, null, { designation: b.designation || null });
    return { id: nu.id };
  });
  ok(res, out, 201);
}));

router.put('/:id', h(async (req, res) => {
  const a = actor(req as AuthenticatedRequest);
  const schoolId = uuid.parse(req.params.schoolId);
  const tid = uuid.parse(req.params.id);
  const b = z.object(detail).parse(req.body);
  await withTx(async (c) => {
    const t = await target(c, schoolId, tid);
    await uniqueLogin(c, { email: b.email, mobile: b.mobile }, tid);
    await c.query('UPDATE users SET email = $2, phone = $3, updated_at = now() WHERE id = $1', [tid, b.email || null, b.mobile || null]);
    await c.query('UPDATE management_profiles SET full_name = $2, designation = $3, updated_by = $4, updated_at = now() WHERE user_id = $1',
      [tid, b.fullName, b.designation || null, a.userId]);
    await log(c, a, schoolId, 'UPDATE', { id: tid, name: b.fullName, identifier: t.identifier }, null,
      { old: { name: t.full_name, designation: t.designation }, new: { name: b.fullName, designation: b.designation || null } });
  });
  ok(res, { id: tid });
}));

router.patch('/:id/status', h(async (req, res) => {
  const a = actor(req as AuthenticatedRequest);
  const schoolId = uuid.parse(req.params.schoolId);
  const tid = uuid.parse(req.params.id);
  const b = z.object({ isActive: z.boolean(), reason: z.string().trim().max(500).optional() }).parse(req.body);
  await withTx(async (c) => {
    const t = await target(c, schoolId, tid);
    if (t.is_active === b.isActive) return;
    await c.query(
      'UPDATE users SET is_active = $2, token_version = CASE WHEN $2 IS FALSE THEN COALESCE(token_version, 1) + 1 ELSE token_version END, updated_at = now() WHERE id = $1',
      [tid, b.isActive]);
    await log(c, a, schoolId, b.isActive ? 'ACTIVE' : 'INACTIVE', { id: tid, name: t.full_name, identifier: t.identifier }, b.reason);
  });
  invalidateUserStatusCache(tid);
  ok(res, { id: tid, isActive: b.isActive });
}));

router.post('/:id/reset-password', h(async (req, res) => {
  const a = actor(req as AuthenticatedRequest);
  const schoolId = uuid.parse(req.params.schoolId);
  const tid = uuid.parse(req.params.id);
  const b = z.object({ password }).parse(req.body);
  await withTx(async (c) => {
    const t = await target(c, schoolId, tid);
    await c.query('UPDATE users SET password_hash = $2, token_version = COALESCE(token_version, 1) + 1, updated_at = now() WHERE id = $1',
      [tid, await bcrypt.hash(b.password, BCRYPT_SALT_ROUNDS)]);
    await log(c, a, schoolId, 'PASSWORD_RESET', { id: tid, name: t.full_name, identifier: t.identifier });
  });
  invalidateUserStatusCache(tid);
  ok(res, { id: tid });
}));

router.use(feeErrorHandler);

export default router;
