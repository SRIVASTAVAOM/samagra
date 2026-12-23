/**
 * Shared helpers of the Management module (/api/v1/management).
 * A MANAGEMENT user belongs to one school, mostly views, and may only make a
 * student, staff member or admin ID inactive / active. Every such change is
 * written to management_activity_logs.
 */
import { z } from 'zod';
import { one, many, AppError, notFound, Db, isoDate } from '../fees/fee.lib';
import type { AuthenticatedRequest } from '../../types/auth.types';

export const uuid = z.string().uuid();
export const date = z.string().regex(isoDate, 'Use YYYY-MM-DD').refine((v) => {
  const d = new Date(`${v}T00:00:00.000Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}, 'Use a valid calendar date');

export interface MgUser { userId: string; schoolId: string; identifier: string }

export function mgUser(req: AuthenticatedRequest): MgUser {
  const u = req.user;
  if (!u) throw new AppError(401, 'UNAUTHORIZED', 'Please sign in');
  if (!u.schoolId) throw new AppError(403, 'FORBIDDEN', 'No school is linked to this account');
  return { userId: u.userId, schoolId: u.schoolId, identifier: u.identifier ?? '' };
}

export interface Session { id: string; label: string; start_date: string; end_date: string | null; is_current: boolean }

/** All sessions of the school, newest first. */
export async function sessionsOf(db: Db, schoolId: string): Promise<Session[]> {
  return many<Session>(db, `
    SELECT id, label, start_date::text AS start_date, end_date::text AS end_date, COALESCE(is_current, FALSE) AS is_current
      FROM academic_years WHERE school_id = $1
     ORDER BY start_date DESC NULLS LAST`, [schoolId]);
}

/** The asked session (must belong to the school), else the current one, else the latest. */
export async function pickSession(db: Db, schoolId: string, sessionId?: string | null): Promise<Session> {
  const all = await sessionsOf(db, schoolId);
  const s = sessionId ? all.find((x) => x.id === sessionId) : (all.find((x) => x.is_current) ?? all[0]);
  if (!s) throw notFound(sessionId ? 'Session' : 'Academic session');
  return s;
}

export type TargetType = 'STUDENT' | 'STAFF' | 'ADMIN';

export async function logAction(db: Db, u: MgUser, e: {
  action: 'ACTIVE' | 'INACTIVE'; targetType: TargetType; targetUserId: string | null;
  targetName: string | null; targetRef: string | null; reason?: string | null; details?: unknown;
}) {
  await db.query(`
    INSERT INTO management_activity_logs
      (school_id, user_id, user_identifier, user_name, user_role, action, target_type, target_user_id, target_name, target_ref, reason, details)
    SELECT $1, $2, COALESCE(us.identifier, $3), COALESCE(mp.full_name, us.identifier, $3), 'MANAGEMENT', $4, $5, $6, $7, $8, $9, $10
      FROM (SELECT 1) x
      LEFT JOIN users us ON us.id = $2
      LEFT JOIN management_profiles mp ON mp.user_id = $2`,
  [u.schoolId, u.userId, u.identifier, e.action, e.targetType, e.targetUserId, e.targetName, e.targetRef,
    e.reason?.trim() || null, e.details ? JSON.stringify(e.details) : null]);
}

/** SQL: is user `col` a school admin (ADMIN role, not SUPER_ADMIN)? */
export const IS_ADMIN_SQL = (col: string) => `(
  EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ${col} AND r.name = 'ADMIN')
  AND NOT EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ${col} AND r.name = 'SUPER_ADMIN'))`;

/** Active school admins other than `exceptUserId`. */
export async function otherActiveAdmins(db: Db, schoolId: string, exceptUserId: string): Promise<number> {
  const r = await one<{ n: number }>(db, `
    SELECT count(*)::int AS n FROM users u
     WHERE u.school_id = $1 AND u.id <> $2 AND COALESCE(u.is_active, TRUE) AND ${IS_ADMIN_SQL('u.id')}`, [schoolId, exceptUserId]);
  return r?.n ?? 0;
}

/**
 * Turning off the last active admin is allowed only after the user confirms the warning:
 * without confirmLastAdmin the API answers 409 LAST_ADMIN and the app shows a popup.
 */
export async function checkLastAdmin(db: Db, schoolId: string, userId: string, confirmed: boolean | undefined) {
  if (confirmed) return;
  const isAdmin = await one(db, `SELECT 1 FROM users u WHERE u.id = $1 AND ${IS_ADMIN_SQL('u.id')}`, [userId]);
  if (!isAdmin) return;
  if ((await otherActiveAdmins(db, schoolId, userId)) === 0) {
    throw new AppError(409, 'LAST_ADMIN',
      'Iske baad aapke school mein koi active admin nahi bachega. School ka kaam (fees, students, settings) koi admin nahi chala payega jab tak kisi admin ko wapas active na kiya jaye.');
  }
}

export const statusBody = z.object({
  isActive: z.boolean(),
  reason: z.string().trim().max(500).optional(),
  confirmLastAdmin: z.boolean().optional(),
});
