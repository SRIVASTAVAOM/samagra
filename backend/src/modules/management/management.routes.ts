/**
 * Management login API, mounted at /api/v1/management. Only the MANAGEMENT role.
 * None of the ADMIN APIs accept this role; everything management sees comes from here.
 *
 * View:
 *   GET   /me                         profile, school, sessions, whether fees is on
 *   GET   /dashboard?sessionId        overview: students, staff, admins, fees
 *   GET   /classes?sessionId          classes of the session (for filters)
 *   GET   /fees/collection?from&to    day-wise collection with modes
 *   GET   /fees/dues?sessionId&asOfDate        class-wise net / paid / balance / overdue
 *   GET   /fees/defaulters?sessionId&classId&asOfDate   students with overdue fees
 *   GET   /students?sessionId&status&classId&search&page   ALL | ACTIVE | NEW | TC | LEFT | INACTIVE
 *   GET   /students/summary?sessionId  class-wise strength
 *   GET   /staff?status&search         ALL | ACTIVE | INACTIVE
 *   GET   /admins                      school admin IDs
 *   GET   /logs?targetType&limit       management activity log
 * Change (the only edits management can make):
 *   PATCH /students/:id/status   { isActive, reason? }
 *   PATCH /staff/:id/status      { isActive, reason?, confirmLastAdmin? }
 *   PATCH /admins/:id/status     { isActive, reason?, confirmLastAdmin? }
 *
 * Inactive = the same as the admin's own inactive: profile and login turned off,
 * the user is logged out at once. Fee figures come from the fee office views
 * (v_student_balance, v_due_status), the same as the fee reports.
 */
import { Router } from 'express';
import { z } from 'zod';
import { authenticateToken, invalidateUserStatusCache } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { feePool as pool, withTx, one, many, h, ok, notFound, feeErrorHandler, today, CLASS_ORDER, AppError } from '../fees/fee.lib';
import { isModuleEnabled } from '../../config/modules.registry';
import { clearAccessCache } from '../admin_users/access.guard';
import type { AuthenticatedRequest } from '../../types/auth.types';
import {
  uuid, date, mgUser, sessionsOf, pickSession, logAction, IS_ADMIN_SQL, checkLastAdmin, statusBody,
} from './management.lib';

const router = Router();
router.use(authenticateToken as any, requireRole(['MANAGEMENT']) as any);

const feesOn = (req: AuthenticatedRequest) => isModuleEnabled(req.schoolEnabledModules, 'fees');
const feesOff = () => new AppError(403, 'MODULE_DISABLED', 'Fees module is off for this school');
const sessionQ = z.object({ sessionId: uuid.optional() });
const STUDENT_ACTIVE = `(COALESCE(sp.is_active, TRUE) AND COALESCE(u.is_active, TRUE))`;

// ---------------------------------------------------------------------------
router.get('/me', h(async (req, res) => {
  const u = mgUser(req);
  const profile = await one(pool, `
    SELECT u.identifier, mp.full_name, mp.designation, s.name AS school_name, s.code AS school_code
      FROM users u LEFT JOIN management_profiles mp ON mp.user_id = u.id JOIN schools s ON s.id = u.school_id
     WHERE u.id = $1`, [u.userId]);
  ok(res, { ...profile, sessions: await sessionsOf(pool, u.schoolId), feesEnabled: feesOn(req) });
}));

router.get('/classes', h(async (req, res) => {
  const u = mgUser(req);
  const s = await pickSession(pool, u.schoolId, sessionQ.parse(req.query).sessionId);
  ok(res, await many(pool, `
    SELECT DISTINCT c.id, c.name, c.sort_order FROM fee_enrollments e JOIN classes c ON c.id = e.class_id
     WHERE e.school_id = $1 AND e.session_id = $2 ORDER BY ${CLASS_ORDER}`, [u.schoolId, s.id]));
}));

// ---------------------------------------------------------------------------
async function studentCounts(schoolId: string, sessionId: string) {
  return one(pool, `
    SELECT count(*)::int AS enrolled,
           count(*) FILTER (WHERE e.exit_status IS NULL AND ${STUDENT_ACTIVE})::int AS strength,
           count(*) FILTER (WHERE e.is_new_admission AND e.exit_status IS NULL AND ${STUDENT_ACTIVE})::int AS new_admissions,
           count(*) FILTER (WHERE e.exit_status = 'TC')::int AS tc,
           count(*) FILTER (WHERE e.exit_status IN ('LEFT', 'PASSED_OUT'))::int AS left_count,
           count(*) FILTER (WHERE e.exit_status IS NULL AND NOT ${STUDENT_ACTIVE})::int AS inactive
      FROM fee_enrollments e JOIN student_profiles sp ON sp.id = e.student_id JOIN users u ON u.id = sp.user_id
     WHERE e.school_id = $1 AND e.session_id = $2`, [schoolId, sessionId]);
}

async function staffCounts(schoolId: string) {
  return one(pool, `
    SELECT count(*) FILTER (WHERE COALESCE(s.is_active, TRUE) AND COALESCE(u.is_active, TRUE))::int AS active,
           count(*) FILTER (WHERE NOT (COALESCE(s.is_active, TRUE) AND COALESCE(u.is_active, TRUE)))::int AS inactive
      FROM staff_profiles s JOIN users u ON u.id = s.user_id
     WHERE u.school_id = $1`, [schoolId]);
}

async function feeOverview(schoolId: string, sessionId: string) {
  const t = today();
  const [day, month, session, overdue] = await Promise.all([
    one(pool, `SELECT COALESCE(SUM(total_amount),0)::float AS amount, count(*)::int AS receipts FROM receipts
                WHERE school_id = $1 AND status = 'ACTIVE' AND receipt_date = $2`, [schoolId, t]),
    one(pool, `SELECT COALESCE(SUM(total_amount),0)::float AS amount, count(*)::int AS receipts FROM receipts
                WHERE school_id = $1 AND status = 'ACTIVE' AND date_trunc('month', receipt_date) = date_trunc('month', $2::date)`, [schoolId, t]),
    one(pool, `SELECT COALESCE(SUM(net),0)::float AS net, COALESCE(SUM(paid),0)::float AS paid, COALESCE(SUM(balance),0)::float AS balance
                 FROM v_student_balance WHERE school_id = $1 AND session_id = $2`, [schoolId, sessionId]),
    one(pool, `SELECT COALESCE(SUM(balance),0)::float AS amount, count(DISTINCT student_id)::int AS students FROM v_due_status
                WHERE school_id = $1 AND collect_session_id = $2 AND due_date <= $3 AND balance > 0`, [schoolId, sessionId, t]),
  ]);
  return { today: day, month, session, overdue, asOf: t };
}

router.get('/dashboard', h(async (req, res) => {
  const u = mgUser(req);
  const s = await pickSession(pool, u.schoolId, sessionQ.parse(req.query).sessionId);
  const [students, staff, admins] = await Promise.all([
    studentCounts(u.schoolId, s.id),
    staffCounts(u.schoolId),
    one(pool, `SELECT count(*) FILTER (WHERE COALESCE(u.is_active, TRUE))::int AS active, count(*) FILTER (WHERE NOT COALESCE(u.is_active, TRUE))::int AS inactive
                 FROM users u WHERE u.school_id = $1 AND ${IS_ADMIN_SQL('u.id')}`, [u.schoolId]),
  ]);
  ok(res, { session: s, students, staff, admins, fees: feesOn(req) ? await feeOverview(u.schoolId, s.id) : null });
}));

// ---------------------------------------------------------------------------
router.get('/fees/collection', h(async (req, res) => {
  const u = mgUser(req);
  if (!feesOn(req)) throw feesOff();
  const q = z.object({ from: date.default(() => today()), to: date.default(() => today()) })
    .refine((x) => x.from <= x.to, { path: ['to'], message: 'End date must be on or after start date' }).parse(req.query);
  const days = await many(pool, `
    SELECT r.receipt_date::text AS date, count(DISTINCT r.id)::int AS receipts,
           COALESCE(SUM(p.amount) FILTER (WHERE p.mode = 'CASH'), 0)::float AS cash,
           COALESCE(SUM(p.amount) FILTER (WHERE p.mode IN ('CHEQUE','DD')), 0)::float AS cheque_dd,
           COALESCE(SUM(p.amount) FILTER (WHERE p.mode IN ('UPI','CARD','NEFT')), 0)::float AS upi_card_neft,
           COALESCE(SUM(p.amount) FILTER (WHERE p.mode = 'ONLINE'), 0)::float AS online,
           COALESCE(SUM(p.amount), 0)::float AS total
      FROM receipts r JOIN receipt_payments p ON p.receipt_id = r.id
     WHERE r.school_id = $1 AND r.status = 'ACTIVE' AND r.receipt_date BETWEEN $2 AND $3
     GROUP BY r.receipt_date ORDER BY r.receipt_date DESC`, [u.schoolId, q.from, q.to]);
  const total = await one(pool, `
    SELECT COALESCE(SUM(total_amount),0)::float AS total, COALESCE(SUM(fine_amount),0)::float AS fine, count(*)::int AS receipts
      FROM receipts WHERE school_id = $1 AND status = 'ACTIVE' AND receipt_date BETWEEN $2 AND $3`, [u.schoolId, q.from, q.to]);
  const classes = await many(pool, `
    SELECT c.name AS class, count(DISTINCT r.id)::int AS receipts, COALESCE(SUM(r.total_amount),0)::float AS total
      FROM receipts r JOIN fee_enrollments e ON e.id = r.enrollment_id JOIN classes c ON c.id = e.class_id
     WHERE r.school_id = $1 AND r.status = 'ACTIVE' AND r.receipt_date BETWEEN $2 AND $3
     GROUP BY c.id, c.name, c.sort_order ORDER BY ${CLASS_ORDER}`, [u.schoolId, q.from, q.to]);
  ok(res, { from: q.from, to: q.to, total, days, classes });
}));

router.get('/fees/dues', h(async (req, res) => {
  const u = mgUser(req);
  if (!feesOn(req)) throw feesOff();
  const q = sessionQ.extend({ asOfDate: date.default(() => today()) }).parse(req.query);
  const s = await pickSession(pool, u.schoolId, q.sessionId);
  const classes = await many(pool, `
    WITH bal AS (
      SELECT b.class_id, count(DISTINCT b.enrollment_id)::int AS students,
             SUM(b.net)::float AS net, SUM(b.paid)::float AS paid, SUM(b.balance)::float AS balance
        FROM v_student_balance b WHERE b.school_id = $1 AND b.session_id = $2 GROUP BY b.class_id),
    od AS (
      SELECT v.collect_class_id AS class_id, SUM(v.balance)::float AS overdue, count(DISTINCT v.student_id)::int AS defaulters
        FROM v_due_status v
       WHERE v.school_id = $1 AND v.collect_session_id = $2 AND v.due_date <= $3 AND v.balance > 0
       GROUP BY v.collect_class_id)
    SELECT c.id AS class_id, c.name AS class, COALESCE(bal.students, 0) AS students,
           COALESCE(bal.net, 0) AS net, COALESCE(bal.paid, 0) AS paid, COALESCE(bal.balance, 0) AS balance,
           COALESCE(od.overdue, 0) AS overdue, COALESCE(od.defaulters, 0) AS defaulters,
           ROUND((100 * COALESCE(bal.paid, 0) / NULLIF(bal.net, 0))::numeric, 1)::float AS paid_percent
      FROM classes c LEFT JOIN bal ON bal.class_id = c.id LEFT JOIN od ON od.class_id = c.id
     WHERE bal.class_id IS NOT NULL OR od.class_id IS NOT NULL
     ORDER BY ${CLASS_ORDER}`, [u.schoolId, s.id, q.asOfDate]);
  const sum = (k: 'students' | 'net' | 'paid' | 'balance' | 'overdue' | 'defaulters') =>
    classes.reduce((a, r) => a + Number(r[k] || 0), 0);
  ok(res, {
    session: s, asOfDate: q.asOfDate, classes,
    total: { students: sum('students'), net: sum('net'), paid: sum('paid'), balance: sum('balance'), overdue: sum('overdue'), defaulters: sum('defaulters') },
  });
}));

router.get('/fees/defaulters', h(async (req, res) => {
  const u = mgUser(req);
  if (!feesOn(req)) throw feesOff();
  const q = sessionQ.extend({ classId: uuid.optional(), asOfDate: date.default(() => today()) }).parse(req.query);
  const s = await pickSession(pool, u.schoolId, q.sessionId);
  ok(res, { session: s, asOfDate: q.asOfDate, rows: await many(pool, `
    SELECT st.adm_no, st.name, st.father_name, st.phone, c.name AS class, sec.name AS section,
           SUM(v.balance)::float AS overdue,
           string_agg(DISTINCT v.period_code, ',') FILTER (WHERE v.balance > 0) AS pending_months,
           MIN(v.due_date)::text AS oldest_due
      FROM v_due_status v JOIN v_fee_students st ON st.id = v.student_id JOIN fee_enrollments e ON e.id = v.collect_enrollment_id
      JOIN classes c ON c.id = v.collect_class_id LEFT JOIN sections sec ON sec.id = e.section_id
     WHERE v.school_id = $1 AND v.collect_session_id = $2 AND ($3::uuid IS NULL OR v.collect_class_id = $3)
       AND v.due_date <= $4 AND v.balance > 0
     GROUP BY e.id, st.adm_no, st.name, st.father_name, st.phone, c.id, c.name, c.sort_order, sec.name
     ORDER BY ${CLASS_ORDER}, sec.name, overdue DESC
     LIMIT 1000`, [u.schoolId, s.id, q.classId ?? null, q.asOfDate]) });
}));

// ---------------------------------------------------------------------------
router.get('/students/summary', h(async (req, res) => {
  const u = mgUser(req);
  const s = await pickSession(pool, u.schoolId, sessionQ.parse(req.query).sessionId);
  const classes = await many(pool, `
    SELECT c.id AS class_id, c.name AS class,
           count(*) FILTER (WHERE e.exit_status IS NULL AND ${STUDENT_ACTIVE})::int AS strength,
           count(*) FILTER (WHERE e.exit_status IS NULL AND ${STUDENT_ACTIVE} AND lower(COALESCE(sp.gender, '')) IN ('male', 'm', 'boy'))::int AS boys,
           count(*) FILTER (WHERE e.exit_status IS NULL AND ${STUDENT_ACTIVE} AND lower(COALESCE(sp.gender, '')) IN ('female', 'f', 'girl'))::int AS girls,
           count(*) FILTER (WHERE e.is_new_admission AND e.exit_status IS NULL AND ${STUDENT_ACTIVE})::int AS new_admissions,
           count(*) FILTER (WHERE e.exit_status = 'TC')::int AS tc,
           count(*) FILTER (WHERE e.exit_status IS NULL AND NOT ${STUDENT_ACTIVE})::int AS inactive
      FROM fee_enrollments e JOIN student_profiles sp ON sp.id = e.student_id JOIN users u ON u.id = sp.user_id
      JOIN classes c ON c.id = e.class_id
     WHERE e.school_id = $1 AND e.session_id = $2
     GROUP BY c.id, c.name, c.sort_order ORDER BY ${CLASS_ORDER}`, [u.schoolId, s.id]);
  ok(res, { session: s, totals: await studentCounts(u.schoolId, s.id), classes });
}));

router.get('/students', h(async (req, res) => {
  const u = mgUser(req);
  const q = sessionQ.extend({
    status: z.enum(['ALL', 'ACTIVE', 'NEW', 'TC', 'LEFT', 'INACTIVE']).default('ACTIVE'),
    classId: uuid.optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(10).max(200).default(50),
  }).parse(req.query);
  const s = await pickSession(pool, u.schoolId, q.sessionId);
  const statusSql: Record<typeof q.status, string> = {
    ALL: 'TRUE',
    ACTIVE: `e.exit_status IS NULL AND ${STUDENT_ACTIVE}`,
    NEW: `e.is_new_admission AND e.exit_status IS NULL AND ${STUDENT_ACTIVE}`,
    TC: `e.exit_status = 'TC'`,
    LEFT: `e.exit_status IN ('LEFT', 'PASSED_OUT')`,
    INACTIVE: `e.exit_status IS NULL AND NOT ${STUDENT_ACTIVE}`,
  };
  const where = `e.school_id = $1 AND e.session_id = $2 AND (${statusSql[q.status]})
    AND ($3::uuid IS NULL OR e.class_id = $3)
    AND ($4::text IS NULL OR st.name ILIKE '%' || $4 || '%' OR st.adm_no ILIKE '%' || $4 || '%' OR COALESCE(st.father_name, '') ILIKE '%' || $4 || '%')`;
  const from = `FROM fee_enrollments e JOIN student_profiles sp ON sp.id = e.student_id JOIN users u ON u.id = sp.user_id
    JOIN v_fee_students st ON st.id = sp.id JOIN classes c ON c.id = e.class_id LEFT JOIN sections sec ON sec.id = e.section_id`;
  const params = [u.schoolId, s.id, q.classId ?? null, q.search || null];
  const total = await one<{ n: number }>(pool, `SELECT count(*)::int AS n ${from} WHERE ${where}`, params);
  const rows = await many(pool, `
    SELECT sp.id, st.adm_no, st.name, st.father_name, st.phone, c.name AS class, sec.name AS section,
           sp.admission_date::text AS admission_date, e.is_new_admission, e.exit_status, e.exit_date::text AS exit_date,
           ${STUDENT_ACTIVE} AS is_active
      ${from} WHERE ${where}
     ORDER BY ${CLASS_ORDER}, sec.name, st.name
     LIMIT $5 OFFSET $6`, [...params, q.pageSize, (q.page - 1) * q.pageSize]);
  ok(res, { session: s, total: total?.n ?? 0, page: q.page, pageSize: q.pageSize, rows });
}));

router.patch('/students/:id/status', h(async (req, res) => {
  const u = mgUser(req);
  const sid = uuid.parse(req.params.id);
  const b = statusBody.parse(req.body);
  let userId = '';
  await withTx(async (c) => {
    const t = await one(c, `
      SELECT sp.id, sp.user_id, sp.admission_number, TRIM(CONCAT(sp.first_name, ' ', sp.last_name)) AS name, ${STUDENT_ACTIVE} AS is_active
        FROM student_profiles sp JOIN users u ON u.id = sp.user_id
       WHERE sp.id = $1 AND u.school_id = $2 FOR UPDATE OF sp`, [sid, u.schoolId]);
    if (!t) throw notFound('Student');
    userId = t.user_id;
    if (t.is_active === b.isActive) return;
    await c.query('UPDATE student_profiles SET is_active = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [b.isActive, sid]);
    await c.query(`UPDATE users SET is_active = $1,
                     token_version = CASE WHEN $1 IS FALSE THEN COALESCE(token_version, 1) + 1 ELSE token_version END,
                     updated_at = CURRENT_TIMESTAMP
                   WHERE id = $2 AND school_id = $3`, [b.isActive, t.user_id, u.schoolId]);
    await logAction(c, u, { action: b.isActive ? 'ACTIVE' : 'INACTIVE', targetType: 'STUDENT', targetUserId: t.user_id,
      targetName: t.name, targetRef: t.admission_number, reason: b.reason });
  });
  if (userId) invalidateUserStatusCache(userId);
  ok(res, { id: sid, isActive: b.isActive });
}));

// ---------------------------------------------------------------------------
const STAFF_ACTIVE = `(COALESCE(s.is_active, TRUE) AND COALESCE(u.is_active, TRUE))`;

router.get('/staff', h(async (req, res) => {
  const u = mgUser(req);
  const q = z.object({
    status: z.enum(['ALL', 'ACTIVE', 'INACTIVE']).default('ACTIVE'),
    search: z.string().trim().max(100).optional(),
  }).parse(req.query);
  const rows = await many(pool, `
    SELECT s.id, TRIM(CONCAT(s.first_name, ' ', s.last_name)) AS name, s.employee_code, s.designation, s.department,
           COALESCE(NULLIF(s.phone, ''), u.phone) AS phone, s.joining_date::text AS joining_date, u.identifier,
           ${STAFF_ACTIVE} AS is_active, ${IS_ADMIN_SQL('u.id')} AS is_admin
      FROM staff_profiles s JOIN users u ON u.id = s.user_id
     WHERE u.school_id = $1
       AND ($2 = 'ALL' OR ($2 = 'ACTIVE') = ${STAFF_ACTIVE})
       AND ($3::text IS NULL OR CONCAT(s.first_name, ' ', s.last_name) ILIKE '%' || $3 || '%'
            OR COALESCE(s.employee_code, '') ILIKE '%' || $3 || '%' OR COALESCE(s.designation, '') ILIKE '%' || $3 || '%')
     ORDER BY ${STAFF_ACTIVE} DESC, name`, [u.schoolId, q.status, q.search || null]);
  const byDesignation = await many(pool, `
    SELECT COALESCE(NULLIF(TRIM(s.designation), ''), 'Not set') AS designation, count(*)::int AS count
      FROM staff_profiles s JOIN users u ON u.id = s.user_id
     WHERE u.school_id = $1 AND ${STAFF_ACTIVE}
     GROUP BY 1 ORDER BY count DESC, 1`, [u.schoolId]);
  ok(res, { totals: await staffCounts(u.schoolId), byDesignation, rows });
}));

router.patch('/staff/:id/status', h(async (req, res) => {
  const u = mgUser(req);
  const sid = uuid.parse(req.params.id);
  const b = statusBody.parse(req.body);
  let userId = '';
  await withTx(async (c) => {
    const t = await one(c, `
      SELECT s.id, s.user_id, s.employee_code, TRIM(CONCAT(s.first_name, ' ', s.last_name)) AS name, ${STAFF_ACTIVE} AS is_active
        FROM staff_profiles s JOIN users u ON u.id = s.user_id
       WHERE s.id = $1 AND u.school_id = $2 FOR UPDATE OF s`, [sid, u.schoolId]);
    if (!t) throw notFound('Staff');
    userId = t.user_id;
    if (t.is_active === b.isActive) return;
    if (!b.isActive) await checkLastAdmin(c, u.schoolId, t.user_id, b.confirmLastAdmin);
    await c.query('UPDATE staff_profiles SET is_active = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [b.isActive, sid]);
    await c.query(`UPDATE users SET is_active = $1,
                     token_version = CASE WHEN $1 IS FALSE THEN COALESCE(token_version, 1) + 1 ELSE token_version END,
                     updated_at = CURRENT_TIMESTAMP
                   WHERE id = $2 AND school_id = $3`, [b.isActive, t.user_id, u.schoolId]);
    await logAction(c, u, { action: b.isActive ? 'ACTIVE' : 'INACTIVE', targetType: 'STAFF', targetUserId: t.user_id,
      targetName: t.name, targetRef: t.employee_code, reason: b.reason, details: b.confirmLastAdmin ? { lastAdminWarningAccepted: true } : undefined });
  });
  if (userId) { invalidateUserStatusCache(userId); clearAccessCache(userId); }
  ok(res, { id: sid, isActive: b.isActive });
}));

// ---------------------------------------------------------------------------
router.get('/admins', h(async (req, res) => {
  const u = mgUser(req);
  ok(res, await many(pool, `
    SELECT u.id, u.identifier, u.email, u.phone,
           COALESCE(p.full_name, NULLIF(TRIM(CONCAT(s.first_name, ' ', s.last_name)), ''), u.identifier) AS name,
           COALESCE(p.designation, s.designation) AS designation,
           COALESCE(p.full_access, TRUE) AS full_access, COALESCE(u.is_active, TRUE) AS is_active
      FROM users u
      LEFT JOIN admin_user_profiles p ON p.user_id = u.id
      LEFT JOIN staff_profiles s ON s.user_id = u.id
     WHERE u.school_id = $1 AND ${IS_ADMIN_SQL('u.id')}
     ORDER BY COALESCE(u.is_active, TRUE) DESC, COALESCE(p.full_access, TRUE) DESC, name`, [u.schoolId]));
}));

router.patch('/admins/:id/status', h(async (req, res) => {
  const u = mgUser(req);
  const tid = uuid.parse(req.params.id);
  const b = statusBody.parse(req.body);
  await withTx(async (c) => {
    const t = await one(c, `
      SELECT u.id, u.identifier, COALESCE(u.is_active, TRUE) AS is_active,
             COALESCE(p.full_name, NULLIF(TRIM(CONCAT(s.first_name, ' ', s.last_name)), ''), u.identifier) AS name, s.id AS staff_id
        FROM users u LEFT JOIN admin_user_profiles p ON p.user_id = u.id LEFT JOIN staff_profiles s ON s.user_id = u.id
       WHERE u.id = $1 AND u.school_id = $2 AND ${IS_ADMIN_SQL('u.id')} FOR UPDATE OF u`, [tid, u.schoolId]);
    if (!t) throw notFound('Admin');
    if (t.is_active === b.isActive) return;
    if (!b.isActive) await checkLastAdmin(c, u.schoolId, tid, b.confirmLastAdmin);
    await c.query(`UPDATE users SET is_active = $2,
                     token_version = CASE WHEN $2 IS FALSE THEN COALESCE(token_version, 1) + 1 ELSE token_version END,
                     updated_at = now()
                   WHERE id = $1`, [tid, b.isActive]);
    await c.query(`INSERT INTO admin_user_logs (school_id, user_id, action, message, changed_by) VALUES ($1, $2, $3, $4, $5)`,
      [u.schoolId, tid, b.isActive ? 'ACTIVATE' : 'DEACTIVATE',
        `${b.isActive ? 'Activated' : 'Deactivated'} ${t.name} (${t.identifier}) by Management${b.reason?.trim() ? `: ${b.reason.trim()}` : ''}`, u.userId]);
    await logAction(c, u, { action: b.isActive ? 'ACTIVE' : 'INACTIVE', targetType: 'ADMIN', targetUserId: tid,
      targetName: t.name, targetRef: t.identifier, reason: b.reason, details: b.confirmLastAdmin ? { lastAdminWarningAccepted: true } : undefined });
  });
  invalidateUserStatusCache(tid); clearAccessCache(tid);
  ok(res, { id: tid, isActive: b.isActive });
}));

// ---------------------------------------------------------------------------
router.get('/logs', h(async (req, res) => {
  const u = mgUser(req);
  const q = z.object({
    targetType: z.enum(['STUDENT', 'STAFF', 'ADMIN', 'MANAGEMENT']).optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100),
  }).parse(req.query);
  ok(res, await many(pool, `
    SELECT id, user_name, user_identifier, user_role, action, target_type, target_name, target_ref, reason, created_at
      FROM management_activity_logs
     WHERE school_id = $1 AND ($2::text IS NULL OR target_type = $2)
     ORDER BY created_at DESC LIMIT $3`, [u.schoolId, q.targetType ?? null, q.limit]));
}));

router.use(feeErrorHandler);

export default router;
