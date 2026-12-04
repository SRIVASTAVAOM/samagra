/**
 * Session everywhere: session on transaction tables (filled from the date),
 * admissions into a chosen session, session-wise Student List, class change
 * following in the current session, and the dashboard on the current session.
 */
import request from 'supertest';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { feePool } from '../src/modules/fees/fee.lib';
import { env } from '../src/config/env.config';

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const ids: Record<string, any> = {};
let T = '';
const call = (method: 'get' | 'post' | 'patch', url: string, body?: any) => {
  const r = request(app)[method](url).set('Authorization', `Bearer ${T}`);
  return body !== undefined ? r.send(body) : r;
};
const expectStatus = async (p: any, status: number) => {
  const r = await p;
  if (r.status !== status) throw new Error(`Expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body.data !== undefined ? r.body.data : r.body;
};
const q1 = async (sql: string, params: any[] = []) => (await pool.query(sql, params)).rows[0];

beforeAll(async () => {
  ids.school = (await q1(`INSERT INTO schools (name, code) VALUES ($1,$2) RETURNING id`, [`SW ${RUN}`, `SW${RUN}`])).id;
  ids.wing = (await q1(`INSERT INTO wings (school_id, name) VALUES ($1,'Main') RETURNING id`, [ids.school])).id;
  ids.old = (await q1(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2025-2026','2025-04-01','2026-03-31',FALSE) RETURNING id`, [ids.school])).id;
  ids.cur = (await q1(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2026-2027','2026-04-01','2027-03-31',TRUE) RETURNING id`, [ids.school])).id;
  ids.off = (await q1(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current, is_active) VALUES ($1,'2027-2028','2027-04-01','2028-03-31',FALSE,FALSE) RETURNING id`, [ids.school])).id;
  ids.c5 = (await q1(`INSERT INTO classes (school_id, wing_id, name) VALUES ($1,$2,'Class 5') RETURNING id`, [ids.school, ids.wing])).id;
  ids.c5a = (await q1(`INSERT INTO sections (class_id, name) VALUES ($1,'A') RETURNING id`, [ids.c5])).id;
  ids.c6 = (await q1(`INSERT INTO classes (school_id, wing_id, name) VALUES ($1,$2,'Class 6') RETURNING id`, [ids.school, ids.wing])).id;
  ids.c6a = (await q1(`INSERT INTO sections (class_id, name) VALUES ($1,'A') RETURNING id`, [ids.c6])).id;
  const admin = await q1(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [ids.school, `admin_sw${RUN}`.toLowerCase()]);
  await pool.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = 'ADMIN'`, [admin.id]);
  ids.staff = (await q1(`INSERT INTO staff_profiles (user_id, employee_code, first_name, last_name) VALUES ($1,$2,'Admin','Staff') RETURNING id`, [admin.id, `E${RUN}`])).id;
  ids.subject = (await q1(`INSERT INTO subjects (school_id, name, code) VALUES ($1,'Maths',$2) RETURNING id`, [ids.school, `M${RUN}`])).id;
  T = jwt.sign({ userId: admin.id, schoolId: ids.school, identifier: 'admin', email: null, roles: ['ADMIN'], profileId: null, wingId: null, classId: null, sectionId: null }, env.JWT_SECRET, { expiresIn: '1h' });
});
afterAll(async () => { await feePool.end(); await pool.end(); });

const admit = (adm: string, extra: Record<string, unknown> = {}) => call('post', '/api/v1/admin/students', {
  admission_number: `${adm}-${RUN}`, first_name: adm, last_name: 'Test', class_id: ids.c5, section_id: ids.c5a, father_name: 'F', ...extra,
});
const list = (session?: string) => call('get', `/api/v1/admin/students${session ? `?session_id=${session}` : ''}`);

describe('Session on transaction tables', () => {
  it('fills session from the date: covering session, else the current one; updates when the date changes', async () => {
    const st = await expectStatus(admit('TRX'), 201);
    ids.trx = st.id;
    const ins = (d: string) => q1(`INSERT INTO student_attendance_records (school_id, student_id, class_id, section_id, attendance_date, status, marked_by_staff_id)
      VALUES ($1,$2,$3,$4,$5,'PRESENT',$6) RETURNING id, session_id`, [ids.school, st.id, ids.c5, ids.c5a, d, ids.staff]);
    expect((await ins('2025-12-10')).session_id).toBe(ids.old);
    const a = await ins('2026-07-01');
    expect(a.session_id).toBe(ids.cur);
    expect((await ins('2030-01-01')).session_id).toBe(ids.cur); // no session covers 2030 -> current
    expect((await q1(`UPDATE student_attendance_records SET attendance_date = '2025-06-02' WHERE id = $1 RETURNING session_id`, [a.id])).session_id).toBe(ids.old);
    // an explicit session is kept
    expect((await q1(`INSERT INTO visitors (school_id, visitor_no, visitor_type, visitor_name, mobile, purpose, session_id) VALUES ($1,'V1','OTHER','Guest','9000000001','Meet',$2) RETURNING session_id`, [ids.school, ids.old])).session_id).toBe(ids.old);
    expect((await q1(`INSERT INTO visitors (school_id, visitor_no, visitor_type, visitor_name, mobile, purpose) VALUES ($1,'V2','OTHER','Guest','9000000002','Meet') RETURNING session_id`, [ids.school])).session_id).toBe(ids.cur);
  });

  it('homework submissions take the session of their homework', async () => {
    const hw = await q1(`INSERT INTO homework_assignments (school_id, class_id, section_id, subject_id, assigned_by_staff_id, title, description, assigned_date, due_date)
      VALUES ($1,$2,$3,$4,$5,'HW','Do it','2025-09-01','2025-09-05') RETURNING id, session_id`, [ids.school, ids.c5, ids.c5a, ids.subject, ids.staff]);
    expect(hw.session_id).toBe(ids.old);
    const done = await q1(`INSERT INTO student_homework_completions (homework_id, student_id, status) VALUES ($1,$2,'COMPLETED') RETURNING session_id`, [hw.id, ids.trx]);
    expect(done.session_id).toBe(ids.old);
  });

  it('every listed transaction table has session_id', async () => {
    const tables = ['student_attendance_records', 'staff_attendance_records', 'student_leaves', 'staff_leaves', 'half_days', 'homework_assignments',
      'student_homework_completions', 'academic_materials', 'teacher_substitutions', 'visitors', 'admission_enquiries', 'notices',
      'student_complaints', 'school_feedback', 'sms_outbox', 'student_documents'];
    const r = await pool.query(`SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'session_id' AND table_name = ANY($1)`, [tables]);
    expect(r.rows.map((x) => x.table_name).sort()).toEqual([...tables].sort());
  });
});

describe('Admission into a session and session-wise Student List', () => {
  it('admits into the chosen session (default current); refuses unknown or inactive sessions', async () => {
    const a = await expectStatus(admit('OLD1', { session_id: ids.old }), 201);
    expect(a.session_id).toBe(ids.old);
    ids.oldStudent = a.id;
    const b = await expectStatus(admit('CUR1'), 201);
    expect(b.session_id).toBe(ids.cur);
    ids.curStudent = b.id;
    await expectStatus(admit('BAD1', { session_id: crypto.randomUUID() }), 400);
    await expectStatus(admit('OFF1', { session_id: ids.off }), 400);
    const e = await q1(`SELECT is_new_admission, class_id FROM fee_enrollments WHERE student_id = $1`, [b.id]);
    expect(e).toEqual({ is_new_admission: true, class_id: ids.c5 });
  });

  it('admission form refuses an inactive session before saving anything', async () => {
    const r = await request(app).post('/api/v1/admissions').set('Authorization', `Bearer ${T}`)
      .field('data', JSON.stringify({ session_id: ids.off, first_name: 'X' }));
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('Session 2027-2028 is inactive. Make it active in Session Master first');
  });

  it('lists the students of one session with that session\'s class', async () => {
    const cur = await expectStatus(list(), 200);
    const curIds = cur.map((s: any) => s.id);
    expect(curIds).toContain(ids.curStudent);
    expect(curIds).not.toContain(ids.oldStudent);
    expect(cur[0]).toMatchObject({ session_id: ids.cur, session_label: '2026-2027', is_current_session: true });
    const old = await expectStatus(list(ids.old), 200);
    expect(old.map((s: any) => s.id)).toEqual([ids.oldStudent]);
    expect(old[0]).toMatchObject({ session_label: '2025-2026', is_current_session: false, class_name: 'Class 5' });
    expect(await expectStatus(list('not-a-uuid'), 200)).toEqual([]);
  });

  it('a class change in Student List moves the current-session record, not the old one', async () => {
    // put the old-session student in the current session too (as promotion would)
    await pool.query(`INSERT INTO fee_enrollments (school_id, student_id, session_id, class_id, section_id) VALUES ($1,$2,$3,$4,$5)`,
      [ids.school, ids.oldStudent, ids.cur, ids.c5, ids.c5a]);
    await expectStatus(call('patch', `/api/v1/admin/students/${ids.oldStudent}`, { current_class_id: ids.c6, current_section_id: ids.c6a }), 200);
    const rows = (await pool.query(`SELECT session_id, class_id FROM fee_enrollments WHERE student_id = $1 ORDER BY session_id = $2`, [ids.oldStudent, ids.cur])).rows;
    expect(rows).toEqual([{ session_id: ids.old, class_id: ids.c5 }, { session_id: ids.cur, class_id: ids.c6 }]);
    const cur = await expectStatus(list(), 200);
    expect(cur.find((s: any) => s.id === ids.oldStudent).class_name).toBe('Class 6');
    const old = await expectStatus(list(ids.old), 200);
    expect(old.find((s: any) => s.id === ids.oldStudent).class_name).toBe('Class 5');
  });

  it('bulk upload puts students in the chosen session', async () => {
    const r = await expectStatus(call('post', '/api/v1/admin/students/bulk-upload', {
      sessionId: ids.old,
      students: [{ admission_no: `BLK1-${RUN}`, first_name: 'Bulk', last_name: 'One', class_name: 'Class 5', section_name: 'A' }],
    }), 200);
    expect(r.session_id).toBe(ids.old);
    const old = await expectStatus(list(ids.old), 200);
    expect(old.map((s: any) => s.admission_number)).toContain(`BLK1-${RUN}`);
    await expectStatus(call('post', '/api/v1/admin/students/bulk-upload', {
      sessionId: ids.off, students: [{ admission_no: `BLK2-${RUN}`, first_name: 'Bulk', last_name: 'Two', class_name: 'Class 5', section_name: 'A' }],
    }), 400);
  });

  it('fee sync adds only students in no session, and changes class only in the current session', async () => {
    const fees = (m: 'get' | 'post', url: string, body?: any) => call(m, `/api/v1/fees${url}`, body);
    for (const y of [ids.old, ids.cur]) await expectStatus(fees('post', `/years/${y}/periods/monthly`, { dueDay: 10 }), 201);
    // a student in no session at all (made outside admissions)
    const u = await q1(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [ids.school, `nos_${RUN}`.toLowerCase()]);
    ids.noSession = (await q1(`INSERT INTO student_profiles (user_id, admission_number, first_name, last_name, current_class_id, current_section_id)
      VALUES ($1,$2,'NoSession','Test',$3,$4) RETURNING id`, [u.id, `NOS-${RUN}`, ids.c5, ids.c5a])).id;
    const inSession = async (sid: string) => (await pool.query(`SELECT student_id FROM fee_enrollments WHERE session_id = $1`, [sid])).rows.map((r) => r.student_id);

    const r = await expectStatus(fees('post', '/enrollments/sync', { sessionId: ids.cur }), 200);
    expect(r.added).toBe(1);
    const cur = await inSession(ids.cur);
    expect(cur).toContain(ids.noSession);
    const bulkOnlyOld = (await q1(`SELECT id FROM student_profiles WHERE admission_number = $1`, [`BLK1-${RUN}`])).id;
    expect(cur).not.toContain(bulkOnlyOld); // in 2025-2026 only: not pulled into the current session
    const health = await expectStatus(fees('get', `/reports/health?sessionId=${ids.cur}`), 200);
    expect(health.studentsNotEnrolled).toEqual([]);

    // syncing the old session keeps its class (OLD1 is Class 5 there, Class 6 now)
    await expectStatus(fees('post', '/enrollments/sync', { sessionId: ids.old }), 200);
    expect((await q1(`SELECT class_id FROM fee_enrollments WHERE student_id = $1 AND session_id = $2`, [ids.oldStudent, ids.old])).class_id).toBe(ids.c5);
    expect(await inSession(ids.old)).not.toContain(ids.curStudent);
  });

  it('switching the current session back and forth always works (one current session per school)', async () => {
    for (const sid of [ids.old, ids.cur, ids.old, ids.cur]) {
      await expectStatus(call('post', `/api/v1/fees/sessions/${sid}/make-current`), 200);
      const cur = (await pool.query(`SELECT id FROM academic_years WHERE school_id = $1 AND is_current`, [ids.school])).rows;
      expect(cur).toEqual([{ id: sid }]);
    }
  });

  it('dashboard Pending dues is the whole outstanding of every student, in every session', async () => {
    const fees = (m: 'get' | 'post', url: string, body?: any) => call(m, `/api/v1/fees${url}`, body);
    const head = (await expectStatus(fees('post', '/heads', { code: 'TUITION', name: 'Tuition Fee', headType: 'RECURRING', priority: 10 }), 201)).id;
    for (const sid of [ids.old, ids.cur]) {
      await expectStatus(fees('post', '/fee-structure', { sessionId: sid, classIds: [ids.c5, ids.c6], headId: head, amountEveryPeriod: 100 }), 200);
      await expectStatus(fees('post', '/enrollments/sync', { sessionId: sid }), 200);
    }
    const exp = await q1(`SELECT SUM(balance)::float AS due, SUM(net_amount)::float AS total, COUNT(DISTINCT student_id) FILTER (WHERE balance > 0)::int AS n,
                                 COUNT(DISTINCT session_id)::int AS sessions FROM v_due_status WHERE school_id = $1`, [ids.school]);
    expect(exp.sessions).toBe(2); // dues exist in both sessions
    const d = await expectStatus(call('get', '/api/v1/admin/dashboard/summary'), 200);
    expect(d.fee_overview.due_fee).toBeCloseTo(exp.due);
    expect(d.fee_overview.total_fee).toBeCloseTo(exp.total);
    expect(d.fee_overview.students_with_dues).toBe(exp.n);
    expect(exp.n).toBeGreaterThan(1);
  });

  it('dashboard counts the students of the current session only', async () => {
    const d = await expectStatus(call('get', '/api/v1/admin/dashboard/summary'), 200);
    // current session: TRX, CUR1 (class 5), OLD1 (now class 6) and NoSession; the old-session-only bulk student is not counted
    expect(d.fee_overview.total_students).toBe(4); // + the student fee sync added
    const c6 = d.sections.find((s: any) => s.class_name === 'Class 6');
    expect(c6.total_students).toBe(1);
  });
});
