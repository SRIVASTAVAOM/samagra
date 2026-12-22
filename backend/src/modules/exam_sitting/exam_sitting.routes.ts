/**
 * Academics > Exam Sitting Arrangement (/api/v1/exam-sitting). Admin only; limited admins need the
 * "/academics/exam-sitting" menu, and Super Admin must have turned the module on.
 *
 *   Start   GET /context
 *   Rooms   POST /rooms · PUT /rooms/:id · DELETE /rooms/:id
 *   Exams   GET /exams · POST /exams · GET/PUT/DELETE /exams/:id · PUT /exams/:id/papers
 *   Seats   GET /exams/:id/need · POST /exams/:id/generate · GET /plans/:id · POST /plans/:id/move · POST /plans/:id/fix
 *   Duty    GET /exams/:id/duties · POST /exams/:id/duties/generate · PUT /exams/:id/duties
 *   Roll    GET /roll-numbers · PUT /roll-numbers
 *   Log     GET /logs
 *
 * Reads:  academic_years, classes, sections, subjects, student_profiles, users, fee_enrollments, v_due_status,
 *         staff_profiles, staff_leaves
 * Writes: exam_sitting_* tables; student_profiles.roll_number only in PUT /roll-numbers
 */
import { Router } from 'express';
import { z } from 'zod';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { AuthenticatedRequest } from '../../types/auth.types';
import { AppError, badRequest, CLASS_ORDER, conflict, Db, feeErrorHandler, feePool as pool, h, many, notFound, ok, one, today, withTx } from '../fees/fee.lib';
import { dateStr, examBody, papersBody, rollBody, rollErrors, roomBody, seatBody, shiftNo } from './exam_sitting.schema';
import { capacity, conflictsOf, isSeat, makeDuties, makeSeating, Placed, Room, Seat, Student } from './seating';

const router = Router();
router.use(authenticateToken, requireRole(['ADMIN']));

const idParam = z.coerce.number().int().positive();
const uuid = z.string().uuid();

interface User { userId: string; schoolId: string; identifier: string }
function userOf(req: AuthenticatedRequest): User {
  const u = req.user;
  if (!u) throw new AppError(401, 'UNAUTHORIZED', 'Please sign in');
  if (!u.schoolId) throw new AppError(403, 'FORBIDDEN', 'No school is linked to this account');
  return { userId: u.userId, schoolId: u.schoolId, identifier: u.identifier };
}
const log = (db: Db, u: User, action: string, message: string, examId: number | null = null, details: unknown = null) =>
  db.query('INSERT INTO exam_sitting_logs (school_id, exam_id, user_id, user_identifier, action, message, details) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)',
    [u.schoolId, examId, u.userId, u.identifier, action, message.slice(0, 500), details === null ? null : JSON.stringify(details)]);
/** One change of an exam at a time */
const lockExam = (db: Db, id: number) => db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`exam-sitting:${id}`]);

async function currentYear(db: Db, schoolId: string): Promise<{ id: string; label: string }> {
  const y = await one(db, 'SELECT id, label FROM academic_years WHERE school_id = $1 AND is_current LIMIT 1', [schoolId]);
  if (!y) throw badRequest('NO_SESSION', 'No current session is set. Set it in Masters > Session.');
  return y;
}

const ROOM = 'id, name, row_count AS "rows", line_count AS lines, desk_seats AS seats, blocked, is_active';
const roomsOf = (db: Db, schoolId: string, all = false) => many<Room & { is_active: boolean }>(db, `SELECT ${ROOM} FROM exam_sitting_rooms WHERE school_id = $1 ${all ? '' : 'AND is_active'} ORDER BY sort_order, id`, [schoolId]);

const ROLL_ORDER = `NULLIF(LEFT(regexp_replace(COALESCE(sp.roll_number, ''), '\\D', '', 'g'), 9), '')::int NULLS LAST, sp.roll_number, sp.first_name, sp.last_name, sp.admission_number`;
interface Kid { id: string; class_id: string; section_id: string | null; class_name: string; section_name: string | null; roll_no: string | null; adm_no: string; name: string; father: string | null; first_name: string; last_name: string }
/** Students of the session who have not left, in class and roll number order. */
const kidsOf = (db: Db, schoolId: string, yearId: string, classIds: string[] | null = null) => many<Kid>(db, `
  SELECT sp.id, e.class_id, e.section_id, c.name AS class_name, s.name AS section_name, NULLIF(TRIM(sp.roll_number), '') AS roll_no, sp.admission_number AS adm_no,
         TRIM(CONCAT(sp.first_name, ' ', sp.last_name)) AS name, sp.father_name AS father, sp.first_name, sp.last_name
    FROM fee_enrollments e JOIN student_profiles sp ON sp.id = e.student_id JOIN users u ON u.id = sp.user_id
    JOIN classes c ON c.id = e.class_id LEFT JOIN sections s ON s.id = e.section_id
   WHERE e.school_id = $1 AND e.session_id = $2 AND ($3::uuid[] IS NULL OR e.class_id = ANY($3::uuid[]))
     AND e.exit_status IS NULL AND sp.is_active = TRUE AND u.is_active = TRUE
   ORDER BY ${CLASS_ORDER}, s.name NULLS FIRST, ${ROLL_ORDER}`, [schoolId, yearId, classIds]);

const staffOf = (db: Db, schoolId: string) => many<{ id: string; name: string; designation: string | null; teaches: boolean }>(db, `
  SELECT sp.id, TRIM(CONCAT(sp.first_name, ' ', sp.last_name)) AS name, sp.designation,
         EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.name IN ('TEACHER', 'COORDINATOR')) AS teaches
    FROM staff_profiles sp JOIN users u ON u.id = sp.user_id
   WHERE u.school_id = $1 AND COALESCE(sp.is_active, TRUE) AND COALESCE(u.is_active, TRUE) ORDER BY name`, [schoolId]);

// =================== START ===================

router.get('/context', h(async (req, res) => {
  const u = userOf(req);
  const year = await currentYear(pool, u.schoolId);
  const [classes, rooms, staff, subjects] = await Promise.all([
    many(pool, `
      SELECT c.id, c.name, COALESCE(json_agg(json_build_object('id', s.id, 'name', s.name, 'students', COALESCE(n.k, 0), 'noRoll', COALESCE(n.no_roll, 0)) ORDER BY s.name) FILTER (WHERE s.id IS NOT NULL), '[]') AS sections,
             (SELECT count(*)::int FROM fee_enrollments e JOIN student_profiles sp ON sp.id = e.student_id JOIN users x ON x.id = sp.user_id
               WHERE e.session_id = $2 AND e.class_id = c.id AND e.exit_status IS NULL AND sp.is_active AND x.is_active) AS students
        FROM classes c LEFT JOIN sections s ON s.class_id = c.id AND s.is_active
        LEFT JOIN LATERAL (SELECT count(*)::int AS k, count(*) FILTER (WHERE COALESCE(TRIM(sp.roll_number), '') = '')::int AS no_roll
                             FROM fee_enrollments e JOIN student_profiles sp ON sp.id = e.student_id JOIN users x ON x.id = sp.user_id
                            WHERE e.session_id = $2 AND e.class_id = c.id AND e.section_id = s.id AND e.exit_status IS NULL AND sp.is_active AND x.is_active) n ON TRUE
       WHERE c.school_id = $1 AND c.is_active GROUP BY c.id ORDER BY ${CLASS_ORDER}`, [u.schoolId, year.id]),
    roomsOf(pool, u.schoolId), staffOf(pool, u.schoolId),
    many(pool, 'SELECT DISTINCT name FROM subjects WHERE school_id = $1 AND COALESCE(is_active, TRUE) ORDER BY name', [u.schoolId]),
  ]);
  ok(res, { year, today: today(), classes, rooms, staff, subjects: subjects.map((s) => s.name) });
}));

// =================== ROOMS ===================

async function nameFree(db: Db, schoolId: string, name: string, id = 0) {
  if (await one(db, 'SELECT 1 AS x FROM exam_sitting_rooms WHERE school_id = $1 AND lower(name) = lower($2) AND is_active AND id <> $3', [schoolId, name, id])) throw badRequest('SAME_NAME', `There is already a room "${name}"`);
}

router.post('/rooms', h(async (req, res) => {
  const u = userOf(req);
  const b = roomBody.parse(req.body);
  const row = await withTx(async (c) => {
    await nameFree(c, u.schoolId, b.name);
    const r = await one(c, `INSERT INTO exam_sitting_rooms (school_id, name, row_count, line_count, desk_seats, blocked, sort_order)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM exam_sitting_rooms WHERE school_id = $1)) RETURNING ${ROOM}`, [u.schoolId, b.name, b.rows, b.lines, b.seats, JSON.stringify(b.blocked)]);
    await log(c, u, 'ROOM', `Added room ${b.name}: ${capacity({ ...b, id: 0 })} seats`);
    return r;
  });
  ok(res, row, 201);
}));

/** Seats of current and coming exams that a room change would take away. */
async function dropSeats(c: Db, u: User, id: number, keep: ((s: Seat) => boolean) | null, confirm: boolean, name: string) {
  const seats = await many<{ plan_id: number; student_id: string; row: number; line: number; seat: number; exam: string }>(c, `
    SELECT s.plan_id, s.student_id, s.row_no AS "row", s.line_no AS line, s.seat_no AS seat, x.name AS exam FROM exam_sitting_seats s JOIN exam_sitting_plans p ON p.id = s.plan_id JOIN exam_sitting_exams x ON x.id = p.exam_id
     WHERE s.room_id = $1 AND x.school_id = $2`, [id, u.schoolId]);
  const lost = seats.filter((s) => !keep || !keep({ roomId: id, row: s.row, line: s.line, seat: s.seat }));
  if (lost.length && !confirm) throw conflict('SEATS_USED', `${lost.length} seats of ${name} are used in ${[...new Set(lost.map((s) => s.exam))].join(', ')}. These students will need a new seat.`);
  if (lost.length) await c.query('DELETE FROM exam_sitting_seats s USING UNNEST($1::bigint[], $2::uuid[]) AS n(p, k) WHERE s.plan_id = n.p AND s.student_id = n.k', [lost.map((s) => s.plan_id), lost.map((s) => s.student_id)]);
  const fixed = await many<{ exam_id: number; student_id: string; row: number; line: number; seat: number }>(c, 'SELECT exam_id, student_id, row_no AS "row", line_no AS line, seat_no AS seat FROM exam_sitting_fixed WHERE room_id = $1', [id]);
  for (const f of fixed) if (!keep || !keep({ roomId: id, row: f.row, line: f.line, seat: f.seat })) await c.query('DELETE FROM exam_sitting_fixed WHERE exam_id = $1 AND student_id = $2', [f.exam_id, f.student_id]);
  return lost.length;
}

router.put('/rooms/:id', h(async (req, res) => {
  const u = userOf(req);
  const id = idParam.parse(req.params.id), b = roomBody.parse(req.body);
  await withTx(async (c) => {
    const old = await one(c, 'SELECT name FROM exam_sitting_rooms WHERE id = $1 AND school_id = $2 AND is_active FOR UPDATE', [id, u.schoolId]);
    if (!old) throw notFound('Room');
    await nameFree(c, u.schoolId, b.name, id);
    const lost = await dropSeats(c, u, id, (s) => isSeat({ ...b, id }, s), b.confirm, old.name);
    await c.query('UPDATE exam_sitting_rooms SET name = $2, row_count = $3, line_count = $4, desk_seats = $5, blocked = $6::jsonb WHERE id = $1', [id, b.name, b.rows, b.lines, b.seats, JSON.stringify(b.blocked)]);
    await log(c, u, 'ROOM', `Changed room ${b.name}: ${capacity({ ...b, id })} seats${lost ? `, ${lost} students lost their seat` : ''}`);
  });
  ok(res, { saved: true });
}));

router.delete('/rooms/:id', h(async (req, res) => {
  const u = userOf(req);
  const id = idParam.parse(req.params.id);
  await withTx(async (c) => {
    const r = await one(c, 'SELECT name FROM exam_sitting_rooms WHERE id = $1 AND school_id = $2 AND is_active FOR UPDATE', [id, u.schoolId]);
    if (!r) throw notFound('Room');
    await dropSeats(c, u, id, null, req.query.confirm === '1', r.name);
    await c.query('DELETE FROM exam_sitting_duties WHERE room_id = $1', [id]);
    await c.query('UPDATE exam_sitting_exams SET room_ids = array_remove(room_ids, $1::bigint) WHERE school_id = $2', [id, u.schoolId]);
    await c.query('DELETE FROM exam_sitting_rooms WHERE id = $1', [id]);
    await log(c, u, 'ROOM', `Removed room ${r.name}`);
  });
  ok(res, { deleted: true });
}));

// =================== EXAMS AND DATE SHEET ===================

interface Exam { id: number; name: string; academic_year_id: string; seat_mode: 'FIXED' | 'DAILY'; fill_mode: 'FEWEST' | 'SPREAD'; shifts: Array<{ name: string; start: string; end: string }>; room_ids: number[]; duty_per_room: number; duty_staff: string[] }
interface Paper { date: string; shift: number; class_id: string; section_id: string | null; subject: string }
async function examOf(db: Db, schoolId: string, id: number): Promise<Exam> {
  const e = await one<Exam>(db, `SELECT id, name, academic_year_id, seat_mode, fill_mode, shifts, ARRAY(SELECT x::int FROM UNNEST(room_ids) x) AS room_ids, duty_per_room, duty_staff
                                   FROM exam_sitting_exams WHERE id = $1 AND school_id = $2`, [id, schoolId]);
  if (!e) throw notFound('Exam');
  return e;
}
const papersOf = (db: Db, examId: number) => many<Paper>(db, 'SELECT exam_date AS date, shift, class_id, section_id, subject FROM exam_sitting_papers WHERE exam_id = $1 ORDER BY exam_date, shift', [examId]);
const sits = (p: Paper, k: { class_id: string; section_id: string | null }) => p.class_id === k.class_id && (!p.section_id || p.section_id === k.section_id);

router.get('/exams', h(async (req, res) => {
  const u = userOf(req);
  const year = await currentYear(pool, u.schoolId);
  ok(res, await many(pool, `
    SELECT x.id, x.name, x.seat_mode, (SELECT MIN(exam_date) FROM exam_sitting_papers WHERE exam_id = x.id) AS from_date, (SELECT MAX(exam_date) FROM exam_sitting_papers WHERE exam_id = x.id) AS to_date,
           (SELECT count(*)::int FROM exam_sitting_papers WHERE exam_id = x.id) AS papers, cardinality(x.room_ids) AS rooms,
           (SELECT count(DISTINCT s.student_id)::int FROM exam_sitting_seats s JOIN exam_sitting_plans p ON p.id = s.plan_id WHERE p.exam_id = x.id) AS seated
      FROM exam_sitting_exams x WHERE x.school_id = $1 AND x.academic_year_id = $2 ORDER BY x.created_at DESC`, [u.schoolId, year.id]));
}));

router.post('/exams', h(async (req, res) => {
  const u = userOf(req);
  const b = z.object({ name: z.string().trim().min(1, 'Exam name is required').max(100) }).parse(req.body);
  const row = await withTx(async (c) => {
    const year = await currentYear(c, u.schoolId);
    const staff = (await staffOf(c, u.schoolId)).filter((s) => s.teaches).map((s) => s.id);
    const r = await one(c, `INSERT INTO exam_sitting_exams (school_id, academic_year_id, name, shifts, room_ids, duty_staff, created_by)
      VALUES ($1, $2, $3, $4::jsonb, ARRAY(SELECT id FROM exam_sitting_rooms WHERE school_id = $1 AND is_active ORDER BY sort_order, id), $5::uuid[], $6) RETURNING id`,
      [u.schoolId, year.id, b.name, JSON.stringify([{ name: 'Morning', start: '09:00', end: '12:00' }]), staff, u.userId]);
    await log(c, u, 'EXAM', `Made exam "${b.name}"`, r.id);
    return r;
  });
  ok(res, row, 201);
}));

router.get('/exams/:id', h(async (req, res) => {
  const u = userOf(req);
  const id = idParam.parse(req.params.id);
  const exam = await examOf(pool, u.schoolId, id);
  const [papers, plans] = await Promise.all([papersOf(pool, id), many(pool, `
    SELECT p.id, p.exam_date AS date, p.shift, p.made_at, (SELECT count(*)::int FROM exam_sitting_seats WHERE plan_id = p.id) AS seated FROM exam_sitting_plans p WHERE p.exam_id = $1 ORDER BY p.exam_date NULLS FIRST, p.shift`, [id])]);
  ok(res, { ...exam, papers, plans });
}));

router.put('/exams/:id', h(async (req, res) => {
  const u = userOf(req);
  const id = idParam.parse(req.params.id), b = examBody.parse(req.body);
  await withTx(async (c) => {
    await lockExam(c, id);
    const old = await examOf(c, u.schoolId, id);
    const rooms = new Set((await roomsOf(c, u.schoolId)).map((r) => r.id)), staff = new Set((await staffOf(c, u.schoolId)).map((s) => s.id));
    if (b.roomIds.some((r) => !rooms.has(r))) throw badRequest('BAD_ROOM', 'A chosen room does not exist any more. Refresh the page.');
    const late = await one(c, 'SELECT MAX(shift) AS m FROM exam_sitting_papers WHERE exam_id = $1', [id]);
    if (late.m && late.m > b.shifts.length) throw badRequest('SHIFT_USED', `Shift ${late.m} has papers in the date sheet. Remove them first.`);
    await c.query('UPDATE exam_sitting_exams SET name = $2, seat_mode = $3, fill_mode = $4, shifts = $5::jsonb, room_ids = $6::bigint[], duty_per_room = $7, duty_staff = $8::uuid[], updated_at = now() WHERE id = $1',
      [id, b.name, b.seatMode, b.fillMode, JSON.stringify(b.shifts), [...new Set(b.roomIds)], b.dutyPerRoom, [...new Set(b.dutyStaff)].filter((s) => staff.has(s))]);
    // Seatings of the other kind have no meaning any more
    if (old.seat_mode !== b.seatMode) await c.query('DELETE FROM exam_sitting_plans WHERE exam_id = $1', [id]);
    await log(c, u, 'EXAM', `Changed settings of "${b.name}"${old.seat_mode !== b.seatMode ? '; the old seating was removed' : ''}`, id);
  });
  ok(res, { saved: true });
}));

router.delete('/exams/:id', h(async (req, res) => {
  const u = userOf(req);
  const id = idParam.parse(req.params.id);
  await withTx(async (c) => {
    await lockExam(c, id);
    const e = await examOf(c, u.schoolId, id);
    await c.query('DELETE FROM exam_sitting_exams WHERE id = $1', [id]);
    await log(c, u, 'EXAM', `Deleted exam "${e.name}"`, id);
  });
  ok(res, { deleted: true });
}));

router.put('/exams/:id/papers', h(async (req, res) => {
  const u = userOf(req);
  const id = idParam.parse(req.params.id), { papers } = papersBody.parse(req.body);
  await withTx(async (c) => {
    await lockExam(c, id);
    const e = await examOf(c, u.schoolId, id);
    if (papers.some((p) => p.shift > e.shifts.length)) throw badRequest('BAD_SHIFT', 'A paper is in a shift that this exam does not have');
    const known = await many(c, 'SELECT c.id AS class_id, s.id AS section_id FROM classes c LEFT JOIN sections s ON s.class_id = c.id WHERE c.school_id = $1', [u.schoolId]);
    if (papers.some((p) => !known.some((k) => k.class_id === p.classId && (!p.sectionId || k.section_id === p.sectionId)))) throw badRequest('BAD_CLASS', 'A class in the date sheet is not in this school');
    await c.query('DELETE FROM exam_sitting_papers WHERE exam_id = $1', [id]);
    if (papers.length) await c.query(`INSERT INTO exam_sitting_papers (exam_id, exam_date, shift, class_id, section_id, subject)
      SELECT $1::bigint, d, s, k, x, t FROM UNNEST($2::date[], $3::int[], $4::uuid[], $5::uuid[], $6::text[]) AS n(d, s, k, x, t)`,
      [id, papers.map((p) => p.date), papers.map((p) => p.shift), papers.map((p) => p.classId), papers.map((p) => p.sectionId), papers.map((p) => p.subject)]);
    // Daily seatings and duties of dates that are gone
    await c.query('DELETE FROM exam_sitting_plans p WHERE p.exam_id = $1 AND NOT EXISTS (SELECT 1 FROM exam_sitting_papers q WHERE q.exam_id = p.exam_id AND q.shift = p.shift AND (p.exam_date IS NULL OR q.exam_date = p.exam_date))', [id]);
    await c.query('DELETE FROM exam_sitting_duties d WHERE d.exam_id = $1 AND NOT EXISTS (SELECT 1 FROM exam_sitting_papers q WHERE q.exam_id = d.exam_id AND q.shift = d.shift AND q.exam_date = d.exam_date)', [id]);
    await log(c, u, 'DATE_SHEET', `Saved the date sheet of "${e.name}": ${papers.length} papers`, id);
  });
  ok(res, { saved: papers.length });
}));

// =================== SEATING ===================

/** The seatings an exam needs: one per shift, or one per date and shift. */
function sittingsOf(e: Exam, papers: Paper[]): Array<{ date: string | null; shift: number; papers: Paper[] }> {
  const out = new Map<string, { date: string | null; shift: number; papers: Paper[] }>();
  for (const p of papers) {
    const date = e.seat_mode === 'DAILY' ? p.date : null, k = `${date ?? ''}|${p.shift}`;
    if (!out.has(k)) out.set(k, { date, shift: p.shift, papers: [] });
    out.get(k)!.papers.push(p);
  }
  return [...out.values()].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.shift - b.shift);
}
const examRooms = async (db: Db, schoolId: string, e: Exam) => (await roomsOf(db, schoolId)).filter((r) => e.room_ids.includes(r.id));

router.get('/exams/:id/need', h(async (req, res) => {
  const u = userOf(req);
  const e = await examOf(pool, u.schoolId, idParam.parse(req.params.id));
  const [papers, rooms, kids, plans] = await Promise.all([papersOf(pool, e.id), examRooms(pool, u.schoolId, e), kidsOf(pool, u.schoolId, e.academic_year_id),
    many(pool, 'SELECT p.id, p.exam_date AS date, p.shift, ARRAY(SELECT student_id FROM exam_sitting_seats WHERE plan_id = p.id) AS seated FROM exam_sitting_plans p WHERE p.exam_id = $1', [e.id])]);
  const seats = rooms.reduce((n, r) => n + capacity(r), 0);
  ok(res, {
    seats,
    sittings: sittingsOf(e, papers).map((s) => {
      const mine = kids.filter((k) => s.papers.some((p) => sits(p, k)));
      const per = new Map<string, number>();
      for (const k of mine) per.set(k.class_name, (per.get(k.class_name) ?? 0) + 1);
      const plan = plans.find((p) => p.date === s.date && p.shift === s.shift), seated = new Set<string>(plan?.seated ?? []);
      return { date: s.date, shift: s.shift, planId: plan?.id ?? null, students: mine.length, noRoll: mine.filter((k) => !k.roll_no).length, unseated: mine.filter((k) => !seated.has(k.id)).length, classes: [...per].map(([name, students]) => ({ name, students })) };
    }),
  });
}));

router.post('/exams/:id/generate', h(async (req, res) => {
  const u = userOf(req);
  const id = idParam.parse(req.params.id);
  // onlyMissing: seated students stay, only students without a seat are placed
  const b = z.object({ date: dateStr.nullish(), shift: shiftNo.nullish(), onlyMissing: z.boolean().default(false) }).parse(req.body);
  const out = await withTx(async (c) => {
    await lockExam(c, id);
    const e = await examOf(c, u.schoolId, id);
    const [papers, rooms, kids] = [await papersOf(c, id), await examRooms(c, u.schoolId, e), await kidsOf(c, u.schoolId, e.academic_year_id)];
    if (!papers.length) throw badRequest('NO_PAPERS', 'Fill the date sheet first');
    if (!rooms.length) throw badRequest('NO_ROOMS', 'Choose the rooms for this exam first');
    const seats = rooms.reduce((n, r) => n + capacity(r), 0);
    const list = sittingsOf(e, papers).filter((s) => (!b.shift || s.shift === b.shift) && (!b.date || !s.date || s.date === b.date));
    const fixed = (await many(c, 'SELECT student_id, room_id, row_no, line_no, seat_no FROM exam_sitting_fixed WHERE exam_id = $1', [id])).map((f): Placed => ({ studentId: f.student_id, roomId: f.room_id, row: f.row_no, line: f.line_no, seat: f.seat_no }));
    const done = [];
    for (const [n, s] of list.entries()) {
      const mine: Student[] = kids.filter((k) => s.papers.some((p) => sits(p, k))).map((k) => ({ id: k.id, classId: k.class_id }));
      const label = `${s.date ? `${s.date}, ` : ''}${e.shifts[s.shift - 1]?.name ?? `Shift ${s.shift}`}`;
      if (mine.length > seats) throw badRequest('SHORT', `${label}: ${mine.length} students but only ${seats} seats. ${mine.length - seats} seats are short.${e.seat_mode === 'FIXED' ? ' Add rooms and choose them in Settings, or give a new seat for every date so that only classes with a paper need seats.' : ' Add rooms and choose them in Settings.'}`);
      const plan = await one(c, 'SELECT id FROM exam_sitting_plans WHERE exam_id = $1 AND shift = $2 AND exam_date IS NOT DISTINCT FROM $3::date', [id, s.shift, s.date])
        ?? await one(c, 'INSERT INTO exam_sitting_plans (exam_id, exam_date, shift) VALUES ($1, $2::date, $3) RETURNING id', [id, s.date, s.shift]);
      const present = b.onlyMissing ? (await many(c, 'SELECT student_id, room_id, row_no, line_no, seat_no FROM exam_sitting_seats WHERE plan_id = $1', [plan.id])).map((f): Placed => ({ studentId: f.student_id, roomId: f.room_id, row: f.row_no, line: f.line_no, seat: f.seat_no })) : [];
      const has = new Set(present.map((p) => p.studentId));
      const kept = [...present, ...fixed.filter((f) => !has.has(f.studentId))], classOf = new Map(mine.map((m) => [m.id, m.classId]));
      // A few tries when students of one class still touch; the best one is kept
      let r = makeSeating(rooms, mine, kept, e.fill_mode, 11 + n * 7), bad = conflictsOf(rooms, r.placed, classOf);
      for (let t = 1; t < 4 && bad.size; t++) {
        const x = makeSeating(rooms, mine, kept, e.fill_mode, 11 + n * 7 + t * 1009), y = conflictsOf(rooms, x.placed, classOf);
        if (y.size < bad.size) { r = x; bad = y; }
      }
      await c.query('DELETE FROM exam_sitting_seats WHERE plan_id = $1', [plan.id]);
      await c.query(`INSERT INTO exam_sitting_seats (plan_id, student_id, room_id, row_no, line_no, seat_no)
        SELECT $1::bigint, k, r, a, l, s FROM UNNEST($2::uuid[], $3::bigint[], $4::int[], $5::int[], $6::int[]) AS n(k, r, a, l, s)`,
        [plan.id, r.placed.map((p) => p.studentId), r.placed.map((p) => p.roomId), r.placed.map((p) => p.row), r.placed.map((p) => p.line), r.placed.map((p) => p.seat)]);
      await c.query('UPDATE exam_sitting_plans SET made_at = now() WHERE id = $1', [plan.id]);
      done.push({ planId: plan.id, date: s.date, shift: s.shift, seated: r.placed.length, left: r.left.length, touching: bad.size });
    }
    await log(c, u, 'SEATING', `${b.onlyMissing ? 'Seated the missing students' : 'Made the seating'} of "${e.name}": ${done.length} sittings, ${done.reduce((n, d) => n + d.seated, 0)} seats`, id);
    return done;
  });
  ok(res, out);
}));

async function planOf(db: Db, schoolId: string, id: number) {
  const p = await one<{ id: number; exam_id: number; date: string | null; shift: number }>(db, 'SELECT p.id, p.exam_id, p.exam_date AS date, p.shift FROM exam_sitting_plans p JOIN exam_sitting_exams x ON x.id = p.exam_id WHERE p.id = $1 AND x.school_id = $2', [id, schoolId]);
  if (!p) throw notFound('Seating');
  return p;
}

router.get('/plans/:id', h(async (req, res) => {
  const u = userOf(req);
  const p = await planOf(pool, u.schoolId, idParam.parse(req.params.id));
  const e = await examOf(pool, u.schoolId, p.exam_id);
  const papers = (await papersOf(pool, e.id)).filter((x) => x.shift === p.shift && (!p.date || x.date === p.date));
  const [kids, rooms, seats, fixed, dues] = await Promise.all([
    kidsOf(pool, u.schoolId, e.academic_year_id, [...new Set(papers.map((x) => x.class_id))]), roomsOf(pool, u.schoolId),
    many(pool, 'SELECT student_id, room_id, row_no, line_no, seat_no FROM exam_sitting_seats WHERE plan_id = $1', [p.id]),
    many(pool, 'SELECT student_id FROM exam_sitting_fixed WHERE exam_id = $1', [e.id]),
    many(pool, `SELECT v.student_id FROM v_due_status v WHERE v.school_id = $1 AND v.collect_session_id = $2 AND v.due_date <= $3::date AND v.balance > 0 GROUP BY v.student_id`, [u.schoolId, e.academic_year_id, today()]),
  ]);
  const mine = kids.filter((k) => papers.some((x) => sits(x, k))), at = new Map(seats.map((s) => [s.student_id, s])), fix = new Set(fixed.map((f) => f.student_id)), due = new Set(dues.map((d) => d.student_id));
  const classOf = new Map(mine.map((k) => [k.id, k.class_id]));
  const bad = conflictsOf(rooms, seats.filter((s) => classOf.has(s.student_id)).map((s) => ({ studentId: s.student_id, roomId: s.room_id, row: s.row_no, line: s.line_no, seat: s.seat_no })), classOf);
  const used = new Set([...e.room_ids, ...seats.map((s) => s.room_id)]);
  ok(res, {
    ...p, rooms: rooms.filter((r) => used.has(r.id)),
    students: mine.map((k) => { const s = at.get(k.id); return { id: k.id, classId: k.class_id, sectionId: k.section_id, className: k.class_name, sectionName: k.section_name ?? '', roll: k.roll_no, adm: k.adm_no, name: k.name, father: k.father,
      seat: s ? { roomId: s.room_id, row: s.row_no, line: s.line_no, seat: s.seat_no } : null, touching: bad.has(k.id), fixed: fix.has(k.id), dues: due.has(k.id) }; }),
  });
}));

/** Puts a student on a seat. Someone already there takes the student's old seat. */
router.post('/plans/:id/move', h(async (req, res) => {
  const u = userOf(req);
  const b = z.object({ studentId: uuid, to: seatBody.nullable() }).parse(req.body);
  const out = await withTx(async (c) => {
    const p = await planOf(c, u.schoolId, idParam.parse(req.params.id));
    await lockExam(c, p.exam_id);
    const e = await examOf(c, u.schoolId, p.exam_id);
    const kid = (await kidsOf(c, u.schoolId, e.academic_year_id)).find((k) => k.id === b.studentId);
    const papers = (await papersOf(c, e.id)).filter((x) => x.shift === p.shift && (!p.date || x.date === p.date));
    if (!kid || !papers.some((x) => sits(x, kid))) throw badRequest('NO_PAPER', 'This student has no paper in this sitting');
    const here = 'SELECT student_id, room_id, row_no, line_no, seat_no FROM exam_sitting_seats WHERE plan_id = $1';
    const old = await one(c, `${here} AND student_id = $2`, [p.id, b.studentId]);
    let other = null;
    if (b.to) {
      const room = (await roomsOf(c, u.schoolId)).find((r) => r.id === b.to!.roomId);
      if (!room || !isSeat(room, b.to)) throw badRequest('BAD_SEAT', 'This seat does not exist');
      other = await one(c, `${here} AND room_id = $2 AND row_no = $3 AND line_no = $4 AND seat_no = $5`, [p.id, b.to.roomId, b.to.row, b.to.line, b.to.seat]);
      if (other?.student_id === b.studentId) return { swapped: false };
    }
    const fixed = await many(c, 'SELECT student_id FROM exam_sitting_fixed WHERE exam_id = $1 AND student_id = ANY($2::uuid[])', [e.id, [b.studentId, ...(other ? [other.student_id] : [])]]);
    if (fixed.length) throw badRequest('FIXED', fixed.some((f) => f.student_id === b.studentId) ? 'This student has a fixed seat. Remove "Always this seat" first.' : 'The student on that seat has a fixed seat');
    await c.query('DELETE FROM exam_sitting_seats WHERE plan_id = $1 AND student_id = ANY($2::uuid[])', [p.id, [b.studentId, ...(other ? [other.student_id] : [])]]);
    const put = (s: string, x: Seat) => c.query('INSERT INTO exam_sitting_seats (plan_id, student_id, room_id, row_no, line_no, seat_no) VALUES ($1, $2, $3, $4, $5, $6)', [p.id, s, x.roomId, x.row, x.line, x.seat]);
    if (b.to) await put(b.studentId, b.to);
    if (other && old) await put(other.student_id, { roomId: old.room_id, row: old.row_no, line: old.line_no, seat: old.seat_no });
    await log(c, u, 'MOVE', `${kid.name} (${kid.adm_no}) ${b.to ? 'got another seat' : 'was taken off the seat'}${other ? (old ? ' by exchange' : '; the student there has no seat now') : ''}`, e.id);
    return { swapped: !!other };
  });
  ok(res, out);
}));

router.post('/plans/:id/fix', h(async (req, res) => {
  const u = userOf(req);
  const b = z.object({ studentId: uuid, on: z.boolean() }).parse(req.body);
  await withTx(async (c) => {
    const p = await planOf(c, u.schoolId, idParam.parse(req.params.id));
    await lockExam(c, p.exam_id);
    await c.query('DELETE FROM exam_sitting_fixed WHERE exam_id = $1 AND student_id = $2', [p.exam_id, b.studentId]);
    if (b.on) {
      const s = await one(c, 'SELECT room_id, row_no, line_no, seat_no FROM exam_sitting_seats WHERE plan_id = $1 AND student_id = $2', [p.id, b.studentId]);
      if (!s) throw badRequest('NO_SEAT', 'Give this student a seat first');
      if (await one(c, 'SELECT 1 AS x FROM exam_sitting_fixed WHERE exam_id = $1 AND room_id = $2 AND row_no = $3 AND line_no = $4 AND seat_no = $5', [p.exam_id, s.room_id, s.row_no, s.line_no, s.seat_no])) throw badRequest('TAKEN', 'This seat is already fixed for another student of this exam');
      await c.query('INSERT INTO exam_sitting_fixed (exam_id, student_id, room_id, row_no, line_no, seat_no) VALUES ($1, $2, $3, $4, $5, $6)', [p.exam_id, b.studentId, s.room_id, s.row_no, s.line_no, s.seat_no]);
    }
    await log(c, u, 'FIXED', `${b.on ? 'Fixed' : 'Released'} the seat of a student`, p.exam_id, { studentId: b.studentId });
  });
  ok(res, { saved: true });
}));

// =================== DUTY ===================

/** Rooms in use per date and shift: rooms where a student with a paper on that date sits. */
async function roomsInUse(db: Db, schoolId: string, e: Exam) {
  const papers = await papersOf(db, e.id);
  const kids = new Map((await kidsOf(db, schoolId, e.academic_year_id)).map((k) => [k.id, k]));
  const seats = await many<{ date: string | null; shift: number; room_id: number; student_id: string }>(db, 'SELECT p.exam_date AS date, p.shift, s.room_id, s.student_id FROM exam_sitting_seats s JOIN exam_sitting_plans p ON p.id = s.plan_id WHERE p.exam_id = $1', [e.id]);
  const out = new Map<string, { date: string; shift: number; roomId: number; students: number }>();
  const slots = [...new Map(papers.map((p) => [`${p.date}|${p.shift}`, { date: p.date, shift: p.shift }])).values()];
  for (const t of slots) {
    const now = papers.filter((p) => p.date === t.date && p.shift === t.shift);
    for (const s of seats) if (s.shift === t.shift && (!s.date || s.date === t.date)) {
      const k = kids.get(s.student_id);
      if (!k || !now.some((p) => sits(p, k))) continue;
      const key = `${t.date}|${t.shift}|${s.room_id}`;
      if (!out.has(key)) out.set(key, { ...t, roomId: s.room_id, students: 0 });
      out.get(key)!.students++;
    }
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.shift - b.shift || e.room_ids.indexOf(a.roomId) - e.room_ids.indexOf(b.roomId));
}
const leavesOf = (db: Db, schoolId: string, from: string, to: string) => many<{ staff_id: string; start_date: string; end_date: string }>(db,
  "SELECT staff_id, start_date, end_date FROM staff_leaves WHERE school_id = $1 AND status = 'APPROVED' AND start_date <= $3::date AND end_date >= $2::date", [schoolId, from, to]);

router.get('/exams/:id/duties', h(async (req, res) => {
  const u = userOf(req);
  const e = await examOf(pool, u.schoolId, idParam.parse(req.params.id));
  const [rooms, duties] = await Promise.all([roomsInUse(pool, u.schoolId, e), many(pool, 'SELECT exam_date AS date, shift, room_id, place, staff_id FROM exam_sitting_duties WHERE exam_id = $1', [e.id])]);
  const leaves = rooms.length ? await leavesOf(pool, u.schoolId, rooms[0].date, rooms[rooms.length - 1].date) : [];
  ok(res, { rooms, duties, leaves });
}));

router.post('/exams/:id/duties/generate', h(async (req, res) => {
  const u = userOf(req);
  const id = idParam.parse(req.params.id);
  const out = await withTx(async (c) => {
    await lockExam(c, id);
    const e = await examOf(c, u.schoolId, id);
    const rooms = await roomsInUse(c, u.schoolId, e);
    if (!rooms.length) throw badRequest('NO_SEATING', 'Make the seating first');
    const active = new Set((await staffOf(c, u.schoolId)).map((s) => s.id)), staff = e.duty_staff.filter((s) => active.has(s));
    if (!staff.length) throw badRequest('NO_STAFF', 'Choose the teachers for duty in Settings of this exam');
    const leaves = await leavesOf(c, u.schoolId, rooms[0].date, rooms[rooms.length - 1].date);
    const slots = rooms.flatMap((r) => Array.from({ length: e.duty_per_room }, (_, i) => ({ date: r.date, shift: r.shift, roomId: r.roomId, place: i + 1 })));
    const made = makeDuties(slots, staff, (s, d) => leaves.some((l) => l.staff_id === s && l.start_date <= d && l.end_date >= d));
    await c.query('DELETE FROM exam_sitting_duties WHERE exam_id = $1', [id]);
    await c.query(`INSERT INTO exam_sitting_duties (exam_id, exam_date, shift, room_id, place, staff_id)
      SELECT $1::bigint, d, s, r, p, t FROM UNNEST($2::date[], $3::int[], $4::bigint[], $5::int[], $6::uuid[]) AS n(d, s, r, p, t)`,
      [id, made.map((m) => m.date), made.map((m) => m.shift), made.map((m) => m.roomId), made.map((m) => m.place), made.map((m) => m.staffId)]);
    const empty = made.filter((m) => !m.staffId).length;
    await log(c, u, 'DUTY', `Made the duty chart of "${e.name}": ${made.length - empty} duties${empty ? `, ${empty} without a teacher` : ''}`, id);
    return { made: made.length, empty };
  });
  ok(res, out);
}));

router.put('/exams/:id/duties', h(async (req, res) => {
  const u = userOf(req);
  const id = idParam.parse(req.params.id);
  const b = z.object({ date: dateStr, shift: shiftNo, roomId: z.number().int().positive(), place: z.number().int().min(1).max(3), staffId: uuid.nullable() }).parse(req.body);
  await withTx(async (c) => {
    await lockExam(c, id);
    const e = await examOf(c, u.schoolId, id);
    if (!(await roomsOf(c, u.schoolId)).some((r) => r.id === b.roomId)) throw notFound('Room');
    // Duties left over from rooms that are no longer used on this date must not block a teacher
    const inUse = (await roomsInUse(c, u.schoolId, e)).filter((x) => x.date === b.date && x.shift === b.shift).map((x) => x.roomId);
    await c.query('DELETE FROM exam_sitting_duties WHERE exam_id = $1 AND exam_date = $2::date AND shift = $3 AND NOT (room_id = ANY($4::bigint[]))', [id, b.date, b.shift, [...inUse, b.roomId]]);
    if (b.staffId) {
      const who = (await staffOf(c, u.schoolId)).find((s) => s.id === b.staffId);
      if (!who) throw badRequest('BAD_STAFF', 'This teacher is not active in this school');
      if ((await leavesOf(c, u.schoolId, b.date, b.date)).some((l) => l.staff_id === b.staffId)) throw badRequest('ON_LEAVE', `${who.name} is on leave on this date`);
      const busy = await one(c, `SELECT r.name FROM exam_sitting_duties d JOIN exam_sitting_rooms r ON r.id = d.room_id
        WHERE d.exam_id = $1 AND d.exam_date = $2::date AND d.shift = $3 AND d.staff_id = $4 AND NOT (d.room_id = $5 AND d.place = $6)`, [id, b.date, b.shift, b.staffId, b.roomId, b.place]);
      if (busy) throw badRequest('BUSY', `${who.name} is already on duty in ${busy.name} in this shift`);
    }
    await c.query(`INSERT INTO exam_sitting_duties (exam_id, exam_date, shift, room_id, place, staff_id) VALUES ($1, $2::date, $3, $4, $5, $6)
                   ON CONFLICT (exam_id, exam_date, shift, room_id, place) DO UPDATE SET staff_id = EXCLUDED.staff_id`, [id, b.date, b.shift, b.roomId, b.place, b.staffId]);
    await log(c, u, 'DUTY', `Changed a duty of "${e.name}" on ${b.date}`, id, b);
  });
  ok(res, { saved: true });
}));

// =================== ROLL NUMBERS ===================

async function sectionKids(db: Db, schoolId: string, classId: string, sectionId: string | null) {
  const year = await currentYear(db, schoolId);
  return (await kidsOf(db, schoolId, year.id, [classId])).filter((k) => k.section_id === sectionId);
}

router.get('/roll-numbers', h(async (req, res) => {
  const u = userOf(req);
  const q = z.object({ classId: uuid, sectionId: z.preprocess((v) => v || null, uuid.nullable()) }).parse(req.query);
  ok(res, (await sectionKids(pool, u.schoolId, q.classId, q.sectionId)).map((k) => ({ id: k.id, name: k.name, firstName: k.first_name, lastName: k.last_name, adm: k.adm_no, father: k.father, roll: k.roll_no })));
}));

router.put('/roll-numbers', h(async (req, res) => {
  const u = userOf(req);
  const b = rollBody.parse(req.body);
  const items = b.items.map((i) => ({ ...i, roll: i.roll || null, old: i.old || null }));
  const errors = rollErrors(items);
  if (errors.length) throw badRequest('ROLL', errors[0], errors);
  const out = await withTx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`exam-sitting-roll:${b.classId}:${b.sectionId ?? ''}`]);
    await c.query('SELECT id FROM student_profiles WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [items.map((i) => i.studentId)]);
    const now = new Map((await sectionKids(c, u.schoolId, b.classId, b.sectionId)).map((k) => [k.id, k]));
    if (now.size !== items.length || new Set(items.map((i) => i.studentId)).size !== items.length || items.some((i) => !now.has(i.studentId) || now.get(i.studentId)!.roll_no !== i.old))
      throw conflict('CHANGED', 'The students or roll numbers of this section changed meanwhile. Open the section again.');
    const changed = items.filter((i) => i.roll !== i.old);
    if (changed.length) {
      await c.query('UPDATE student_profiles sp SET roll_number = n.r, updated_at = now() FROM UNNEST($1::uuid[], $2::text[]) AS n(id, r) WHERE sp.id = n.id', [changed.map((i) => i.studentId), changed.map((i) => i.roll)]);
      const k = now.get(items[0].studentId)!;
      await log(c, u, 'ROLL', `Saved ${changed.length} roll numbers of ${k.class_name}${k.section_name ? `-${k.section_name}` : ''}`, null, changed.map((i) => ({ student: i.studentId, old: i.old, new: i.roll })));
    }
    return { changed: changed.length };
  });
  ok(res, out);
}));

router.get('/logs', h(async (req, res) => {
  const u = userOf(req);
  ok(res, await many(pool, `SELECT l.id, l.message, l.created_at, COALESCE(a.full_name, l.user_identifier) AS user_name
                              FROM exam_sitting_logs l LEFT JOIN admin_user_profiles a ON a.user_id = l.user_id
                             WHERE l.school_id = $1 ORDER BY l.created_at DESC, l.id DESC LIMIT 200`, [u.schoolId]));
}));

router.use(feeErrorHandler);
export default router;
