/**
 * Class & Section master: add, rename, order, active/inactive (no delete), and
 * admissions / Excel import / bulk upload accepting only master names, with one
 * wrong class or section rejecting the whole file.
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
const call = (method: 'get' | 'post' | 'put' | 'patch', url: string, body?: any) => {
  const r = request(app)[method](url).set('Authorization', `Bearer ${T}`);
  return body !== undefined ? r.send(body) : r;
};
const expectStatus = async (p: any, status: number) => {
  const r = await p;
  if (r.status !== status) throw new Error(`Expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body.data !== undefined ? r.body.data : r.body;
};
const M = '/api/v1/class-master';
const q1 = async (sql: string, params: any[] = []) => (await pool.query(sql, params)).rows[0];
const countStudents = async () => Number((await q1(`SELECT count(*) AS n FROM student_profiles sp JOIN users u ON u.id = sp.user_id WHERE u.school_id = $1`, [ids.school])).n);
const countClasses = async () => Number((await q1(`SELECT count(*) AS n FROM classes WHERE school_id = $1`, [ids.school])).n);

beforeAll(async () => {
  ids.school = (await q1(`INSERT INTO schools (name, code) VALUES ($1,$2) RETURNING id`, [`CM ${RUN}`, `CM${RUN}`])).id;
  await pool.query(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2026-2027','2026-04-01','2027-03-31',TRUE)`, [ids.school]);
  const admin = await q1(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [ids.school, `admin_cm${RUN}`.toLowerCase()]);
  await pool.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = 'ADMIN'`, [admin.id]);
  T = jwt.sign({ userId: admin.id, schoolId: ids.school, identifier: 'admin', email: null, roles: ['ADMIN'], profileId: null, wingId: null, classId: null, sectionId: null }, env.JWT_SECRET, { expiresIn: '1h' });
});
afterAll(async () => { await feePool.end(); await pool.end(); });

describe('Class & Section master', () => {
  it('adds classes with sections in order; names are unique ignoring case and spaces', async () => {
    // classes made before the master (no saved order) keep their place; new ones go last
    const wing = await q1(`INSERT INTO wings (school_id, name) VALUES ($1,'W') RETURNING id`, [ids.school]);
    ids.old = (await q1(`INSERT INTO classes (school_id, wing_id, name) VALUES ($1,$2,'Class 0') RETURNING id`, [ids.school, wing.id])).id;
    ids.c1 = (await expectStatus(call('post', M, { name: '  Class   1 ', sections: ['A', 'B', 'a'] }), 201)).id;
    ids.c2 = (await expectStatus(call('post', M, { name: 'Class 2', sections: ['A'] }), 201)).id;
    ids.nur = (await expectStatus(call('post', M, { name: 'Nursery', sections: ['A'] }), 201)).id;
    await expectStatus(call('post', M, { name: 'class 1', sections: [] }), 409);
    await expectStatus(call('post', M, { name: '   ', sections: [] }), 400);
    const m = await expectStatus(call('get', M), 200);
    expect(m.classes.map((c: any) => c.name)).toEqual(['Class 0', 'Class 1', 'Class 2', 'Nursery']);
    expect(m.classes[1].sections.map((s: any) => s.name)).toEqual(['A', 'B']);
    expect(m.session).toBe('2026-2027');
  });

  it('saves the class order (every class once) and renames classes and sections', async () => {
    await expectStatus(call('put', `${M}/order`, { classIds: [ids.nur, ids.c1, ids.c2] }), 400);
    await expectStatus(call('put', `${M}/order`, { classIds: [ids.nur, ids.c1, ids.c2, ids.old] }), 200);
    await expectStatus(call('put', `${M}/${ids.c2}`, { name: 'Class 1' }), 409);
    await expectStatus(call('put', `${M}/${ids.c2}`, { name: 'Class II' }), 200);
    const m = await expectStatus(call('get', M), 200);
    expect(m.classes.map((c: any) => c.name)).toEqual(['Nursery', 'Class 1', 'Class II', 'Class 0']);
    await expectStatus(call('patch', `${M}/${ids.old}/status`, { isActive: false }), 200);
    ids.c1b = m.classes[1].sections.find((s: any) => s.name === 'B').id;
    await expectStatus(call('post', `${M}/${ids.c1}/sections`, { name: 'b' }), 409);
    ids.c1c = (await expectStatus(call('post', `${M}/${ids.c1}/sections`, { name: 'C' }), 201)).id;
    await expectStatus(call('put', `${M}/sections/${ids.c1c}`, { name: 'D' }), 200);
    // promotion follows the order
    const p = await expectStatus(call('get', '/api/v1/fees/promotion/classes'), 200);
    expect(p.classes.map((c: any) => c.name)).toEqual(['Nursery', 'Class 1', 'Class II', 'Class 0']);
    expect(p.classes[0].nextClassId).toBe(ids.c1);
  });

  it('active / inactive for classes and sections; there is no delete', async () => {
    await expectStatus(call('patch', `${M}/sections/${ids.c1b}/status`, { isActive: false }), 200);
    await expectStatus(call('patch', `${M}/${ids.c2}/status`, { isActive: false }), 200);
    const m = await expectStatus(call('get', M), 200);
    expect(m.classes.find((c: any) => c.id === ids.c2).is_active).toBe(false);
    const r = await request(app).delete(`${M}/${ids.c2}`).set('Authorization', `Bearer ${T}`);
    expect(r.status).toBe(404);
    // Nursery's next class skips nothing; Class 1's next active class is none (Class II inactive)
    const p = await expectStatus(call('get', '/api/v1/fees/promotion/classes'), 200);
    expect(p.classes.find((c: any) => c.id === ids.c1).nextClassId).toBeNull();
    const logs = m.logs.map((l: any) => l.action);
    expect(logs).toEqual(expect.arrayContaining(['ADD_CLASS', 'ORDER', 'RENAME', 'ADD_SECTION', 'DEACTIVATE']));
  });

  const admit = (adm: string, cls: string, sec?: string) => call('post', '/api/v1/admin/students', {
    admission_number: `${adm}-${RUN}`, first_name: adm, last_name: 'Test', class_name: cls, ...(sec !== undefined ? { section_name: sec } : {}),
  });

  it('admission accepts only active master classes and sections, by exact name', async () => {
    const ok = await expectStatus(admit('A1', 'class  1', 'a'), 201);
    expect([ok.class_name, ok.section_name]).toEqual(['Class 1', 'A']);
    const before = await countClasses();
    expect((await expectStatus(admit('A2', 'Grade 10', 'A'), 400)).error).toContain(`Class 'Grade 10' is not in the Class & Section master`);
    expect((await expectStatus(admit('A3', '1', 'A'), 400)).error).toContain('is not in the Class & Section master');
    expect((await expectStatus(admit('A4', 'Class 1', 'Section A'), 400)).error).toContain(`Section 'Section A' is not in Class 1`);
    expect((await expectStatus(admit('A5', 'Class 1', 'B'), 400)).error).toContain('inactive');
    expect((await expectStatus(admit('A6', 'Class II', 'A'), 400)).error).toContain('inactive');
    expect(await countClasses()).toBe(before); // nothing was created
  });

  it('bulk upload: one wrong class or section rejects the whole file', async () => {
    const before = await countStudents();
    const bad = await expectStatus(call('post', '/api/v1/admin/students/bulk-upload', { students: [
      { admission_no: `B1-${RUN}`, first_name: 'Good', class_name: 'Class 1', section_name: 'A' },
      { admission_no: `B2-${RUN}`, first_name: 'Bad', class_name: 'Grade 10', section_name: 'A' },
      { admission_no: `B3-${RUN}`, first_name: 'NoClass' },
    ] }), 400);
    expect(bad.error).toContain('File not imported: 2 rows');
    expect(bad.error).toContain('Row 2 (Bad)');
    expect(bad.error).toContain('Row 3 (NoClass): Class is blank');
    expect(await countStudents()).toBe(before);
    await expectStatus(call('post', '/api/v1/admin/students/bulk-upload', { students: [
      { admission_no: `B1-${RUN}`, first_name: 'Good', class_name: 'CLASS 1', section_name: 'A' },
      { admission_no: `B4-${RUN}`, first_name: 'NoSection', class_name: 'Nursery' },
    ] }), 200);
    expect(await countStudents()).toBe(before + 2);
  });

  it('Excel import: whole file rejected on a wrong class; classes list shows active only', async () => {
    const classes = await expectStatus(call('get', '/api/v1/admissions/classes'), 200);
    expect(classes.map((c: any) => c.class_name)).toEqual(['Nursery', 'Class 1']);
    expect(classes.find((c: any) => c.class_name === 'Class 1').sections).toEqual(['A', 'D']);

    const tpl = await request(app).get('/api/v1/admissions/import-template').set('Authorization', `Bearer ${T}`).buffer(true)
      .parse((res, cb) => { const d: Buffer[] = []; res.on('data', (x: Buffer) => d.push(x)); res.on('end', () => cb(null, Buffer.concat(d))); });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(tpl.body);
    const ws = wb.getWorksheet('Students')!;
    const col: Record<string, number> = {};
    ws.getRow(1).eachCell((c, n) => { col[String(c.value)] = n; });
    const put = (r: number, v: Record<string, string>) => { for (const [k, x] of Object.entries(v)) ws.getRow(r).getCell(col[k]).value = x; };
    put(2, { 'Student Name': 'Xl One', Class: 'Class 1', Section: 'A' });
    put(3, { 'Student Name': 'Xl Two', Class: 'Class 3', Section: 'A' });
    const file = Buffer.from(await wb.xlsx.writeBuffer());
    const before = await countStudents();
    const r = await request(app).post('/api/v1/admissions/import').set('Authorization', `Bearer ${T}`)
      .attach('file', file, 'students.xlsx');
    expect(r.status).toBe(400);
    expect(r.body.error).toContain(`Row 3 (Xl Two): Class 'Class 3' is not in the Class & Section master`);
    expect(r.body.rows).toHaveLength(1);
    expect(await countStudents()).toBe(before);

    put(3, { Class: 'Nursery' });
    const ok = await request(app).post('/api/v1/admissions/import').set('Authorization', `Bearer ${T}`)
      .attach('file', Buffer.from(await wb.xlsx.writeBuffer()), 'students.xlsx');
    expect(ok.status).toBe(200);
    expect(ok.body.data.created).toHaveLength(2);
  });

  it('only users with the Class & Section menu can change the master', async () => {
    const u = await q1(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [ids.school, `lim_cm${RUN}`.toLowerCase()]);
    await pool.query(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = 'ADMIN'`, [u.id]);
    await pool.query(`INSERT INTO admin_user_profiles (user_id, school_id, full_name, full_access, menu_access) VALUES ($1,$2,'Limited',FALSE,'["/fees"]')`, [u.id, ids.school]);
    const L = jwt.sign({ userId: u.id, schoolId: ids.school, identifier: 'lim', email: null, roles: ['ADMIN'], profileId: null, wingId: null, classId: null, sectionId: null }, env.JWT_SECRET, { expiresIn: '1h' });
    expect((await request(app).get(M).set('Authorization', `Bearer ${L}`)).status).toBe(200);
    expect((await request(app).post(M).set('Authorization', `Bearer ${L}`).send({ name: 'Class 9' })).status).toBe(403);
  });
});
