/**
 * Session Master: academic sessions of the school.
 *   - add a session (saved immediately)
 *   - mark a session active or inactive
 *   - switch the current session (exactly one at a time)
 *   - change log: what changed, who changed it and when
 */
import { Router } from 'express';
import { z } from 'zod';
import { PoolClient } from 'pg';
import { feePool as pool, withTx, one, many, h, ok, me, allow, own, badRequest, notFound, isoDate } from './fee.lib';

export const sessionsRouter = Router();

const uuid = z.string().uuid();
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = (d: string) => { const [y, m, dd] = String(d).slice(0, 10).split('-').map(Number); return `${String(dd).padStart(2, '0')} ${MONTHS[m - 1]} ${y}`; };

async function log(c: PoolClient, schoolId: string, sessionId: string | null, userId: string, action: string, message: string) {
  await c.query('INSERT INTO session_logs (school_id, session_id, action, message, changed_by) VALUES ($1,$2,$3,$4,$5)',
    [schoolId, sessionId, action, message, userId]);
}

sessionsRouter.get('/sessions', h(async (req, res) => {
  const u = me(req);
  ok(res, await many(pool, `
    SELECT y.id, y.label, y.start_date::text AS start_date, y.end_date::text AS end_date, y.is_current, y.is_active, y.created_at,
           (SELECT count(*)::int FROM fee_enrollments e WHERE e.session_id = y.id) AS students,
           (SELECT count(*)::int FROM receipts r WHERE r.session_id = y.id AND r.status = 'ACTIVE') AS receipts
      FROM academic_years y WHERE y.school_id = $1 ORDER BY y.start_date DESC`, [u.schoolId]));
}));

sessionsRouter.get('/sessions/logs', h(async (req, res) => {
  const u = me(req);
  ok(res, await many(pool, `
    SELECT l.id, l.action, l.message, l.changed_at, COALESCE(fu.full_name, 'System') AS changed_by_name, y.label AS session_label
      FROM session_logs l LEFT JOIN v_fee_users fu ON fu.id = l.changed_by LEFT JOIN academic_years y ON y.id = l.session_id
     WHERE l.school_id = $1 ORDER BY l.changed_at DESC, l.id DESC LIMIT 300`, [u.schoolId]));
}));

/** Adds a session. Name defaults to "2027-2028" from the dates. Becomes current only if the school has none. */
sessionsRouter.post('/sessions', allow(), h(async (req, res) => {
  const u = me(req);
  const b = z.object({
    startDate: z.string().regex(isoDate, 'Use YYYY-MM-DD'), endDate: z.string().regex(isoDate, 'Use YYYY-MM-DD'),
    label: z.string().trim().max(50).optional(),
  }).parse(req.body);
  if (b.endDate <= b.startDate) throw badRequest('BAD_DATES', 'End date must be after the start date');
  const days = (Date.parse(b.endDate) - Date.parse(b.startDate)) / 86_400_000;
  if (days > 731) throw badRequest('BAD_DATES', 'A session cannot be longer than two years');
  const label = b.label || `${b.startDate.slice(0, 4)}-${b.endDate.slice(0, 4)}`;
  const row = await withTx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(1002, hashtext($1::text))', [u.schoolId]);
    if (await one(c, 'SELECT 1 FROM academic_years WHERE school_id = $1 AND lower(label) = lower($2)', [u.schoolId, label])) {
      throw badRequest('DUPLICATE', `Session ${label} already exists`);
    }
    const clash = await one(c, `SELECT label FROM academic_years WHERE school_id = $1 AND start_date <= $3 AND end_date >= $2`, [u.schoolId, b.startDate, b.endDate]);
    if (clash) throw badRequest('OVERLAP', `The dates overlap with session ${clash.label}`);
    const hasCurrent = await one(c, 'SELECT 1 FROM academic_years WHERE school_id = $1 AND is_current', [u.schoolId]);
    const y = await one(c, `INSERT INTO academic_years (school_id, label, start_date, end_date, is_current, is_active)
                            VALUES ($1,$2,$3,$4,$5,TRUE) RETURNING id, label`, [u.schoolId, label, b.startDate, b.endDate, !hasCurrent]);
    await log(c, u.schoolId, y.id, u.userId, 'ADD', `Added session ${label} (${fmt(b.startDate)} to ${fmt(b.endDate)})${hasCurrent ? '' : ' as the current session'}`);
    return y;
  });
  ok(res, row, 201);
}));

/** Marks a session active or inactive. The current session cannot be made inactive. */
sessionsRouter.patch('/sessions/:id', allow(), h(async (req, res) => {
  const u = me(req); const sid = uuid.parse(req.params.id);
  await own(pool, 'session', sid, u.schoolId);
  const b = z.object({ isActive: z.boolean() }).parse(req.body);
  await withTx(async (c) => {
    const y = await one(c, 'SELECT label, is_current, is_active FROM academic_years WHERE id = $1 FOR UPDATE', [sid]);
    if (!y) throw notFound('Session');
    if (y.is_active === b.isActive) return;
    if (!b.isActive && y.is_current) throw badRequest('CURRENT_SESSION', 'The current session cannot be made inactive. Switch to another session first');
    await c.query('UPDATE academic_years SET is_active = $2 WHERE id = $1', [sid, b.isActive]);
    await log(c, u.schoolId, sid, u.userId, b.isActive ? 'ACTIVATE' : 'DEACTIVATE', `Marked session ${y.label} ${b.isActive ? 'active' : 'inactive'}`);
  });
  ok(res, { id: sid, isActive: b.isActive });
}));

/** Switches the current session. Only an active session can be current. */
sessionsRouter.post('/sessions/:id/make-current', allow(), h(async (req, res) => {
  const u = me(req); const sid = uuid.parse(req.params.id);
  await own(pool, 'session', sid, u.schoolId);
  await withTx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(1002, hashtext($1::text))', [u.schoolId]);
    const y = await one(c, 'SELECT label, is_current, is_active FROM academic_years WHERE id = $1', [sid]);
    if (!y) throw notFound('Session');
    if (y.is_current && (await one(c, 'SELECT count(*)::int AS n FROM academic_years WHERE school_id = $1 AND is_current', [u.schoolId])).n === 1) return;
    if (!y.is_active) throw badRequest('INACTIVE', `Session ${y.label} is inactive. Make it active first`);
    const prev = await many(c, 'SELECT label FROM academic_years WHERE school_id = $1 AND is_current AND id <> $2', [u.schoolId, sid]);
    // Two steps: only one current session per school is allowed, so clear first, then set
    await c.query('UPDATE academic_years SET is_current = FALSE WHERE school_id = $1 AND is_current', [u.schoolId]);
    await c.query('UPDATE academic_years SET is_current = TRUE WHERE id = $1', [sid]);
    await log(c, u.schoolId, sid, u.userId, 'SWITCH',
      prev.length ? `Switched current session from ${prev.map((p) => p.label).join(', ')} to ${y.label}` : `Set ${y.label} as the current session`);
  });
  ok(res, { id: sid, isCurrent: true });
}));
