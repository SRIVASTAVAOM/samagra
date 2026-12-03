/**
 * Students for fees, yearly fee enrollment and transport assignment.
 *
 * Students are SAMAGRA's Student Directory records. A fee enrollment links a
 * student to an academic year with a class, section and fee category; dues
 * are generated per enrollment. "Sync from Student Directory" creates
 * enrollments for active students using their current class and section.
 */
import { Router } from 'express';
import { z } from 'zod';
import { PoolClient } from 'pg';
import {
  feePool as pool, withTx, one, many, h, ok, me, allow, own, audit, badRequest, notFound, isoDate, ensureFeeSetup, CLASS_ORDER,
} from './fee.lib';
import { generateDues } from './dues.engine';

export const enrollmentRouter = Router();

const id = z.coerce.number().int().positive();
const uuid = z.string().uuid();
const date = z.string().regex(isoDate, 'Use YYYY-MM-DD');
const phone = z.string().regex(/^[0-9+\- ]{10,15}$/, 'Invalid phone number').optional();

async function currentYear(schoolId: string): Promise<string | null> {
  return (await one(pool, 'SELECT id FROM academic_years WHERE school_id = $1 ORDER BY is_current DESC, start_date DESC LIMIT 1', [schoolId]))?.id ?? null;
}

async function generalCategory(c: PoolClient | typeof pool, schoolId: string): Promise<number | null> {
  return (await one(c, `SELECT id FROM fee_categories WHERE school_id = $1 AND name = 'GENERAL'`, [schoolId]))?.id ?? null;
}

/** Search by admission number, name or phone; includes the fee enrollment for the year. */
enrollmentRouter.get('/students', h(async (req, res) => {
  const u = me(req);
  const q = z.object({ q: z.string().max(100).optional(), sessionId: uuid.optional(), classId: uuid.optional(),
    limit: z.coerce.number().int().min(1).max(500).default(30) }).parse(req.query);
  const sid = q.sessionId ?? await currentYear(u.schoolId);
  const term = q.q?.trim() || null;
  ok(res, await many(pool, `
    SELECT st.id, st.adm_no, st.name, st.father_name, st.phone, st.is_active, st.current_class_id, st.current_section_id,
           e.id AS enrollment_id, e.session_id, e.exit_status,
           COALESCE(ce.name, cc.name) AS class_name, COALESCE(se.name, sc.name) AS section, cat.name AS category,
           (SELECT COALESCE(SUM(b.balance),0) FROM v_student_balance b WHERE b.enrollment_id = e.id) AS balance
      FROM v_fee_students st
      LEFT JOIN fee_enrollments e ON e.student_id = st.id AND e.session_id = $2
      LEFT JOIN classes ce ON ce.id = e.class_id
      LEFT JOIN sections se ON se.id = e.section_id
      LEFT JOIN classes cc ON cc.id = st.current_class_id
      LEFT JOIN sections sc ON sc.id = st.current_section_id
      LEFT JOIN fee_categories cat ON cat.id = e.fee_category_id
      LEFT JOIN classes c ON c.id = COALESCE(e.class_id, st.current_class_id)
     WHERE st.school_id = $1
       AND ($3::text IS NULL OR st.adm_no ILIKE '%' || $3 || '%' OR st.name ILIKE '%' || $3 || '%' OR st.phone LIKE '%' || $3 || '%'
            OR st.father_name ILIKE '%' || $3 || '%')
       AND ($4::uuid IS NULL OR COALESCE(e.class_id, st.current_class_id) = $4)
     ORDER BY (st.adm_no = $3) DESC, ${CLASS_ORDER}, COALESCE(se.name, sc.name), st.name
     LIMIT $5`, [u.schoolId, sid, term, q.classId ?? null, q.limit]));
}));

enrollmentRouter.get('/students/:id', h(async (req, res) => {
  const u = me(req); const sid = uuid.parse(req.params.id);
  const st = await one(pool, 'SELECT * FROM v_fee_students WHERE id = $1 AND school_id = $2', [sid, u.schoolId]);
  if (!st) throw notFound('Student');
  const enrollments = await many(pool, `
    SELECT e.*, y.label AS session_name, c.name AS class_name, s.name AS section, cat.name AS category
      FROM fee_enrollments e JOIN academic_years y ON y.id = e.session_id JOIN classes c ON c.id = e.class_id
      LEFT JOIN sections s ON s.id = e.section_id LEFT JOIN fee_categories cat ON cat.id = e.fee_category_id
     WHERE e.student_id = $1 ORDER BY y.start_date DESC`, [sid]);
  const transport = await many(pool, `
    SELECT t.id, t.enrollment_id, ts.id AS stop_id, ts.name AS stop, r.name AS route, b.bus_no, ts.monthly_fare,
           f.code AS from_period, tp.code AS to_period
      FROM student_transport t JOIN fee_enrollments e ON e.id = t.enrollment_id
      JOIN transport_stops ts ON ts.id = t.stop_id JOIN transport_routes r ON r.id = ts.route_id
      LEFT JOIN buses b ON b.id = r.bus_id JOIN fee_periods f ON f.id = t.from_period_id
      LEFT JOIN fee_periods tp ON tp.id = t.to_period_id
     WHERE e.student_id = $1 ORDER BY t.id`, [sid]);
  ok(res, { ...st, enrollments, transport });
}));

/**
 * Fee sync for one session. Students of that session get their dues created from
 * the fee structure. Only students who are in no session at all are added to it;
 * a student of another session comes in only by Admission or Promote Class.
 * In the current session, records without any receipt follow a class or section
 * change made in Student List (an old session keeps the class it had).
 */
enrollmentRouter.post('/enrollments/sync', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ sessionId: uuid, classId: uuid.optional() }).parse(req.body);
  await own(pool, 'session', b.sessionId, u.schoolId); await own(pool, 'class', b.classId, u.schoolId);
  const out = await withTx(async (c) => {
    await ensureFeeSetup(c, u.schoolId);
    const periods = await one(c, 'SELECT count(*)::int AS n FROM fee_periods WHERE session_id = $1', [b.sessionId]);
    if (!periods.n) throw badRequest('NO_PERIODS', 'Set up the billing months for this academic year first');
    const general = await generalCategory(c, u.schoolId);
    const added = await c.query(`
      INSERT INTO fee_enrollments (school_id, student_id, session_id, class_id, section_id, fee_category_id, is_new_admission)
      SELECT $1, st.id, $2, st.current_class_id, st.current_section_id, $4,
             COALESCE(sp.admission_date >= y.start_date, FALSE)
        FROM v_fee_students st JOIN student_profiles sp ON sp.id = st.id JOIN academic_years y ON y.id = $2
       WHERE st.school_id = $1 AND st.is_active AND st.current_class_id IS NOT NULL
         AND ($3::uuid IS NULL OR st.current_class_id = $3)
         AND NOT EXISTS (SELECT 1 FROM fee_enrollments x WHERE x.student_id = st.id)
      ON CONFLICT (student_id, session_id) DO NOTHING`, [u.schoolId, b.sessionId, b.classId ?? null, general]);
    const moved = await c.query(`
      UPDATE fee_enrollments e SET class_id = st.current_class_id, section_id = st.current_section_id
        FROM v_fee_students st
       WHERE e.student_id = st.id AND e.session_id = $2 AND e.school_id = $1 AND e.exit_status IS NULL
         AND st.current_class_id IS NOT NULL AND ($3::uuid IS NULL OR st.current_class_id = $3)
         AND (e.class_id <> st.current_class_id OR e.section_id IS DISTINCT FROM st.current_section_id)
         AND NOT EXISTS (SELECT 1 FROM receipts r WHERE r.enrollment_id = e.id)
         AND EXISTS (SELECT 1 FROM academic_years y WHERE y.id = $2 AND y.is_current)`, [u.schoolId, b.sessionId, b.classId ?? null]);
    const dues = await generateDues(c, { schoolId: u.schoolId, sessionId: b.sessionId, classId: b.classId ?? null });
    await audit(c, u.schoolId, u.userId, 'ENROLL_SYNC', 'fee_enrollments', null, { ...b, added: added.rowCount, moved: moved.rowCount });
    return { added: added.rowCount ?? 0, updated: moved.rowCount ?? 0, dues };
  });
  ok(res, out);
}));

/** Enrolls a student for a year, or changes class/section/category, then re-syncs dues. */
enrollmentRouter.put('/students/:id/enrollment', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req); const sid = uuid.parse(req.params.id);
  await own(pool, 'student', sid, u.schoolId);
  const b = z.object({ sessionId: uuid, classId: uuid, sectionId: uuid.nullable().optional(), feeCategoryId: id.optional(),
    isNewAdmission: z.boolean().default(false) }).parse(req.body);
  await own(pool, 'session', b.sessionId, u.schoolId); await own(pool, 'class', b.classId, u.schoolId);
  await own(pool, 'section', b.sectionId, u.schoolId); await own(pool, 'category', b.feeCategoryId, u.schoolId);
  const out = await withTx(async (c) => {
    const e = await one(c, `
      INSERT INTO fee_enrollments (school_id, student_id, session_id, class_id, section_id, fee_category_id, is_new_admission)
      VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (student_id, session_id) DO UPDATE SET class_id = EXCLUDED.class_id, section_id = EXCLUDED.section_id,
        fee_category_id = EXCLUDED.fee_category_id, is_new_admission = EXCLUDED.is_new_admission
      RETURNING *`, [u.schoolId, sid, b.sessionId, b.classId, b.sectionId ?? null, b.feeCategoryId ?? await generalCategory(c, u.schoolId), b.isNewAdmission]);
    const dues = await generateDues(c, { schoolId: u.schoolId, sessionId: b.sessionId, enrollmentId: e.id });
    await audit(c, u.schoolId, u.userId, 'ENROLL', 'fee_enrollments', e.id, b);
    return { enrollment: e, dues };
  });
  ok(res, out);
}));

/** Withdrawal (TC/LEFT): unpaid dues from the given period onward are voided. */
enrollmentRouter.post('/enrollments/:id/exit', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req); const eid = id.parse(req.params.id);
  await own(pool, 'enrollment', eid, u.schoolId);
  const b = z.object({ status: z.enum(['TC', 'LEFT', 'PASSED_OUT']), leftDate: date, fromPeriodId: id }).parse(req.body);
  await own(pool, 'period', b.fromPeriodId, u.schoolId);
  const out = await withTx(async (c) => {
    const e = await one(c, 'SELECT session_id FROM fee_enrollments WHERE id = $1', [eid]);
    const per = await one(c, 'SELECT session_id FROM fee_periods WHERE id = $1', [b.fromPeriodId]);
    if (per.session_id !== e.session_id) throw badRequest('BAD_PERIOD', 'The month does not belong to this academic year');
    await c.query('UPDATE fee_enrollments SET exit_period_id = $2, exit_status = $3, exit_date = $4 WHERE id = $1', [eid, b.fromPeriodId, b.status, b.leftDate]);
    const dues = await generateDues(c, { schoolId: u.schoolId, sessionId: e.session_id, enrollmentId: eid });
    await audit(c, u.schoolId, u.userId, 'STUDENT_EXIT', 'fee_enrollments', eid, b);
    return { status: b.status, dues };
  });
  ok(res, out);
}));

// =================== TRANSPORT ===================
enrollmentRouter.get('/transport', h(async (req, res) => {
  const u = me(req); const sid = uuid.parse(req.query.sessionId);
  await own(pool, 'session', sid, u.schoolId);
  ok(res, {
    buses: await many(pool, 'SELECT * FROM buses WHERE school_id = $1 ORDER BY bus_no', [u.schoolId]),
    routes: await many(pool, `SELECT r.*, b.bus_no FROM transport_routes r LEFT JOIN buses b ON b.id = r.bus_id WHERE r.session_id = $1 ORDER BY r.name`, [sid]),
    stops: await many(pool, `SELECT t.*, r.name AS route,
                                    (SELECT count(DISTINCT st.enrollment_id)::int FROM student_transport st WHERE st.stop_id = t.id) AS students
                               FROM transport_stops t JOIN transport_routes r ON r.id = t.route_id WHERE r.session_id = $1 ORDER BY r.name, t.name`, [sid]),
  });
}));

enrollmentRouter.post('/transport/buses', allow(), h(async (req, res) => {
  const b = z.object({ busNo: z.string().trim().min(1).max(30), driverName: z.string().max(100).optional(), driverPhone: phone,
    capacity: z.number().int().positive().optional() }).parse(req.body);
  ok(res, await one(pool, 'INSERT INTO buses (school_id, bus_no, driver_name, driver_phone, capacity) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [me(req).schoolId, b.busNo.toUpperCase(), b.driverName ?? null, b.driverPhone ?? null, b.capacity ?? null]), 201);
}));

enrollmentRouter.post('/transport/routes', allow(), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ sessionId: uuid, busId: id.optional(), name: z.string().trim().min(1).max(100),
    stops: z.array(z.object({ name: z.string().trim().min(1).max(100), monthlyFare: z.number().min(0) })).default([]) }).parse(req.body);
  await own(pool, 'session', b.sessionId, u.schoolId); await own(pool, 'bus', b.busId, u.schoolId);
  ok(res, await withTx(async (c) => {
    const r = await one(c, 'INSERT INTO transport_routes (session_id, bus_id, name) VALUES ($1,$2,$3) RETURNING *', [b.sessionId, b.busId ?? null, b.name.toUpperCase()]);
    const stops = [];
    for (const s of b.stops) stops.push(await one(c, 'INSERT INTO transport_stops (route_id, name, monthly_fare) VALUES ($1,$2,$3) RETURNING *', [r.id, s.name.toUpperCase(), s.monthlyFare]));
    return { ...r, stops };
  }), 201);
}));

enrollmentRouter.post('/transport/routes/:id/stops', allow(), h(async (req, res) => {
  const u = me(req); const rid = id.parse(req.params.id);
  await own(pool, 'route', rid, u.schoolId);
  const b = z.object({ name: z.string().trim().min(1).max(100), monthlyFare: z.number().min(0) }).parse(req.body);
  ok(res, await one(pool, 'INSERT INTO transport_stops (route_id, name, monthly_fare) VALUES ($1,$2,$3) RETURNING *', [rid, b.name.toUpperCase(), b.monthlyFare]), 201);
}));

/** Changes a stop fare and updates unpaid transport dues of students on that stop. */
enrollmentRouter.patch('/transport/stops/:id', allow(), h(async (req, res) => {
  const u = me(req); const stopId = id.parse(req.params.id);
  await own(pool, 'stop', stopId, u.schoolId);
  const b = z.object({ monthlyFare: z.number().min(0) }).parse(req.body);
  const out = await withTx(async (c) => {
    await c.query('UPDATE transport_stops SET monthly_fare = $2 WHERE id = $1', [stopId, b.monthlyFare]);
    const ens = await many(c, `SELECT DISTINCT e.id, e.session_id FROM student_transport t JOIN fee_enrollments e ON e.id = t.enrollment_id WHERE t.stop_id = $1`, [stopId]);
    const conflicts = [];
    for (const e of ens) conflicts.push(...(await generateDues(c, { schoolId: u.schoolId, sessionId: e.session_id, enrollmentId: e.id })).conflicts);
    await audit(c, u.schoolId, u.userId, 'STOP_FARE', 'transport_stops', stopId, b);
    return { students: ens.length, conflicts };
  });
  ok(res, out);
}));

/**
 * Assigns a stop from `fromPeriodId`. Any assignment still running at that point is
 * closed at the previous period. stopId = null discontinues transport.
 */
enrollmentRouter.post('/transport/assign', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ enrollmentId: id, stopId: id.nullable(), fromPeriodId: id, toPeriodId: id.optional() }).parse(req.body);
  await own(pool, 'enrollment', b.enrollmentId, u.schoolId);
  await own(pool, 'stop', b.stopId, u.schoolId); await own(pool, 'period', b.fromPeriodId, u.schoolId); await own(pool, 'period', b.toPeriodId, u.schoolId);
  const out = await withTx(async (c) => {
    const e = await one(c, 'SELECT session_id FROM fee_enrollments WHERE id = $1', [b.enrollmentId]);
    const from = await one(c, 'SELECT session_id, sort_order FROM fee_periods WHERE id = $1', [b.fromPeriodId]);
    if (from.session_id !== e.session_id) throw badRequest('BAD_PERIOD', "The month does not belong to the student's academic year");
    if (b.stopId) {
      const st = await one(c, 'SELECT r.session_id FROM transport_stops t JOIN transport_routes r ON r.id = t.route_id WHERE t.id = $1', [b.stopId]);
      if (st.session_id !== e.session_id) throw badRequest('BAD_STOP', 'This stop belongs to a route of another academic year');
    }
    // Close (or drop) assignments that overlap the new start period
    const prev = await one(c, 'SELECT id FROM fee_periods WHERE session_id = $1 AND sort_order = $2', [e.session_id, from.sort_order - 1]);
    const open = await many(c, `
      SELECT t.id, f.sort_order AS from_sort FROM student_transport t JOIN fee_periods f ON f.id = t.from_period_id
      LEFT JOIN fee_periods tp ON tp.id = t.to_period_id
      WHERE t.enrollment_id = $1 AND (tp.id IS NULL OR tp.sort_order >= $2)`, [b.enrollmentId, from.sort_order]);
    for (const o of open) {
      if (o.from_sort >= from.sort_order || !prev) await c.query('DELETE FROM student_transport WHERE id = $1', [o.id]);
      else await c.query('UPDATE student_transport SET to_period_id = $2 WHERE id = $1', [o.id, prev.id]);
    }
    if (b.stopId) {
      await c.query('INSERT INTO student_transport (enrollment_id, stop_id, from_period_id, to_period_id) VALUES ($1,$2,$3,$4)',
        [b.enrollmentId, b.stopId, b.fromPeriodId, b.toPeriodId ?? null]);
    }
    const dues = await generateDues(c, { schoolId: u.schoolId, sessionId: e.session_id, enrollmentId: b.enrollmentId });
    await audit(c, u.schoolId, u.userId, 'TRANSPORT_ASSIGN', 'student_transport', b.enrollmentId, b);
    return { dues };
  });
  ok(res, out);
}));
