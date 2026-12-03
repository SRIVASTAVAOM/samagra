/**
 * Student Reports: every report returns rows on screen, as Excel and as PDF.
 */
import request from 'supertest';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { feePool } from '../src/modules/fees/fee.lib';
import { env } from '../src/config/env.config';

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const ids: Record<string, any> = {};
let T = '';
const get = (url: string) => request(app).get(`/api/v1/student-reports${url}`).set('Authorization', `Bearer ${T}`);
const ok = async (p: any) => { const r = await p; if (r.status !== 200) throw new Error(`${r.status}: ${JSON.stringify(r.body)}`); return r.body.data; };
const bin = (url: string) => get(url).buffer(true).parse((res: any, cb: any) => { const d: Buffer[] = []; res.on('data', (x: Buffer) => d.push(x)); res.on('end', () => cb(null, Buffer.concat(d))); });
const role = async (n: string) => (await pool.query('SELECT id FROM roles WHERE name = $1', [n])).rows[0].id;
const q = (sql: string, p: unknown[] = []) => pool.query(sql, p).then((r) => r.rows);

beforeAll(async () => {
  const [s] = await q(`INSERT INTO schools (name, code) VALUES ($1,$2) RETURNING id`, [`Report School ${RUN}`, `RS${RUN}`]);
  ids.school = s.id;
  const [w] = await q(`INSERT INTO wings (school_id, name) VALUES ($1,'Main') RETURNING id`, [s.id]);
  const [old] = await q(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2025-2026','2025-04-01','2026-03-31',FALSE) RETURNING id`, [s.id]);
  const [cur] = await q(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2026-2027','2026-04-01','2027-03-31',TRUE) RETURNING id`, [s.id]);
  ids.old = old.id; ids.cur = cur.id;
  const [admin] = await q(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [s.id, `rep_${RUN}`.toLowerCase()]);
  await q('INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2)', [admin.id, await role('ADMIN')]);
  T = jwt.sign({ userId: admin.id, schoolId: s.id, identifier: 'x', email: null, roles: ['ADMIN'], profileId: null, wingId: null, classId: null, sectionId: null }, env.JWT_SECRET, { expiresIn: '1h' });
  const cls: any = {};
  for (const n of ['Class 10', 'Class 2', 'Class 1']) {
    const [c] = await q(`INSERT INTO classes (school_id, wing_id, name) VALUES ($1,$2,$3) RETURNING id`, [s.id, w.id, n]);
    const [sec] = await q(`INSERT INTO sections (class_id, name) VALUES ($1,'A') RETURNING id`, [c.id]);
    cls[n] = { id: c.id, sec: sec.id };
  }
  ids.cls = cls;
  // 6 students: Class 1 (3), Class 2 (2), Class 10 (1, will be TC)
  const people = [
    ['Class 1', 'Aman', 'MALE', '2019-12-03', { category: 'General', rte: 'Yes', mother_tongue: 'Hindi', father_mobile: '9000000001', pen_no: '12345678901' }],
    ['Class 1', 'Bela', 'FEMALE', '2019-05-10', { category: 'OBC', mother_tongue: 'Hindi' }],
    ['Class 1', 'Chirag', 'MALE', null, { category: 'SC' }],
    ['Class 2', 'Diya', 'FEMALE', '2018-12-04', { category: 'General', father_mobile: '9000000004' }],
    ['Class 2', 'Eshan', 'MALE', '2018-01-01', {}],
    ['Class 10', 'Farhan', 'MALE', '2010-07-07', { category: 'General' }],
  ] as const;
  ids.st = [];
  for (const [cn, first, g, dob, x] of people) {
    const [u] = await q(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [s.id, `${first}_${RUN}`.toLowerCase()]);
    await q('INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2)', [u.id, await role('STUDENT')]);
    const [sp] = await q(`INSERT INTO student_profiles (user_id, admission_number, first_name, last_name, current_class_id, current_section_id, gender, date_of_birth, admission_date, father_name, extra_data)
      VALUES ($1,$2,$3,'Test',$4,$5,$6,$7,'2026-04-02','Father',$8) RETURNING id`, [u.id, `${first}-${RUN}`, first, cls[cn].id, cls[cn].sec, g, dob, JSON.stringify(x)]);
    ids.st.push({ id: sp.id, cn });
  }
  // Enrolled in 2025-26 (all but Eshan), promoted Aman and Bela to 2026-27; Farhan TC in 2025-26
  for (const st of ids.st.slice(0, 4).concat(ids.st.slice(5))) {
    const [e] = await q(`INSERT INTO fee_enrollments (school_id, student_id, session_id, class_id, section_id) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [s.id, st.id, old.id, cls[st.cn].id, cls[st.cn].sec]);
    st.oldEn = e.id;
  }
  await q(`UPDATE fee_enrollments SET exit_status = 'TC', exit_date = '2026-02-15' WHERE id = $1`, [ids.st[5].oldEn]);
  for (const st of ids.st.slice(0, 2)) {
    await q(`INSERT INTO fee_enrollments (school_id, student_id, session_id, class_id, section_id, promoted_from_enrollment_id, last_year_balance_in, promoted_at)
             VALUES ($1,$2,$3,$4,$5,$6,'OLD',now())`, [s.id, st.id, cur.id, cls['Class 2'].id, cls['Class 2'].sec, st.oldEn]);
  }
  // Attendance for Aman in Dec 2026 (needs a staff marker)
  const [su] = await q(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [s.id, `staff_${RUN}`.toLowerCase()]);
  const [staff] = await q(`INSERT INTO staff_profiles (user_id, employee_code, first_name, last_name) VALUES ($1,$2,'T','S') RETURNING id`, [su.id, `E${RUN}`]);
  for (const [d, st] of [['2026-12-01', 'PRESENT'], ['2026-12-02', 'ABSENT'], ['2026-12-03', 'PRESENT']]) {
    await q(`INSERT INTO student_attendance_records (school_id, student_id, class_id, section_id, attendance_date, status, marked_by_staff_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [s.id, ids.st[0].id, cls['Class 2'].id, cls['Class 2'].sec, d, st, staff.id]);
  }
  await q(`INSERT INTO admission_enquiries (school_id, enquiry_no, enquiry_date, student_name, class_sought, father_name, mobile, status)
           VALUES ($1,'E1','2026-05-01','X','Class 1','F','9000000000','ADMITTED'), ($1,'E2','2026-05-02','Y','Class 1','F','9000000000','NEW')`, [s.id]);
  await q(`INSERT INTO student_documents (school_id, student_id, doc_type, file_name, mime_type, size_bytes, content) VALUES ($1,$2,'Birth Certificate','b.pdf','application/pdf',3,'abc')`, [s.id, ids.st[0].id]);
});
afterAll(async () => { await feePool.end(); await pool.end(); });

describe('Student reports', () => {
  it('lists the report catalogue', async () => {
    const c = await ok(get('/'));
    ids.reports = c.reports.map((r: any) => r.id);
    expect(ids.reports.length).toBeGreaterThanOrEqual(17);
  });

  it('class strength is session-wise and follows the class order', async () => {
    const cur = await ok(get(`/class-strength?sessionId=${ids.cur}`));
    // 2026-27: Aman+Bela enrolled in Class 2; Chirag, Diya, Eshan not enrolled yet -> current class; Farhan left
    expect(cur.rows.map((r: any) => [r.class_name, r.total])).toEqual([['Class 1', 1], ['Class 2', 4]]);
    expect(cur.totals.total).toBe(5);
    const old = await ok(get(`/class-strength?sessionId=${ids.old}`));
    expect(old.rows.map((r: any) => [r.class_name, r.boys, r.girls, r.total])).toEqual([['Class 1', 2, 1, 3], ['Class 2', 0, 1, 1]]);
    const all = await ok(get(`/class-strength?sessionId=${ids.old}&status=ALL`));
    expect(all.totals.total).toBe(5);
  });

  it('strength by category, age, RTE', async () => {
    const s = await ok(get(`/strength-by?sessionId=${ids.old}&groupBy=category`));
    expect(s.columns.map((c: any) => c.label)).toEqual(['Class', 'General', 'OBC', 'SC', 'Total']);
    const a = await ok(get(`/age-wise?sessionId=${ids.old}&asOn=2026-12-03`));
    expect(a.totals.unknown).toBe(1);
    const r = await ok(get(`/rte?sessionId=${ids.old}`));
    expect(r.rows.map((x: any) => x.name)).toEqual(['Aman Test']);
  });

  it('lists: master columns, birthdays, missing data, documents', async () => {
    const m = await ok(get(`/master-list?sessionId=${ids.old}&columns=adm_no,name,pen_no`));
    expect(m.columns.map((c: any) => c.key)).toEqual(['_n', 'adm_no', 'name', 'pen_no']);
    const b = await ok(get(`/birthdays?sessionId=${ids.old}&period=CUSTOM&from=2026-12-01&to=2026-12-31`));
    expect(b.rows.map((x: any) => [x.name, x.turns])).toEqual([['Aman Test', 7], ['Diya Test', 8]]);
    const md = await ok(get(`/missing-data?sessionId=${ids.old}&fields=dob,pen_no`));
    expect(md.rows.find((x: any) => x.name === 'Chirag Test').missing).toBe('Date of Birth, PEN No.');
    const d = await ok(get(`/documents?sessionId=${ids.old}`));
    expect(d.rows.find((x: any) => x.name === 'Aman Test').d1).toBe('Yes');
  });

  it('promotion, not promoted, exits, enquiries', async () => {
    const p = await ok(get(`/promotion?fromSessionId=${ids.old}&toSessionId=${ids.cur}`));
    expect(p.rows.map((x: any) => [x.name, x.from_class, x.to_class])).toEqual([['Aman Test', 'Class 1', 'Class 2'], ['Bela Test', 'Class 1', 'Class 2']]);
    const n = await ok(get(`/not-promoted?fromSessionId=${ids.old}&toSessionId=${ids.cur}`));
    expect(n.rows.map((x: any) => [x.name, x.status])).toEqual([['Chirag Test', 'Not promoted'], ['Diya Test', 'Not promoted'], ['Farhan Test', 'TC']]);
    const e = await ok(get(`/exits?sessionId=${ids.old}`));
    expect(e.rows[0]).toMatchObject({ name: 'Farhan Test', type: 'TC' });
    const q2 = await ok(get('/enquiry-conversion?from=2026-04-01&to=2026-12-31'));
    expect(q2.totals).toMatchObject({ enquiries: 2, admitted: 1, conversion: 50 });
  });

  it('attendance register and summary', async () => {
    const r = await ok(get(`/attendance-register?sessionId=${ids.cur}&classId=${ids.cls['Class 2'].id}&month=2026-12`));
    const aman = r.rows.find((x: any) => x.name === 'Aman Test');
    expect([aman.d1, aman.d2, aman.d3, aman.present, aman.absent]).toEqual(['P', 'A', 'P', 2, 1]);
    expect(r.columns.length).toBe(2 + 1 + 31 + 3);
    const s = await ok(get(`/low-attendance?sessionId=${ids.cur}&from=2026-12-01&to=2026-12-31&below=75`));
    expect(s.rows.map((x: any) => [x.name, x.pct])).toEqual([['Aman Test', 66.7]]);
  });

  it('every report downloads as Excel and PDF', async () => {
    const extra: Record<string, string> = {
      'attendance-register': `&classId=${ids.cls['Class 2'].id}&month=2026-12`,
      promotion: `&fromSessionId=${ids.old}&toSessionId=${ids.cur}`, 'not-promoted': `&fromSessionId=${ids.old}&toSessionId=${ids.cur}`,
    };
    for (const id of ids.reports) {
      const base = `/${id}?sessionId=${ids.old}${extra[id] ?? ''}`;
      const x = await bin(`${base}&format=xlsx`);
      expect([id, x.status]).toEqual([id, 200]);
      const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.body);
      expect(wb.worksheets[0].getCell(1, 1).value).toBe(`Report School ${RUN}`);
      const p = await bin(`${base}&format=pdf`);
      expect([id, p.status, p.body.slice(0, 4).toString()]).toEqual([id, 200, '%PDF']);
    }
  });
});
