/**
 * Academics > Timetable Generation (/api/v1/timetable-generation). Admin only; limited admins need
 * the "/academics/timetable-generation" menu, and Super Admin must have turned the module on.
 *
 *   Start      GET  /context                 classes, teachers, subjects, allocations, class teachers
 *   Plans      GET  /plans · POST /plans · GET /plans/:id · PUT /plans/:id · DELETE /plans/:id
 *   Publish    POST /plans/:id/publish-check · POST /plans/:id/publish
 *   Backups    GET  /backups · POST /backups/:id/restore
 *   Cover      GET  /cover?date · GET /cover/suggest?date&teacherId · POST /cover
 *   Log        GET  /logs
 *
 * The browser makes the timetable (engine.ts). The server never trusts it: every save and every publish is
 * checked again here, and a timetable with a clash is not published.
 *
 * Reads:  academic_years, classes, sections, subjects, staff_profiles, users, user_roles, roles,
 *         teacher_subject_allocations, staff_assignments, staff_leaves, staff_attendance_records
 * Writes: timetable_gen_plans, timetable_gen_backups, timetable_gen_logs
 *         timetable_slots and teacher_substitutions only on Publish, Restore and Cover
 */
import { Router } from 'express';
import { z } from 'zod';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { AuthenticatedRequest } from '../../types/auth.types';
import { AppError, badRequest, CLASS_ORDER, conflict, Db, feeErrorHandler, feePool as pool, h, many, notFound, ok, one, withTx } from '../fees/fee.lib';
import { checkTimetable, DAY_NAMES, defaultSetup, Lesson, lessonTeachers, Names, Placement, Setup } from './engine';
import { lessonsSchema, placementsSchema, rankCover, setupSchema, slotRows } from './plan.schema';

const router = Router();
router.use(authenticateToken, requireRole(['ADMIN']));

const idParam = z.coerce.number().int().positive();
const uuid = z.string().uuid();
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD').refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), 'This date does not exist');

interface User { userId: string; schoolId: string; identifier: string }
function userOf(req: AuthenticatedRequest): User {
  const u = req.user;
  if (!u) throw new AppError(401, 'UNAUTHORIZED', 'Please sign in');
  if (!u.schoolId) throw new AppError(403, 'FORBIDDEN', 'No school is linked to this account');
  return { userId: u.userId, schoolId: u.schoolId, identifier: u.identifier };
}
const log = (db: Db, u: User, action: string, message: string, planId: number | null = null) =>
  db.query('INSERT INTO timetable_gen_logs (school_id, plan_id, user_id, user_identifier, action, message) VALUES ($1, $2, $3, $4, $5, $6)',
    [u.schoolId, planId, u.userId, u.identifier, action, message.slice(0, 500)]);

async function currentYear(db: Db, schoolId: string): Promise<{ id: string; label: string }> {
  const y = await one(db, 'SELECT id, label FROM academic_years WHERE school_id = $1 AND is_current LIMIT 1', [schoolId]);
  if (!y) throw badRequest('NO_SESSION', 'No current session is set. Set it in Masters > Session.');
  return y;
}

const sectionsOf = (db: Db, schoolId: string) => many<{ id: string; class_id: string; name: string; class_name: string; section_name: string; is_active: boolean }>(db, `
  SELECT s.id, c.id AS class_id, c.name || '-' || s.name AS name, c.name AS class_name, s.name AS section_name, (c.is_active AND s.is_active) AS is_active
    FROM sections s JOIN classes c ON c.id = s.class_id WHERE c.school_id = $1
   ORDER BY ${CLASS_ORDER}, s.name`, [schoolId]);
const subjectsOf = (db: Db, schoolId: string) => many<{ id: string; name: string; code: string; is_active: boolean }>(db,
  'SELECT id, name, code, COALESCE(is_active, TRUE) AS is_active FROM subjects WHERE school_id = $1 ORDER BY name', [schoolId]);
/** Staff who teach: Teacher or Coordinator login, or already allotted a subject. */
const teachersOf = (db: Db, schoolId: string) => many<{ id: string; name: string; employee_code: string; is_active: boolean }>(db, `
  SELECT sp.id, TRIM(CONCAT(sp.first_name, ' ', sp.last_name)) AS name, sp.employee_code, (COALESCE(sp.is_active, TRUE) AND COALESCE(u.is_active, TRUE)) AS is_active
    FROM staff_profiles sp JOIN users u ON u.id = sp.user_id
   WHERE u.school_id = $1
     AND (EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.name IN ('TEACHER', 'COORDINATOR'))
       OR EXISTS (SELECT 1 FROM teacher_subject_allocations a WHERE a.staff_id = sp.id))
   ORDER BY name`, [schoolId]);

// =================== START ===================

router.get('/context', h(async (req, res) => {
  const u = userOf(req);
  const year = await currentYear(pool, u.schoolId);
  const [sections, subjects, teachers, allocations, classTeachers, current] = await Promise.all([
    sectionsOf(pool, u.schoolId), subjectsOf(pool, u.schoolId), teachersOf(pool, u.schoolId),
    many(pool, `SELECT a.section_id, a.subject_id, a.staff_id AS teacher_id FROM teacher_subject_allocations a JOIN classes c ON c.id = a.class_id
                 WHERE c.school_id = $1 AND a.academic_year_id = $2`, [u.schoolId, year.id]),
    many(pool, `SELECT DISTINCT ON (sa.section_id) sa.section_id, sa.staff_id AS teacher_id FROM staff_assignments sa JOIN classes c ON c.id = sa.class_id
                 WHERE c.school_id = $1 AND sa.assignment_type = 'CLASS_TEACHER' AND sa.section_id IS NOT NULL ORDER BY sa.section_id, sa.created_at DESC`, [u.schoolId]),
    // Periods a week in today's Class Timetable: used to fill the workload
    many(pool, `SELECT section_id, subject_id, teacher_id, count(*)::int AS periods FROM timetable_slots
                 WHERE school_id = $1 AND academic_year_id = $2 GROUP BY 1, 2, 3`, [u.schoolId, year.id]),
  ]);
  ok(res, { year, sections, subjects, teachers, allocations, classTeachers, current, defaultSetup: defaultSetup() });
}));

// =================== PLANS ===================

const PLAN_LIST = `p.id, p.name, p.total_periods, p.placed_periods, p.hard_issues, p.version, p.published_at, p.published_version, p.updated_at,
  COALESCE(a.full_name, us.identifier) AS updated_by_name`;

router.get('/plans', h(async (req, res) => {
  const u = userOf(req);
  const year = await currentYear(pool, u.schoolId);
  ok(res, await many(pool, `SELECT ${PLAN_LIST} FROM timetable_gen_plans p LEFT JOIN users us ON us.id = p.updated_by LEFT JOIN admin_user_profiles a ON a.user_id = p.updated_by
                             WHERE p.school_id = $1 AND p.academic_year_id = $2 ORDER BY p.updated_at DESC`, [u.schoolId, year.id]));
}));

const nameBody = z.string().trim().min(1, 'Name is required').max(100);

router.post('/plans', h(async (req, res) => {
  const u = userOf(req);
  const b = z.object({ name: nameBody, copyFrom: idParam.nullish() }).parse(req.body);
  const out = await withTx(async (c) => {
    const year = await currentYear(c, u.schoolId);
    const n = await one(c, 'SELECT count(*)::int AS n FROM timetable_gen_plans WHERE school_id = $1 AND academic_year_id = $2', [u.schoolId, year.id]);
    if (n.n >= 30) throw badRequest('TOO_MANY', 'There are already 30 timetables in this session. Delete one first.');
    const src = b.copyFrom ? await one(c, 'SELECT setup, lessons, placements, total_periods, placed_periods, hard_issues FROM timetable_gen_plans WHERE id = $1 AND school_id = $2', [b.copyFrom, u.schoolId]) : null;
    if (b.copyFrom && !src) throw notFound('Timetable');
    const row = await one(c, `INSERT INTO timetable_gen_plans (school_id, academic_year_id, name, setup, lessons, placements, total_periods, placed_periods, hard_issues, created_by, updated_by)
                              VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $10) RETURNING id`,
      [u.schoolId, year.id, b.name, JSON.stringify(src?.setup ?? defaultSetup()), JSON.stringify(src?.lessons ?? []), JSON.stringify(src?.placements ?? []),
        src?.total_periods ?? 0, src?.placed_periods ?? 0, src?.hard_issues ?? 0, u.userId]);
    await log(c, u, 'CREATE', `Made timetable "${b.name}"${src ? ' as a copy' : ''}`, row.id);
    return row;
  });
  ok(res, out, 201);
}));

interface PlanRow { id: number; name: string; academic_year_id: string; version: number; setup: Setup; lessons: Lesson[]; placements: Placement[]; published_at: string | null; published_version: number | null }
async function planOf(db: Db, schoolId: string, id: number, lock = false): Promise<PlanRow> {
  const p = await one<PlanRow>(db, `SELECT id, name, academic_year_id, version, setup, lessons, placements, published_at, published_version
                                      FROM timetable_gen_plans WHERE id = $1 AND school_id = $2 ${lock ? 'FOR UPDATE' : ''}`, [id, schoolId]);
  if (!p) throw notFound('Timetable');
  return p;
}

/** Names of everything in the plan; refuses ids that are not of this school. */
async function namesOf(db: Db, schoolId: string, setup: Setup, lessons: Lesson[]) {
  const [sections, subjects, teachers] = await Promise.all([
    sectionsOf(db, schoolId), subjectsOf(db, schoolId),
    many<{ id: string; name: string; is_active: boolean }>(db, `SELECT sp.id, TRIM(CONCAT(sp.first_name, ' ', sp.last_name)) AS name, (COALESCE(sp.is_active, TRUE) AND COALESCE(u.is_active, TRUE)) AS is_active
      FROM staff_profiles sp JOIN users u ON u.id = sp.user_id WHERE u.school_id = $1`, [schoolId]),
  ]);
  const sec = new Map(sections.map((x) => [x.id, x])), sub = new Map(subjects.map((x) => [x.id, x])), tea = new Map(teachers.map((x) => [x.id, x]));
  for (const l of lessons) {
    if (l.sectionIds.some((x) => !sec.has(x))) throw badRequest('BAD_CLASS', 'A class in the workload is not in this school');
    for (const p of l.parts) {
      if (!sub.has(p.subjectId)) throw badRequest('BAD_SUBJECT', 'A subject in the workload is not in this school');
      if (!tea.has(p.teacherId)) throw badRequest('BAD_TEACHER', 'A teacher in the workload is not in this school');
      if (p.roomId && !setup.rooms.some((r) => r.id === p.roomId)) throw badRequest('BAD_ROOM', 'A room in the workload is not in the room list');
    }
  }
  const names: Names = {};
  for (const x of [...sections, ...subjects, ...teachers]) names[x.id] = x.name;
  return { names, sec, sub, tea };
}

router.get('/plans/:id', h(async (req, res) => {
  const u = userOf(req);
  ok(res, await planOf(pool, u.schoolId, idParam.parse(req.params.id)));
}));

router.put('/plans/:id', h(async (req, res) => {
  const u = userOf(req);
  const id = idParam.parse(req.params.id);
  const b = z.object({ version: z.number().int().positive(), name: nameBody, setup: setupSchema, lessons: lessonsSchema, placements: placementsSchema }).parse(req.body);
  const setup = b.setup as Setup, lessons = b.lessons as Lesson[], placements = b.placements as Placement[];
  const out = await withTx(async (c) => {
    const old = await planOf(c, u.schoolId, id, true);
    if (old.version !== b.version) throw conflict('CHANGED', 'Someone else saved this timetable. Open it again to see their changes.');
    const { names } = await namesOf(c, u.schoolId, setup, lessons);
    const issues = checkTimetable(setup, lessons, placements, names);
    const hard = issues.filter((x) => x.hard).length;
    const total = lessons.reduce((n, l) => n + l.perWeek, 0), placed = placements.reduce((n, p) => n + p.size, 0);
    const row = await one(c, `UPDATE timetable_gen_plans SET name = $2, setup = $3::jsonb, lessons = $4::jsonb, placements = $5::jsonb, total_periods = $6, placed_periods = $7,
                                     hard_issues = $8, version = version + 1, updated_by = $9, updated_at = now() WHERE id = $1 RETURNING version, updated_at`,
      [id, b.name, JSON.stringify(setup), JSON.stringify(lessons), JSON.stringify(placements), total, placed, hard, u.userId]);
    await log(c, u, 'SAVE', `Saved "${b.name}": ${placed} of ${total} periods placed${hard ? `, ${hard} mistakes` : ''}`, id);
    return { ...row, hardIssues: hard };
  });
  ok(res, out);
}));

router.delete('/plans/:id', h(async (req, res) => {
  const u = userOf(req);
  const id = idParam.parse(req.params.id);
  await withTx(async (c) => {
    const p = await planOf(c, u.schoolId, id, true);
    await c.query('DELETE FROM timetable_gen_plans WHERE id = $1', [id]);
    await log(c, u, 'DELETE', `Deleted timetable "${p.name}"`, id);
  });
  ok(res, { deleted: true });
}));

// =================== PUBLISH ===================

/** Everything that stops or should be known before a publish. */
async function publishCheck(db: Db, schoolId: string, p: PlanRow, sectionIds: string[]) {
  const { names, sec, sub, tea } = await namesOf(db, schoolId, p.setup, p.lessons);
  const inPlan = new Set(p.lessons.flatMap((l) => l.sectionIds));
  if (!sectionIds.length) throw badRequest('NO_CLASS', 'Choose at least one class');
  if (sectionIds.some((x) => !inPlan.has(x))) throw badRequest('BAD_CLASS', 'A chosen class is not in this timetable');
  const want = new Set(sectionIds);
  const mine = p.lessons.filter((l) => l.sectionIds.some((x) => want.has(x)));
  const issues = checkTimetable(p.setup, p.lessons, p.placements, names);
  const errors = issues.filter((x) => x.hard).map((x) => x.message);
  for (const l of mine) for (const t of lessonTeachers(l)) if (!tea.get(t)!.is_active) errors.push(`${names[t]} is inactive. Choose another teacher in Workload.`);
  for (const l of mine) for (const q of l.parts) if (!sub.get(q.subjectId)!.is_active) errors.push(`Subject ${names[q.subjectId]} is inactive.`);
  for (const x of sectionIds) if (!sec.get(x)!.is_active) errors.push(`${names[x]} is inactive.`);
  // Combined classes must be published together
  for (const l of mine) if (l.sectionIds.some((x) => !want.has(x))) errors.push(`${l.sectionIds.map((x) => names[x]).join(' and ')} have a combined period, so publish them together.`);

  const rows = slotRows(p.setup, p.lessons, p.placements, sectionIds, new Map([...sec.values()].map((x) => [x.id, x.class_id])));
  // Teachers who already teach a class outside this publish at the same time
  const others = await many(db, `SELECT DISTINCT t.section_id, t.teacher_id, t.day_of_week, t.period_number FROM timetable_slots t
      JOIN UNNEST($3::uuid[], $4::int[], $5::int[]) AS n(teacher_id, d, p) ON n.teacher_id = t.teacher_id AND n.d = t.day_of_week AND n.p = t.period_number
     WHERE t.school_id = $1 AND t.academic_year_id = $2 AND NOT (t.section_id = ANY($6::uuid[]))`,
    [schoolId, p.academic_year_id, rows.map((r) => r.teacherId), rows.map((r) => r.day), rows.map((r) => r.period), sectionIds]);
  for (const o of others) errors.push(`${names[o.teacher_id]} already teaches ${names[o.section_id]} on ${DAY_NAMES[o.day_of_week]} period ${o.period_number} in the Class Timetable.`);

  const old = await one(db, `SELECT count(*)::int AS slots, count(DISTINCT section_id)::int AS sections FROM timetable_slots
                              WHERE school_id = $1 AND academic_year_id = $2 AND section_id = ANY($3::uuid[])`, [schoolId, p.academic_year_id, sectionIds]);
  const subs = await one(db, `SELECT count(*)::int AS total, count(*) FILTER (WHERE x.substitution_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date)::int AS upcoming
                                FROM teacher_substitutions x JOIN timetable_slots t ON t.id = x.timetable_slot_id
                               WHERE t.school_id = $1 AND t.academic_year_id = $2 AND t.section_id = ANY($3::uuid[])`, [schoolId, p.academic_year_id, sectionIds]);
  const missing = mine.reduce((n, l) => n + Math.max(0, l.perWeek - p.placements.filter((x) => x.lessonId === l.id).reduce((a, x) => a + x.size, 0)), 0);
  return {
    rows,
    check: {
      errors: [...new Set(errors)], missing, newPeriods: rows.length, oldPeriods: old.slots as number, oldSections: old.sections as number,
      substitutions: subs.total as number, upcomingSubstitutions: subs.upcoming as number,
    },
  };
}

const sectionList = z.array(uuid).max(500);

router.post('/plans/:id/publish-check', h(async (req, res) => {
  const u = userOf(req);
  const b = z.object({ sectionIds: sectionList }).parse(req.body);
  const p = await planOf(pool, u.schoolId, idParam.parse(req.params.id));
  ok(res, (await publishCheck(pool, u.schoolId, p, [...new Set(b.sectionIds)])).check);
}));

/** Keeps a copy of the Class Timetable of these classes and then clears it. */
async function backupAndClear(c: Db, u: User, yearId: string, sectionIds: string[], reason: 'PUBLISH' | 'RESTORE', title: string, planId: number | null): Promise<number> {
  // Nobody can change these rows between the copy and the delete
  await c.query('SELECT id FROM timetable_slots WHERE school_id = $1 AND academic_year_id = $2 AND section_id = ANY($3::uuid[]) FOR UPDATE', [u.schoolId, yearId, sectionIds]);
  const b = await one(c, `
    WITH s AS (SELECT * FROM timetable_slots WHERE school_id = $1 AND academic_year_id = $2 AND section_id = ANY($3::uuid[])),
         x AS (SELECT t.* FROM teacher_substitutions t JOIN s ON s.id = t.timetable_slot_id)
    INSERT INTO timetable_gen_backups (school_id, academic_year_id, plan_id, reason, title, section_ids, slots, substitutions, slot_count, substitution_count, created_by)
    SELECT $1::uuid, $2::uuid, $4::bigint, $5::text, $6::text, $3::uuid[],
           COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM s), '[]'::jsonb), COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM x), '[]'::jsonb),
           (SELECT count(*) FROM s)::int, (SELECT count(*) FROM x)::int, $7::uuid
    RETURNING id`, [u.schoolId, yearId, sectionIds, planId, reason, title.slice(0, 160), u.userId]);
  await c.query('DELETE FROM timetable_slots WHERE school_id = $1 AND academic_year_id = $2 AND section_id = ANY($3::uuid[])', [u.schoolId, yearId, sectionIds]);
  return b.id;
}

router.post('/plans/:id/publish', h(async (req, res) => {
  const u = userOf(req);
  const id = idParam.parse(req.params.id);
  const b = z.object({ version: z.number().int().positive(), sectionIds: sectionList, confirmMissing: z.boolean().default(false), confirmReplace: z.boolean().default(false) }).parse(req.body);
  const sectionIds = [...new Set(b.sectionIds)];
  const out = await withTx(async (c) => {
    // One publish or restore at a time per school
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`timetable-gen:${u.schoolId}`]);
    const p = await planOf(c, u.schoolId, id, true);
    if (p.version !== b.version) throw conflict('CHANGED', 'This timetable was changed after you opened it. Open it again before publishing.');
    const year = await currentYear(c, u.schoolId);
    if (year.id !== p.academic_year_id) throw badRequest('OTHER_SESSION', 'This timetable belongs to another session');
    const { rows, check } = await publishCheck(c, u.schoolId, p, sectionIds);
    if (check.errors.length) throw badRequest('NOT_CLEAN', `Not published: ${check.errors[0]}${check.errors.length > 1 ? ` (and ${check.errors.length - 1} more)` : ''}`, check.errors.slice(0, 100));
    if (!rows.length) throw badRequest('EMPTY', 'Nothing is placed for the chosen classes yet');
    if (check.missing && !b.confirmMissing) throw badRequest('MISSING', `${check.missing} periods are not placed yet`);
    if ((check.oldPeriods || check.substitutions) && !b.confirmReplace) throw badRequest('CONFIRM_REPLACE', 'Confirm that the present Class Timetable of these classes may be replaced');
    const backupId = await backupAndClear(c, u, p.academic_year_id, sectionIds, 'PUBLISH', `Before publishing "${p.name}"`, id);
    await c.query(`
      INSERT INTO timetable_slots (school_id, academic_year_id, class_id, section_id, day_of_week, period_number, start_time, end_time, subject_id, teacher_id, room_number)
      SELECT $1::uuid, $2::uuid, r.class_id, r.section_id, r.d, r.p, r.st, r.en, r.subject_id, r.teacher_id, r.room
        FROM UNNEST($3::uuid[], $4::uuid[], $5::int[], $6::int[], $7::text[], $8::text[], $9::uuid[], $10::uuid[], $11::text[]) AS r(class_id, section_id, d, p, st, en, subject_id, teacher_id, room)`,
      [u.schoolId, p.academic_year_id, rows.map((r) => r.classId), rows.map((r) => r.sectionId), rows.map((r) => r.day), rows.map((r) => r.period), rows.map((r) => r.start), rows.map((r) => r.end),
        rows.map((r) => r.subjectId), rows.map((r) => r.teacherId), rows.map((r) => r.room)]);
    await c.query('UPDATE timetable_gen_plans SET published_at = now(), published_version = version WHERE id = $1', [id]);
    await log(c, u, 'PUBLISH', `Published "${p.name}" for ${sectionIds.length} classes: ${rows.length} periods written, ${check.oldPeriods} replaced`, id);
    return { written: rows.length, replaced: check.oldPeriods, backupId };
  });
  ok(res, out);
}));

router.get('/backups', h(async (req, res) => {
  const u = userOf(req);
  ok(res, await many(pool, `
    SELECT b.id, b.reason, b.title, b.slot_count, b.substitution_count, cardinality(b.section_ids) AS sections, b.created_at, b.restored_at, y.label AS session, y.is_current,
           COALESCE(a.full_name, us.identifier) AS created_by_name
      FROM timetable_gen_backups b JOIN academic_years y ON y.id = b.academic_year_id
      LEFT JOIN users us ON us.id = b.created_by LEFT JOIN admin_user_profiles a ON a.user_id = b.created_by
     WHERE b.school_id = $1 ORDER BY b.created_at DESC LIMIT 50`, [u.schoolId]));
}));

router.post('/backups/:id/restore', h(async (req, res) => {
  const u = userOf(req);
  const id = idParam.parse(req.params.id);
  const out = await withTx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`timetable-gen:${u.schoolId}`]);
    const b = await one(c, 'SELECT id, academic_year_id, plan_id, title, section_ids, slot_count FROM timetable_gen_backups WHERE id = $1 AND school_id = $2 FOR UPDATE', [id, u.schoolId]);
    if (!b) throw notFound('Backup');
    const clash = await one(c, `
      SELECT TRIM(CONCAT(sp.first_name, ' ', sp.last_name)) AS teacher, o.day_of_week, o.period_number
        FROM timetable_gen_backups k CROSS JOIN LATERAL jsonb_populate_recordset(NULL::timetable_slots, k.slots) n
        JOIN timetable_slots o ON o.school_id = k.school_id AND o.academic_year_id = k.academic_year_id AND o.teacher_id = n.teacher_id
             AND o.day_of_week = n.day_of_week AND o.period_number = n.period_number AND NOT (o.section_id = ANY(k.section_ids))
        JOIN staff_profiles sp ON sp.id = o.teacher_id
       WHERE k.id = $1 LIMIT 1`, [id]);
    if (clash) throw badRequest('CLASH', `Not restored: ${clash.teacher} now teaches another class on ${DAY_NAMES[clash.day_of_week]} period ${clash.period_number}`);
    const safety = await backupAndClear(c, u, b.academic_year_id, b.section_ids, 'RESTORE', `Before restoring: ${b.title}`, b.plan_id);
    await c.query('INSERT INTO timetable_slots SELECT n.* FROM timetable_gen_backups k CROSS JOIN LATERAL jsonb_populate_recordset(NULL::timetable_slots, k.slots) n WHERE k.id = $1', [id]);
    await c.query('INSERT INTO teacher_substitutions SELECT n.* FROM timetable_gen_backups k CROSS JOIN LATERAL jsonb_populate_recordset(NULL::teacher_substitutions, k.substitutions) n WHERE k.id = $1', [id]);
    await c.query('UPDATE timetable_gen_backups SET restored_at = now() WHERE id = $1', [id]);
    await log(c, u, 'RESTORE', `Restored the Class Timetable of ${b.section_ids.length} classes (${b.slot_count} periods): ${b.title}`, b.plan_id);
    return { restored: b.slot_count, backupId: safety };
  });
  ok(res, out);
}));

// =================== COVER FOR AN ABSENT TEACHER ===================

const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay(); // 0 = Sunday, 1 = Monday
interface DaySlot { id: string; period_number: number; start_time: string; end_time: string; section_id: string; subject_id: string; teacher_id: string; class_name: string; subject_name: string }

/** The published timetable of a date with who is away and what is already covered. */
async function dayOf(db: Db, schoolId: string, date: string) {
  const year = await currentYear(db, schoolId);
  const [slots, subs, away, teachers] = await Promise.all([
    many<DaySlot>(db, `SELECT t.id, t.period_number, t.start_time::text, t.end_time::text, t.section_id, t.subject_id, t.teacher_id, c.name || '-' || s.name AS class_name, b.name AS subject_name
                         FROM timetable_slots t JOIN classes c ON c.id = t.class_id JOIN sections s ON s.id = t.section_id JOIN subjects b ON b.id = t.subject_id
                        WHERE t.school_id = $1 AND t.academic_year_id = $2 AND t.day_of_week = $3 ORDER BY t.period_number, class_name`, [schoolId, year.id, weekday(date)]),
    many<{ id: string; slot_id: string; original_teacher_id: string; substitute_teacher_id: string; period_number: number }>(db, `
      SELECT x.id, x.timetable_slot_id AS slot_id, x.original_teacher_id, x.substitute_teacher_id, t.period_number
        FROM teacher_substitutions x JOIN timetable_slots t ON t.id = x.timetable_slot_id
       WHERE x.school_id = $1 AND x.substitution_date = $2::date AND x.status <> 'CANCELLED'`, [schoolId, date]),
    many<{ staff_id: string; why: string }>(db, `
      SELECT staff_id, 'On leave' AS why FROM staff_leaves WHERE school_id = $1 AND status = 'APPROVED' AND $2::date BETWEEN start_date AND end_date
      UNION SELECT staff_id, 'Marked absent' FROM staff_attendance_records WHERE school_id = $1 AND attendance_date = $2::date AND status = 'ABSENT'`, [schoolId, date]),
    teachersOf(db, schoolId),
  ]);
  return { slots, subs, away, teachers: teachers.filter((t) => t.is_active) };
}

router.get('/cover', h(async (req, res) => {
  const u = userOf(req);
  const date = dateStr.parse(req.query.date);
  const d = await dayOf(pool, u.schoolId, date);
  const reason = new Map(d.away.map((a) => [a.staff_id, a.why]));
  ok(res, {
    date, day: DAY_NAMES[weekday(date)] || 'Sunday',
    teachers: d.teachers.map((t) => ({
      id: t.id, name: t.name, away: reason.get(t.id) ?? null, periods: new Set(d.slots.filter((s) => s.teacher_id === t.id).map((s) => s.period_number)).size,
      covered: new Set(d.subs.filter((x) => x.original_teacher_id === t.id).map((x) => x.period_number)).size,
    })),
  });
}));

router.get('/cover/suggest', h(async (req, res) => {
  const u = userOf(req);
  const date = dateStr.parse(req.query.date), teacherId = uuid.parse(req.query.teacherId);
  const d = await dayOf(pool, u.schoolId, date);
  const awayIds = new Set([...d.away.map((a) => a.staff_id), teacherId]);
  const knows = await many<{ staff_id: string; section_id: string; subject_id: string }>(pool, `
    SELECT a.staff_id, a.section_id, a.subject_id FROM teacher_subject_allocations a JOIN classes c ON c.id = a.class_id WHERE c.school_id = $1
    UNION SELECT teacher_id, section_id, subject_id FROM timetable_slots WHERE school_id = $1`, [u.schoolId]);
  const load = (t: string) => new Set(d.slots.filter((s) => s.teacher_id === t).map((s) => s.period_number)).size + new Set(d.subs.filter((x) => x.substitute_teacher_id === t).map((x) => x.period_number)).size;
  const mine = d.slots.filter((s) => s.teacher_id === teacherId);
  ok(res, mine.map((s) => {
    const sub = d.subs.find((x) => x.slot_id === s.id);
    const busy = new Set([...d.slots.filter((x) => x.period_number === s.period_number).map((x) => x.teacher_id),
      ...d.subs.filter((x) => x.period_number === s.period_number && x.original_teacher_id !== teacherId).map((x) => x.substitute_teacher_id)]);
    return {
      slotId: s.id, period: s.period_number, start: s.start_time, end: s.end_time, className: s.class_name, subjectName: s.subject_name, substituteId: sub?.substitute_teacher_id ?? null,
      free: rankCover(d.teachers.filter((t) => !awayIds.has(t.id) && !busy.has(t.id)).map((t) => ({
        id: t.id, name: t.name, load: load(t.id),
        sameClass: knows.some((k) => k.staff_id === t.id && k.section_id === s.section_id), sameSubject: knows.some((k) => k.staff_id === t.id && k.subject_id === s.subject_id),
      }))),
    };
  }));
}));

router.post('/cover', h(async (req, res) => {
  const u = userOf(req);
  const b = z.object({ date: dateStr, teacherId: uuid, items: z.array(z.object({ slotId: uuid, substituteId: uuid.nullable() })).min(1).max(20) }).parse(req.body);
  const out = await withTx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`timetable-gen:${u.schoolId}`]);
    const d = await dayOf(c, u.schoolId, b.date);
    const name = new Map(d.teachers.map((t) => [t.id, t.name]));
    const away = new Set([...d.away.map((a) => a.staff_id), b.teacherId]);
    // Combined classes are one lesson: the same teacher may cover all of them, so this teacher's own periods do not count as taken
    const taken = new Set(d.subs.filter((x) => x.original_teacher_id !== b.teacherId).map((x) => `${x.substitute_teacher_id}@${x.period_number}`));
    let set = 0, cleared = 0;
    for (const it of b.items) {
      const s = d.slots.find((x) => x.id === it.slotId && x.teacher_id === b.teacherId);
      if (!s) throw badRequest('BAD_PERIOD', 'This period is not in the timetable of that day any more. Refresh the page.');
      await c.query('DELETE FROM teacher_substitutions WHERE school_id = $1 AND timetable_slot_id = $2 AND substitution_date = $3::date', [u.schoolId, it.slotId, b.date]);
      if (!it.substituteId) { cleared++; continue; }
      const who = name.get(it.substituteId);
      if (!who) throw badRequest('BAD_TEACHER', 'The chosen teacher is not active in this school');
      if (away.has(it.substituteId)) throw badRequest('AWAY', `${who} is away on this date`);
      if (taken.has(`${it.substituteId}@${s.period_number}`) || d.slots.some((x) => x.teacher_id === it.substituteId && x.period_number === s.period_number)) throw badRequest('BUSY', `${who} is not free in period ${s.period_number}`);
      await c.query(`INSERT INTO teacher_substitutions (school_id, timetable_slot_id, substitution_date, original_teacher_id, substitute_teacher_id, remarks, status, created_by)
                     VALUES ($1, $2, $3::date, $4, $5, 'Assigned from Timetable Generation', 'ASSIGNED', $6)`, [u.schoolId, it.slotId, b.date, b.teacherId, it.substituteId, u.userId]);
      set++;
    }
    await log(c, u, 'COVER', `Cover on ${b.date} for ${name.get(b.teacherId) ?? 'a teacher'}: ${set} periods given, ${cleared} cleared`);
    return { set, cleared };
  });
  ok(res, out);
}));

router.get('/logs', h(async (req, res) => {
  const u = userOf(req);
  ok(res, await many(pool, `SELECT l.id, l.action, l.message, l.created_at, l.user_identifier, COALESCE(a.full_name, l.user_identifier) AS user_name
                              FROM timetable_gen_logs l LEFT JOIN admin_user_profiles a ON a.user_id = l.user_id
                             WHERE l.school_id = $1 ORDER BY l.created_at DESC, l.id DESC LIMIT 200`, [u.schoolId]));
}));

router.use(feeErrorHandler);
export default router;
