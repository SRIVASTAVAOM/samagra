/**
 * Promote Class + Last Year Balance, end to end against PostgreSQL.
 * Creates a fresh test school: 2025-26 (previous) and 2026-27 (current).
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

const api = (method: 'get' | 'post' | 'put', url: string, body?: any) => {
  const r = request(app)[method](`/api/v1/fees${url}`).set('Authorization', `Bearer ${T}`);
  return body !== undefined ? r.send(body) : r;
};
const ok = async (p: any, status = 200) => {
  const r = await p;
  if (r.status !== status) throw new Error(`Expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body.data !== undefined ? r.body.data : r.body;
};
const fails = async (p: any, status: number) => {
  const r = await p;
  if (r.status !== status) throw new Error(`Expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body;
};
const n = (v: any) => Number(v);
const roleId = async (name: string) => (await pool.query('SELECT id FROM roles WHERE name = $1', [name])).rows[0].id;

async function makeClass(name: string, sections = ['A']) {
  const c = (await pool.query(`INSERT INTO classes (school_id, wing_id, name) VALUES ($1,$2,$3) RETURNING id`, [ids.school, ids.wing, name])).rows[0];
  const out: any = { classId: c.id };
  for (const s of sections) out[s] = (await pool.query(`INSERT INTO sections (class_id, name) VALUES ($1,$2) RETURNING id`, [c.id, s])).rows[0].id;
  return out;
}
async function makeStudent(adm: string, first: string, cls: any) {
  const u = (await pool.query(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [ids.school, `${adm}_${RUN}`.toLowerCase()])).rows[0];
  await pool.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2)', [u.id, await roleId('STUDENT')]);
  return (await pool.query(`
    INSERT INTO student_profiles (user_id, admission_number, first_name, last_name, current_class_id, current_section_id, admission_date, father_name)
    VALUES ($1,$2,$3,'Test',$4,$5,'2025-04-01','Father') RETURNING id`, [u.id, `${adm}-${RUN}`, first, cls.classId, cls.A])).rows[0].id;
}

beforeAll(async () => {
  const s = (await pool.query(`INSERT INTO schools (name, code) VALUES ($1,$2) RETURNING id`, [`Promo ${RUN}`, `P${RUN}`])).rows[0];
  ids.school = s.id;
  ids.wing = (await pool.query(`INSERT INTO wings (school_id, name) VALUES ($1,'Primary') RETURNING id`, [s.id])).rows[0].id;
  ids.old = (await pool.query(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2025-2026','2025-04-01','2026-03-31',FALSE) RETURNING id`, [s.id])).rows[0].id;
  ids.cur = (await pool.query(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2026-2027','2026-04-01','2027-03-31',TRUE) RETURNING id`, [s.id])).rows[0].id;
  const admin = (await pool.query(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [s.id, `admin_p${RUN}`.toLowerCase()])).rows[0];
  await pool.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2)', [admin.id, await roleId('ADMIN')]);
  T = jwt.sign({ userId: admin.id, schoolId: s.id, identifier: 'admin', email: null, roles: ['ADMIN'], profileId: null, wingId: null, classId: null, sectionId: null },
    env.JWT_SECRET, { expiresIn: '1h' });
  // Created out of order on purpose; the saved class order decides
  ids.c2 = await makeClass('Class 2', ['A', 'B']);
  ids.c1 = await makeClass('Class 1');
  ids.nur = await makeClass('Nursery');
  ids.s1 = await makeStudent('P001', 'Aman', ids.c1);
  ids.s2 = await makeStudent('P002', 'Bela', ids.c1);
  ids.s3 = await makeStudent('P003', 'Chirag', ids.c1);
  ids.s4 = await makeStudent('P004', 'Disha', ids.c1);
});

afterAll(async () => { await feePool.end(); await pool.end(); });

describe('Promote Class', () => {
  it('sets up both years: months, tuition 1000/month, late fee, categories', async () => {
    for (const y of [ids.old, ids.cur]) {
      const p = await ok(api('post', `/years/${y}/periods/monthly`, { dueDay: 10 }), 201);
      ids[`p_${y}`] = Object.fromEntries(p.map((x: any) => [x.code, x.id]));
    }
    ids.tuition = (await ok(api('post', '/heads', { code: 'TUITION', name: 'Tuition Fee', headType: 'RECURRING', priority: 10 }), 201)).id;
    ids.staff = (await ok(api('post', '/categories', { name: 'Staff Ward' }), 201)).id;
    const all = [ids.nur.classId, ids.c1.classId, ids.c2.classId];
    for (const y of [ids.old, ids.cur]) {
      await ok(api('post', '/fee-structure', { sessionId: y, classIds: all, headId: ids.tuition, amountEveryPeriod: 1000 }));
      await ok(api('put', '/fine-rule', { sessionId: y, fineType: 'FLAT', amount: 100, graceDays: 0 }));
    }
    for (const s of [ids.s1, ids.s2, ids.s3, ids.s4]) {
      const r = await ok(api('put', `/students/${s}/enrollment`, { sessionId: ids.old, classId: ids.c1.classId, sectionId: ids.c1.A }));
      ids[`e_${s}`] = r.enrollment.id;
    }
    ids.e1 = ids[`e_${ids.s1}`]; ids.e2 = ids[`e_${ids.s2}`]; ids.e3 = ids[`e_${ids.s3}`]; ids.e4 = ids[`e_${ids.s4}`];
    // Aman pays 10,000 of 12,000 in the old year (balance 2,000)
    await ok(api('post', '/collect', { enrollmentId: ids.e1, receiptDate: '2025-04-05', allocation: { mode: 'ITEMS', items:
      (await ok(api('get', `/ledger/${ids.e1}`))).dues.slice(0, 10).map((d: any) => ({ dueId: d.due_id, amount: 1000 })) },
      payments: [{ mode: 'CASH', amount: 10000 }] }), 201);
  });

  it('class order: saved order drives next class and sorting', async () => {
    let c = await ok(api('get', '/promotion/classes'));
    expect(c.orderSet).toBe(false);
    await fails(api('put', '/promotion/class-order', { classIds: [ids.c1.classId, ids.c1.classId] }), 400);
    await ok(api('put', '/promotion/class-order', { classIds: [ids.nur.classId, ids.c1.classId, ids.c2.classId] }));
    c = await ok(api('get', '/promotion/classes'));
    expect(c.orderSet).toBe(true);
    expect(c.classes.map((x: any) => x.name)).toEqual(['Nursery', 'Class 1', 'Class 2']);
    expect(c.classes[1].nextClassId).toBe(ids.c2.classId);
    expect(c.classes[2].nextClassId).toBeNull();
  });

  it('lists students of the From class with balance', async () => {
    const q = `fromSessionId=${ids.old}&toSessionId=${ids.cur}&classId=${ids.c1.classId}`;
    const list = await ok(api('get', `/promotion/students?${q}`));
    expect(list.length).toBe(4);
    expect(n(list.find((x: any) => x.enrollment_id == ids.e1).balance)).toBe(2000);
    await fails(api('get', `/promotion/students?fromSessionId=${ids.cur}&toSessionId=${ids.old}&classId=${ids.c1.classId}`), 400);
  });

  it('promotes with category change and Last Year Balance in the new year', async () => {
    const r = await ok(api('post', '/promotion/promote', {
      fromSessionId: ids.old, toSessionId: ids.cur, fromClassId: ids.c1.classId, toClassId: ids.c2.classId, toSectionId: ids.c2.B,
      lastYearBalanceIn: 'NEW', students: [{ enrollmentId: ids.e1 }, { enrollmentId: ids.e2, feeCategoryId: ids.staff }] }));
    expect(r.promoted).toBe(2);
    expect(r.currentClassUpdated).toBe(true);
    const sp = (await pool.query('SELECT current_class_id, current_section_id FROM student_profiles WHERE id = $1', [ids.s1])).rows[0];
    expect(sp).toEqual({ current_class_id: ids.c2.classId, current_section_id: ids.c2.B });
    const ne = (await pool.query('SELECT * FROM fee_enrollments WHERE student_id = $1 AND session_id = $2', [ids.s2, ids.cur])).rows[0];
    expect(n(ne.fee_category_id)).toBe(n(ids.staff));
    expect(n(ne.promoted_from_enrollment_id)).toBe(n(ids.e2));
    ids.n1 = (await pool.query('SELECT id FROM fee_enrollments WHERE student_id = $1 AND session_id = $2', [ids.s1, ids.cur])).rows[0].id;
  });

  it('duplicate block: cannot promote the same student twice', async () => {
    const b = await fails(api('post', '/promotion/promote', {
      fromSessionId: ids.old, toSessionId: ids.cur, fromClassId: ids.c1.classId, toClassId: ids.c2.classId, toSectionId: ids.c2.A,
      lastYearBalanceIn: 'OLD', students: [{ enrollmentId: ids.e1 }, { enrollmentId: ids.e3 }] }), 400);
    expect(b.code).toBe('ALREADY_PROMOTED');
    const list = await ok(api('get', `/promotion/students?fromSessionId=${ids.old}&toSessionId=${ids.cur}&classId=${ids.c1.classId}`));
    expect(list.find((x: any) => x.enrollment_id == ids.e1).target_class).toBe('Class 2');
  });

  it('balance shows in both years but is counted once', async () => {
    const neu = await ok(api('get', `/ledger/${ids.n1}`));
    expect(neu.totals.lastYearBalance).toBe(2000);
    expect(neu.totals.balance).toBe(12000 + 2000);
    expect(neu.lastYear.collectHere).toBe(2000);
    expect(neu.dues.filter((d: any) => d.last_year).length).toBe(12);
    const old = await ok(api('get', `/ledger/${ids.e1}`));
    expect(old.totals.carriedForward).toBe(2000);
    expect(old.totals.balance).toBe(0);
    expect(old.carriedTo.session_name).toBe('2026-2027');
    // Old-year class summary excludes it, new-year summary includes it
    const oldSum = await ok(api('get', `/reports/student-summary?sessionId=${ids.old}`));
    const a = oldSum.find((x: any) => x.name === 'Aman Test');
    expect([n(a.balance), n(a.carried_forward)]).toEqual([0, 2000]);
    const newSum = await ok(api('get', `/reports/student-summary?sessionId=${ids.cur}`));
    const b = newSum.find((x: any) => x.name === 'Aman Test');
    expect([n(b.balance), n(b.last_year_balance)]).toEqual([14000, 2000]);
  });

  it('collect: blocked in the old year, collected in the new year series without late fee', async () => {
    await fails(api('post', '/collect/preview', { enrollmentId: ids.e1, receiptDate: '2026-03-31', allocation: { mode: 'AUTO', amount: 100 } }), 400);
    const pv = await ok(api('post', '/collect/preview', { enrollmentId: ids.n1, receiptDate: '2026-04-05', allocation: { mode: 'AUTO', amount: 2500 } }));
    expect(pv.items.map((i: any) => `${i.periodCode}:${i.amount}`)).toEqual(['FEB:1000', 'MAR:1000', 'APR:500']);
    expect(pv.fineTotal).toBe(0);
    const r = await ok(api('post', '/collect', { enrollmentId: ids.n1, receiptDate: '2026-04-05', allocation: { mode: 'AUTO', amount: 2500 },
      payments: [{ mode: 'CASH', amount: 2500 }] }), 201);
    expect(r.receipt_code).toMatch(/\/2026-27\/000001$/);
    expect(r.items.filter((i: any) => i.is_last_year).length).toBe(2);
    expect((await ok(api('get', `/ledger/${ids.e1}`))).totals.carriedForward).toBe(0);
    const neu = await ok(api('get', `/ledger/${ids.n1}`));
    expect([neu.totals.lastYearBalance, neu.totals.balance]).toEqual([0, 11500]);
  });

  it('OLD option: balance stays in the old year and the new year only shows it', async () => {
    await ok(api('post', '/promotion/promote', {
      fromSessionId: ids.old, toSessionId: ids.cur, fromClassId: ids.c1.classId, toClassId: ids.c2.classId, toSectionId: ids.c2.A,
      lastYearBalanceIn: 'OLD', students: [{ enrollmentId: ids.e4 }] }));
    const n4 = (await pool.query('SELECT id FROM fee_enrollments WHERE student_id = $1 AND session_id = $2', [ids.s4, ids.cur])).rows[0].id;
    const neu = await ok(api('get', `/ledger/${n4}`));
    expect(neu.lastYear).toMatchObject({ total: 12000, collectHere: 0 });
    expect(neu.totals.balance).toBe(12000);
    expect((await ok(api('get', `/ledger/${ids.e4}`))).totals.balance).toBe(12000);
    await ok(api('post', '/collect/preview', { enrollmentId: ids.e4, receiptDate: '2026-03-31', allocation: { mode: 'AUTO', amount: 100 } }));
  });

  it('not promoted list, and Passed Out', async () => {
    let np = await ok(api('get', `/promotion/not-promoted?fromSessionId=${ids.old}&toSessionId=${ids.cur}`));
    expect(np.map((x: any) => x.name)).toEqual(['Chirag Test']);
    const r = await ok(api('post', '/promotion/promote', {
      fromSessionId: ids.old, toSessionId: ids.cur, fromClassId: ids.c1.classId, toClassId: null, students: [{ enrollmentId: ids.e3 }] }));
    expect(r.passedOut).toBe(1);
    np = await ok(api('get', `/promotion/not-promoted?fromSessionId=${ids.old}&toSessionId=${ids.cur}&classId=${ids.c1.classId}`));
    expect(np[0].exit_status).toBe('PASSED_OUT');
  });

  it('data checks report no issues', async () => {
    const h = await ok(api('get', `/reports/health?sessionId=${ids.cur}`));
    for (const [k, v] of Object.entries(h)) if (Array.isArray(v)) expect([k, (v as any[]).length]).toEqual([k, 0]);
  });
});
