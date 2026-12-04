/**
 * Masters > Class & Section, mounted at /api/v1/class-master.
 *
 *   GET   /                          classes in order with sections, student counts and the change log
 *   POST  /                          add a class (with its sections)
 *   PUT   /order                     save the class order (first = lowest class)
 *   PUT   /:id                       rename a class
 *   PATCH /:id/status                active / inactive
 *   POST  /:id/sections              add a section to a class
 *   PUT   /sections/:sid             rename a section
 *   PATCH /sections/:sid/status      active / inactive
 *
 * Nothing is ever deleted: classes and sections are made inactive instead.
 * Names are unique per school (classes) and per class (sections), ignoring case.
 */
import { Router } from 'express';
import { z } from 'zod';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { CLASS_ORDER, feePool as pool, withTx, one, many, h, ok, me, badRequest, conflict, notFound, feeErrorHandler, Db } from '../fees/fee.lib';
import { cleanName } from './class.lookup';

const router = Router();
router.use(authenticateToken, requireRole(['ADMIN']) as any);

const uuid = z.string().uuid();
const className = z.string().transform(cleanName).pipe(z.string().min(1, 'Class name is required').max(50, 'Class name can be at most 50 characters'));
const sectionName = z.string().transform(cleanName).pipe(z.string().min(1, 'Section name is required').max(20, 'Section name can be at most 20 characters'));

async function log(db: Db, schoolId: string, by: string, action: string, message: string) {
  await db.query('INSERT INTO class_master_logs (school_id, action, message, changed_by) VALUES ($1,$2,$3,$4)', [schoolId, action, message, by]);
}

async function classOf(db: Db, schoolId: string, id: string) {
  const c = await one(db, 'SELECT id, name, is_active FROM classes WHERE id = $1 AND school_id = $2', [id, schoolId]);
  if (!c) throw notFound('Class');
  return c;
}

async function sectionOf(db: Db, schoolId: string, sid: string) {
  const s = await one(db, `SELECT s.id, s.name, s.is_active, s.class_id, c.name AS class_name
                             FROM sections s JOIN classes c ON c.id = s.class_id WHERE s.id = $1 AND c.school_id = $2`, [sid, schoolId]);
  if (!s) throw notFound('Section');
  return s;
}

async function classNameFree(db: Db, schoolId: string, name: string, exceptId: string | null) {
  const x = await one(db, `SELECT name FROM classes WHERE school_id = $1 AND lower(regexp_replace(trim(name), '\\s+', ' ', 'g')) = lower($2)
                             AND ($3::uuid IS NULL OR id <> $3)`, [schoolId, name, exceptId]);
  if (x) throw conflict('DUPLICATE_CLASS', `Class ${x.name} already exists`);
}

async function sectionNameFree(db: Db, classId: string, name: string, exceptId: string | null) {
  const x = await one(db, `SELECT name FROM sections WHERE class_id = $1 AND lower(regexp_replace(trim(name), '\\s+', ' ', 'g')) = lower($2)
                             AND ($3::uuid IS NULL OR id <> $3)`, [classId, name, exceptId]);
  if (x) throw conflict('DUPLICATE_SECTION', `Section ${x.name} already exists in this class`);
}

/** First wing of the school (classes need one); made when the school has none. */
async function defaultWing(db: Db, schoolId: string): Promise<string> {
  const w = await one(db, 'SELECT id FROM wings WHERE school_id = $1 ORDER BY created_at LIMIT 1', [schoolId]);
  if (w) return w.id;
  return (await one(db, `INSERT INTO wings (school_id, name) VALUES ($1, 'Main Wing') RETURNING id`, [schoolId])).id;
}

// ---------------------------------------------------------------------------
router.get('/', h(async (req, res) => {
  const u = me(req);
  const cur = await one(pool, 'SELECT id, label FROM academic_years WHERE school_id = $1 AND is_current', [u.schoolId]);
  const classes = await many(pool, `
    SELECT c.id, c.name, c.is_active, c.sort_order,
           COALESCE((SELECT json_agg(json_build_object('id', s.id, 'name', s.name, 'is_active', s.is_active,
                       'students', (SELECT count(*)::int FROM fee_enrollments e WHERE e.section_id = s.id AND e.session_id = $2 AND e.exit_status IS NULL))
                       ORDER BY s.name)
                       FROM sections s WHERE s.class_id = c.id), '[]') AS sections,
           (SELECT count(*)::int FROM fee_enrollments e WHERE e.class_id = c.id AND e.session_id = $2 AND e.exit_status IS NULL) AS students
      FROM classes c WHERE c.school_id = $1
     ORDER BY c.sort_order NULLS LAST, NULLIF(regexp_replace(c.name, '\\D', '', 'g'), '')::int NULLS FIRST, c.name`, [u.schoolId, cur?.id ?? null]);
  const logs = await many(pool, `
    SELECT l.id, l.action, l.message, l.changed_at, COALESCE(p.full_name, fu.full_name, 'System') AS changed_by_name
      FROM class_master_logs l LEFT JOIN admin_user_profiles p ON p.user_id = l.changed_by LEFT JOIN v_fee_users fu ON fu.id = l.changed_by
     WHERE l.school_id = $1 ORDER BY l.changed_at DESC, l.id DESC LIMIT 200`, [u.schoolId]);
  ok(res, { session: cur?.label ?? null, classes, logs });
}));

router.post('/', h(async (req, res) => {
  const u = me(req);
  const b = z.object({ name: className, sections: z.array(sectionName).max(26).default([]) }).parse(req.body);
  // Same name twice (e.g. A and a): the first one is kept
  const seen = new Set<string>();
  const secs = b.sections.filter((s) => !seen.has(s.toLowerCase()) && !!seen.add(s.toLowerCase()));
  const out = await withTx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(1003, hashtext($1::text))', [u.schoolId]);
    await classNameFree(c, u.schoolId, b.name, null);
    // Classes without a saved order first get their present order, so the new class goes last
    await c.query(`
      UPDATE classes c SET sort_order = x.rn
        FROM (SELECT id, row_number() OVER (ORDER BY ${CLASS_ORDER}) AS rn FROM classes c WHERE c.school_id = $1) x
       WHERE c.id = x.id AND EXISTS (SELECT 1 FROM classes WHERE school_id = $1 AND sort_order IS NULL)`, [u.schoolId]);
    const next = (await one(c, 'SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM classes WHERE school_id = $1', [u.schoolId])).n;
    const cls = await one(c, 'INSERT INTO classes (school_id, wing_id, name, sort_order) VALUES ($1,$2,$3,$4) RETURNING id, name',
      [u.schoolId, await defaultWing(c, u.schoolId), b.name, next]);
    for (const s of secs) await c.query('INSERT INTO sections (class_id, name) VALUES ($1,$2)', [cls.id, s]);
    await log(c, u.schoolId, u.userId, 'ADD_CLASS', `Added ${cls.name}${secs.length ? ` with section${secs.length === 1 ? '' : 's'} ${secs.join(', ')}` : ''}`);
    return cls;
  });
  ok(res, out, 201);
}));

router.put('/order', h(async (req, res) => {
  const u = me(req);
  const b = z.object({ classIds: z.array(uuid).min(1).max(200) }).parse(req.body);
  if (new Set(b.classIds).size !== b.classIds.length) throw badRequest('DUPLICATE_CLASS', 'A class appears twice in the order');
  await withTx(async (c) => {
    const all = await many(c, 'SELECT id FROM classes WHERE school_id = $1', [u.schoolId]);
    const ids = new Set(all.map((r) => r.id));
    if (b.classIds.length !== ids.size || b.classIds.some((id) => !ids.has(id))) throw badRequest('BAD_ORDER', 'The order must list every class once. Reload and try again');
    await c.query(`UPDATE classes c SET sort_order = x.ord FROM unnest($2::uuid[]) WITH ORDINALITY AS x(cid, ord)
                    WHERE c.id = x.cid AND c.school_id = $1`, [u.schoolId, b.classIds]);
    const names = await many(c, `SELECT c.name FROM unnest($1::uuid[]) WITH ORDINALITY AS x(cid, ord) JOIN classes c ON c.id = x.cid ORDER BY x.ord`, [b.classIds]);
    await log(c, u.schoolId, u.userId, 'ORDER', `Class order saved: ${names.map((n) => n.name).join(', ')}`);
  });
  ok(res, { saved: b.classIds.length });
}));

router.put('/sections/:sid', h(async (req, res) => {
  const u = me(req); const sid = uuid.parse(req.params.sid);
  const b = z.object({ name: sectionName }).parse(req.body);
  await withTx(async (c) => {
    const s = await sectionOf(c, u.schoolId, sid);
    if (s.name === b.name) return;
    await sectionNameFree(c, s.class_id, b.name, sid);
    await c.query('UPDATE sections SET name = $2 WHERE id = $1', [sid, b.name]);
    await log(c, u.schoolId, u.userId, 'RENAME', `Renamed section ${s.name} of ${s.class_name} to ${b.name}`);
  });
  ok(res, { id: sid });
}));

router.patch('/sections/:sid/status', h(async (req, res) => {
  const u = me(req); const sid = uuid.parse(req.params.sid);
  const b = z.object({ isActive: z.boolean() }).parse(req.body);
  await withTx(async (c) => {
    const s = await sectionOf(c, u.schoolId, sid);
    if (s.is_active === b.isActive) return;
    await c.query('UPDATE sections SET is_active = $2 WHERE id = $1', [sid, b.isActive]);
    await log(c, u.schoolId, u.userId, b.isActive ? 'ACTIVATE' : 'DEACTIVATE', `Section ${s.name} of ${s.class_name} marked ${b.isActive ? 'active' : 'inactive'}`);
  });
  ok(res, { id: sid, isActive: b.isActive });
}));

router.put('/:id', h(async (req, res) => {
  const u = me(req); const id = uuid.parse(req.params.id);
  const b = z.object({ name: className }).parse(req.body);
  await withTx(async (c) => {
    const cls = await classOf(c, u.schoolId, id);
    if (cls.name === b.name) return;
    await classNameFree(c, u.schoolId, b.name, id);
    await c.query('UPDATE classes SET name = $2 WHERE id = $1', [id, b.name]);
    await log(c, u.schoolId, u.userId, 'RENAME', `Renamed class ${cls.name} to ${b.name}`);
  });
  ok(res, { id });
}));

router.patch('/:id/status', h(async (req, res) => {
  const u = me(req); const id = uuid.parse(req.params.id);
  const b = z.object({ isActive: z.boolean() }).parse(req.body);
  await withTx(async (c) => {
    const cls = await classOf(c, u.schoolId, id);
    if (cls.is_active === b.isActive) return;
    await c.query('UPDATE classes SET is_active = $2 WHERE id = $1', [id, b.isActive]);
    await log(c, u.schoolId, u.userId, b.isActive ? 'ACTIVATE' : 'DEACTIVATE', `Class ${cls.name} marked ${b.isActive ? 'active' : 'inactive'}`);
  });
  ok(res, { id, isActive: b.isActive });
}));

router.post('/:id/sections', h(async (req, res) => {
  const u = me(req); const id = uuid.parse(req.params.id);
  const b = z.object({ name: sectionName }).parse(req.body);
  const out = await withTx(async (c) => {
    const cls = await classOf(c, u.schoolId, id);
    await sectionNameFree(c, id, b.name, null);
    const s = await one(c, 'INSERT INTO sections (class_id, name) VALUES ($1,$2) RETURNING id, name', [id, b.name]);
    await log(c, u.schoolId, u.userId, 'ADD_SECTION', `Added section ${s.name} to ${cls.name}`);
    return s;
  });
  ok(res, out, 201);
}));

router.use(feeErrorHandler);
export default router;
