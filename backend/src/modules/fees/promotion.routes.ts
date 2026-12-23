/**
 * Promote Class: moves students of one academic year/class/section to the next
 * academic year with a new class/section, keeping (or changing) their fee category.
 *
 * - The previous enrollment is kept as history; a new enrollment is created and
 *   linked to it (promoted_from_enrollment_id) and its dues are generated.
 * - The unpaid balance of the previous year is collected either in the previous
 *   year (OLD) or in the new year as "Last Year Balance" (NEW). Chosen once per
 *   promotion; dues are never copied (see migration 032).
 * - A student who already has an enrollment in the target year cannot be promoted again.
 * - Students of the last class can be marked Passed Out instead of promoted.
 * - Class order (classes.sort_order) is kept here and suggests the next class.
 */
import { Router } from 'express';
import { z } from 'zod';
import {
  feePool as pool, withTx, one, many, h, ok, me, allow, own, audit, badRequest, today, CLASS_ORDER, ensureFeeSetup,
} from './fee.lib';
import { generateDues } from './dues.engine';
import { buildMultiRowValues, chunkArray } from '../../utils/batchSql';

export const promotionRouter = Router();

const id = z.coerce.number().int().positive();
const uuid = z.string().uuid();

/** Classes in the school's order, with sections and the class that follows each one. */
promotionRouter.get('/promotion/classes', h(async (req, res) => {
  const u = me(req);
  const rows = await many(pool, `
    SELECT c.id, c.name, c.sort_order, c.is_active,
           COALESCE((SELECT json_agg(json_build_object('id', s.id, 'name', s.name, 'is_active', s.is_active) ORDER BY s.name)
                       FROM sections s WHERE s.class_id = c.id), '[]') AS sections
      FROM classes c WHERE c.school_id = $1 ORDER BY ${CLASS_ORDER}`, [u.schoolId]);
  const orderSet = rows.length > 0 && rows.every((r) => r.sort_order !== null);
  // The class that follows is the next active one in the order
  ok(res, { classes: rows.map((r, i) => ({ ...r, nextClassId: rows.slice(i + 1).find((x) => x.is_active)?.id ?? null })), orderSet });
}));

/** Saves the class sequence, first (lowest) class first. */
promotionRouter.put('/promotion/class-order', allow(), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ classIds: z.array(uuid).min(1).max(100) }).parse(req.body);
  if (new Set(b.classIds).size !== b.classIds.length) throw badRequest('DUPLICATE_CLASS', 'A class appears twice in the order');
  await withTx(async (c) => {
    const found = await one(c, 'SELECT count(*)::int AS n FROM classes WHERE school_id = $1 AND id = ANY($2::uuid[])', [u.schoolId, b.classIds]);
    if (found.n !== b.classIds.length) throw badRequest('BAD_CLASS', 'One of the classes was not found. Reload and try again');
    await c.query('UPDATE classes SET sort_order = NULL WHERE school_id = $1', [u.schoolId]);
    await c.query(`UPDATE classes c SET sort_order = x.ord FROM unnest($2::uuid[]) WITH ORDINALITY AS x(cid, ord)
                    WHERE c.id = x.cid AND c.school_id = $1`, [u.schoolId, b.classIds]);
    await audit(c, u.schoolId, u.userId, 'CLASS_ORDER', 'classes', null, { classIds: b.classIds });
  });
  ok(res, { saved: b.classIds.length });
}));

const listQ = z.object({ fromSessionId: uuid, toSessionId: uuid, classId: uuid, sectionId: uuid.optional() });

async function checkScope(schoolId: string, q: { fromSessionId: string; toSessionId: string; classId?: string; sectionId?: string }) {
  await own(pool, 'session', q.fromSessionId, schoolId); await own(pool, 'session', q.toSessionId, schoolId);
  await own(pool, 'class', q.classId, schoolId); await own(pool, 'section', q.sectionId, schoolId);
  if (q.fromSessionId === q.toSessionId) throw badRequest('SAME_SESSION', 'From and To academic years must be different');
  const ys = await many(pool, 'SELECT id, start_date FROM academic_years WHERE id = ANY($1::uuid[])', [[q.fromSessionId, q.toSessionId]]);
  const from = ys.find((y) => y.id === q.fromSessionId); const to = ys.find((y) => y.id === q.toSessionId);
  if (String(to.start_date) <= String(from.start_date)) throw badRequest('BACKWARD', 'To academic year must be after the From academic year');
}

/**
 * Students of the From year/class/section with category and balance, and whether
 * they are already in the To year (duplicate block).
 */
promotionRouter.get('/promotion/students', h(async (req, res) => {
  const u = me(req); const q = listQ.parse(req.query);
  await checkScope(u.schoolId, q);
  ok(res, await many(pool, `
    SELECT e.id AS enrollment_id, st.id AS student_id, st.adm_no, st.name, st.father_name, st.is_active,
           sp.roll_number, s.name AS section, e.section_id, e.fee_category_id, cat.name AS category, e.exit_status,
           COALESCE(b.balance, 0) AS balance,
           te.id AS target_enrollment_id, tc.name AS target_class, ts.name AS target_section
      FROM fee_enrollments e JOIN v_fee_students st ON st.id = e.student_id JOIN student_profiles sp ON sp.id = e.student_id
      LEFT JOIN sections s ON s.id = e.section_id LEFT JOIN fee_categories cat ON cat.id = e.fee_category_id
      LEFT JOIN (SELECT enrollment_id, SUM(balance) AS balance FROM v_due_status GROUP BY enrollment_id) b ON b.enrollment_id = e.id
      LEFT JOIN fee_enrollments te ON te.student_id = e.student_id AND te.session_id = $3
      LEFT JOIN classes tc ON tc.id = te.class_id LEFT JOIN sections ts ON ts.id = te.section_id
     WHERE e.school_id = $1 AND e.session_id = $2 AND e.class_id = $4 AND ($5::uuid IS NULL OR e.section_id = $5)
     ORDER BY s.name NULLS FIRST, st.name`, [u.schoolId, q.fromSessionId, q.toSessionId, q.classId, q.sectionId ?? null]));
}));

/** Promotes the selected students (or marks them Passed Out when toClassId is null). */
promotionRouter.post('/promotion/promote', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req);
  const b = z.object({
    fromSessionId: uuid, toSessionId: uuid, fromClassId: uuid,
    toClassId: uuid.nullable(), toSectionId: uuid.nullable().optional(),
    lastYearBalanceIn: z.enum(['OLD', 'NEW']).default('OLD'),
    students: z.array(z.object({ enrollmentId: id, feeCategoryId: id.nullable().optional() })).min(1).max(1000),
  }).parse(req.body);
  await checkScope(u.schoolId, { fromSessionId: b.fromSessionId, toSessionId: b.toSessionId, classId: b.fromClassId });
  await own(pool, 'class', b.toClassId, u.schoolId); await own(pool, 'section', b.toSectionId, u.schoolId);
  if (b.toSectionId && !b.toClassId) throw badRequest('BAD_SECTION', 'Choose a class for the section');
  if (b.toClassId) {
    const cls = await one(pool, 'SELECT name, is_active FROM classes WHERE id = $1', [b.toClassId]);
    if (!cls.is_active) throw badRequest('CLASS_INACTIVE', `Class ${cls.name} is inactive in the Class & Section master`);
  }
  if (b.toSectionId) {
    const sec = await one(pool, 'SELECT class_id, name, is_active FROM sections WHERE id = $1', [b.toSectionId]);
    if (sec.class_id !== b.toClassId) throw badRequest('BAD_SECTION', 'The section does not belong to the selected class');
    if (!sec.is_active) throw badRequest('SECTION_INACTIVE', `Section ${sec.name} is inactive in the Class & Section master`);
  }
  for (const s of b.students) await own(pool, 'category', s.feeCategoryId, u.schoolId);
  const ids = b.students.map((s) => s.enrollmentId);
  if (new Set(ids).size !== ids.length) throw badRequest('DUPLICATE_STUDENT', 'A student is selected twice');

  const out = await withTx(async (c) => {
    await ensureFeeSetup(c, u.schoolId);
    const src = await many(c, `
      SELECT e.id, e.student_id, e.fee_category_id, e.exit_status, st.adm_no, st.name
        FROM fee_enrollments e JOIN v_fee_students st ON st.id = e.student_id
       WHERE e.id = ANY($1::bigint[]) AND e.school_id = $2 AND e.session_id = $3 AND e.class_id = $4
       FOR UPDATE OF e`, [ids, u.schoolId, b.fromSessionId, b.fromClassId]);
    if (src.length !== ids.length) throw badRequest('NOT_IN_CLASS', 'Some students are no longer in this class. Reload the list and try again');

    // Duplicate block: already in the To year
    const dup = await many(c, `
      SELECT st.adm_no, st.name FROM fee_enrollments te JOIN v_fee_students st ON st.id = te.student_id
       WHERE te.session_id = $1 AND te.student_id = ANY($2::uuid[]) ORDER BY st.name`, [b.toSessionId, src.map((s) => s.student_id)]);
    if (dup.length) {
      throw badRequest('ALREADY_PROMOTED', `${dup.length} student(s) are already in the To academic year: ${dup.slice(0, 5).map((d) => `${d.name} (${d.adm_no})`).join(', ')}${dup.length > 5 ? ' ...' : ''}`,
        { students: dup });
    }
    const exited = src.filter((s) => s.exit_status && s.exit_status !== 'PASSED_OUT');
    if (exited.length) {
      throw badRequest('STUDENT_EXITED', `These students have left the school (TC/Left) and cannot be promoted: ${exited.slice(0, 5).map((s) => s.name).join(', ')}`);
    }

    const cat = new Map(b.students.map((s) => [s.enrollmentId, s.feeCategoryId]));
    const toYear = await one(c, 'SELECT is_current FROM academic_years WHERE id = $1', [b.toSessionId]);

    if (!b.toClassId) {
      // Passed Out: close the previous enrollment; the student keeps the record and login as is.
      await c.query(`UPDATE fee_enrollments SET exit_status = 'PASSED_OUT', exit_date = COALESCE(exit_date, $2::date) WHERE id = ANY($1::bigint[])`, [ids, today()]);
      await audit(c, u.schoolId, u.userId, 'PROMOTE_PASSED_OUT', 'fee_enrollments', null, { ...b, count: ids.length });
      return { promoted: 0, passedOut: ids.length, dues: null };
    }

    for (const chunk of chunkArray(src, 250)) {
      const params: unknown[] = [];
      for (const s of chunk) {
        const category = cat.get(s.id) ?? s.fee_category_id;
        params.push(
          u.schoolId,
          s.student_id,
          b.toSessionId,
          b.toClassId,
          b.toSectionId ?? null,
          category,
          s.id,
          b.lastYearBalanceIn,
          u.userId
        );
      }
      const valuesSql = buildMultiRowValues(chunk.length, 9, [
        '::uuid', '::uuid', '::uuid', '::uuid', '::uuid', '::bigint', '::bigint', '', '::uuid',
      ]);
      await c.query(
        `INSERT INTO fee_enrollments (
           school_id, student_id, session_id, class_id, section_id, fee_category_id, is_new_admission,
           promoted_from_enrollment_id, last_year_balance_in, promoted_at, promoted_by
         )
         SELECT v.school_id, v.student_id, v.session_id, v.class_id, v.section_id, v.fee_category_id, FALSE,
                v.promoted_from_enrollment_id, v.last_year_balance_in, now(), v.promoted_by
           FROM (VALUES ${valuesSql}) AS v(
             school_id, student_id, session_id, class_id, section_id, fee_category_id,
             promoted_from_enrollment_id, last_year_balance_in, promoted_by
           )`,
        params
      );
    }
    if (toYear?.is_current) {
      await c.query(
        `UPDATE student_profiles
            SET current_class_id = $2, current_section_id = $3, updated_at = now()
          WHERE id = ANY($1::uuid[])`,
        [src.map((s) => s.student_id), b.toClassId, b.toSectionId ?? null]
      );
    }
    const dues = await generateDues(c, { schoolId: u.schoolId, sessionId: b.toSessionId, classId: b.toClassId });
    await audit(c, u.schoolId, u.userId, 'PROMOTE', 'fee_enrollments', null, { ...b, count: src.length });
    return { promoted: src.length, passedOut: 0, dues, currentClassUpdated: !!toYear?.is_current };
  });
  ok(res, out);
}));

/** Students of the From year who have no enrollment in the To year (not promoted). */
promotionRouter.get('/promotion/not-promoted', h(async (req, res) => {
  const u = me(req);
  const q = z.object({ fromSessionId: uuid, toSessionId: uuid, classId: uuid.optional(), sectionId: uuid.optional() }).parse(req.query);
  await checkScope(u.schoolId, q);
  ok(res, await many(pool, `
    SELECT e.id AS enrollment_id, st.adm_no, st.name, st.father_name, st.phone, c.name AS class_name, s.name AS section,
           cat.name AS category, e.exit_status, e.exit_date, COALESCE(b.balance, 0) AS balance
      FROM fee_enrollments e JOIN v_fee_students st ON st.id = e.student_id JOIN classes c ON c.id = e.class_id
      LEFT JOIN sections s ON s.id = e.section_id LEFT JOIN fee_categories cat ON cat.id = e.fee_category_id
      LEFT JOIN (SELECT enrollment_id, SUM(balance) AS balance FROM v_due_status GROUP BY enrollment_id) b ON b.enrollment_id = e.id
     WHERE e.school_id = $1 AND e.session_id = $2 AND ($4::uuid IS NULL OR e.class_id = $4) AND ($5::uuid IS NULL OR e.section_id = $5)
       AND NOT EXISTS (SELECT 1 FROM fee_enrollments te WHERE te.student_id = e.student_id AND te.session_id = $3)
     ORDER BY ${CLASS_ORDER}, s.name NULLS FIRST, st.name`, [u.schoolId, q.fromSessionId, q.toSessionId, q.classId ?? null, q.sectionId ?? null]));
}));
