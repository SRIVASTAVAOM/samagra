/**
 * Fee module end-to-end tests against PostgreSQL, covering a full academic year.
 * Each run creates two fresh test schools (A and B) so it never touches other data.
 * Tests run in order and build on each other's data.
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
let T = ''; // admin token, school A

const api = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, body?: any, token = T) => {
  const r = request(app)[method](`/api/v1/fees${url}`).set('Authorization', `Bearer ${token}`);
  return body !== undefined ? r.send(body) : r;
};
const pub = (method: 'get' | 'post', url: string, body?: any) => {
  const r = request(app)[method](`/api/v1/fees${url}`);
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
const ledger = (en: number) => ok(api('get', `/ledger/${en}`));
const due = (l: any, head: string, period: string | null) => l.dues.find((d: any) => d.head_code === head && d.period_code === period);
const n = (v: any) => Number(v);

async function roleId(name: string) {
  return (await pool.query('SELECT id FROM roles WHERE name = $1', [name])).rows[0].id;
}

async function makeSchool(tag: string) {
  const code = `T${tag}${RUN}`;
  const s = (await pool.query(`INSERT INTO schools (name, code) VALUES ($1,$2) RETURNING id`, [`Test School ${tag} ${RUN}`, code])).rows[0];
  const wing = (await pool.query(`INSERT INTO wings (school_id, name) VALUES ($1,'Primary') RETURNING id`, [s.id])).rows[0];
  const year = (await pool.query(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2026-2027','2026-04-01','2027-03-31',TRUE) RETURNING id`, [s.id])).rows[0];
  const admin = (await pool.query(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [s.id, `admin_${code}`.toLowerCase()])).rows[0];
  await pool.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2)', [admin.id, await roleId('ADMIN')]);
  const token = jwt.sign({ userId: admin.id, schoolId: s.id, identifier: `admin_${code}`, email: null, roles: ['ADMIN'], profileId: null, wingId: null, classId: null, sectionId: null },
    env.JWT_SECRET, { expiresIn: '1h' });
  return { schoolId: s.id, wingId: wing.id, yearId: year.id, token, code };
}

async function makeClass(schoolId: string, wingId: string, name: string) {
  const c = (await pool.query(`INSERT INTO classes (school_id, wing_id, name) VALUES ($1,$2,$3) RETURNING id`, [schoolId, wingId, name])).rows[0];
  const sec = (await pool.query(`INSERT INTO sections (class_id, name) VALUES ($1,'A') RETURNING id`, [c.id])).rows[0];
  return { classId: c.id, sectionId: sec.id };
}

async function makeStudent(schoolId: string, adm: string, first: string, cls: { classId: string; sectionId: string }, admissionDate: string, phone: string) {
  const u = (await pool.query(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [schoolId, `${adm}_${RUN}`.toLowerCase()])).rows[0];
  await pool.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2)', [u.id, await roleId('STUDENT')]);
  const sp = (await pool.query(`
    INSERT INTO student_profiles (user_id, admission_number, first_name, last_name, current_class_id, current_section_id, admission_date, emergency_phone, father_name)
    VALUES ($1,$2,$3,'Test',$4,$5,$6,$7,'Father') RETURNING id`, [u.id, `${adm}-${RUN}`, first, cls.classId, cls.sectionId, admissionDate, phone])).rows[0];
  const token = jwt.sign({ userId: u.id, schoolId, identifier: adm, email: null, roles: ['STUDENT'], profileId: sp.id, wingId: null, classId: cls.classId, sectionId: cls.sectionId },
    env.JWT_SECRET, { expiresIn: '1h' });
  return { studentId: sp.id, admNo: `${adm}-${RUN}`, token };
}

beforeAll(async () => {
  const A = await makeSchool('A');
  const B = await makeSchool('B');
  T = A.token; ids.tokenB = B.token;
  ids.schoolA = A.schoolId; ids.session = A.yearId; ids.sessionB = B.yearId;
  ids.I = await makeClass(A.schoolId, A.wingId, 'Class 1');
  ids.II = await makeClass(A.schoolId, A.wingId, 'Class 2');
  ids.st1 = await makeStudent(A.schoolId, 'A001', 'Aarav', ids.I, '2026-04-01', '9876543210');   // new admission
  ids.st2 = await makeStudent(A.schoolId, 'A002', 'Bhavna', ids.I, '2025-04-01', '9876500000');  // continuing
  ids.st3 = await makeStudent(A.schoolId, 'B001', 'Chetan', ids.II, '2025-04-01', '9000000001');
  ids.st4 = await makeStudent(A.schoolId, 'B002', 'Divya', ids.II, '2025-04-01', '9000000002');
  process.env.RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || '';
});

afterAll(async () => {
  await feePool.end();
  await pool.end();
});

describe('Setup', () => {
  it('requires a login, and an admin role', async () => {
    await fails(pub('get', '/setup/context'), 401);
    const st = ids.st1.token;
    await fails(api('get', '/setup/context', undefined, st), 403);
  });

  it('context lists the academic year, classes and system heads', async () => {
    const c = await ok(api('get', '/setup/context'));
    expect(c.currentYearId).toBe(ids.session);
    expect(c.classes.map((x: any) => x.name)).toEqual(['Class 1', 'Class 2']);
    expect(c.heads.map((h: any) => h.code).sort()).toEqual(['CHQ_BOUNCE', 'LATE_FINE', 'TRANSPORT']);
    expect(c.categories.map((x: any) => x.name)).toEqual(['GENERAL']);
  });

  it('creates 12 billing months (no transport in JUN), only once', async () => {
    const periods = await ok(api('post', `/years/${ids.session}/periods/monthly`, { dueDay: 10, noTransportMonths: ['JUN'] }), 201);
    expect(periods.map((p: any) => p.code)).toEqual(['APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC', 'JAN', 'FEB', 'MAR']);
    expect(periods[0].due_date).toBe('2026-04-10');
    expect(periods[11].due_date).toBe('2027-03-10');
    expect(periods.find((p: any) => p.code === 'JUN').transport_applicable).toBe(false);
    ids.p = Object.fromEntries(periods.map((p: any) => [p.code, p.id]));
    await fails(api('post', `/years/${ids.session}/periods/monthly`, {}), 400);
  });

  it('heads, category, bank, late fee rule', async () => {
    ids.tuition = (await ok(api('post', '/heads', { code: 'TUITION', name: 'Tuition Fee', headType: 'RECURRING', priority: 10 }), 201)).id;
    ids.admission = (await ok(api('post', '/heads', { code: 'ADMISSION', name: 'Admission Fee', headType: 'ONE_TIME', priority: 5 }), 201)).id;
    ids.caution = (await ok(api('post', '/heads', { code: 'CAUTION', name: 'Caution Money', headType: 'ONE_TIME', isRefundable: true, priority: 20 }), 201)).id;
    const heads = await ok(api('get', '/heads'));
    ids.transportHead = heads.find((h: any) => h.code === 'TRANSPORT').id;
    ids.staff = (await ok(api('post', '/categories', { name: 'Staff Ward' }), 201)).id;
    ids.bank = (await ok(api('post', '/banks', { name: 'SBI' }), 201)).id;
    await ok(api('put', '/fine-rule', { sessionId: ids.session, fineType: 'PER_DAY', amount: 10, graceDays: 5, maxAmount: 300 }));
  });

  it('fee structure: monthly tuition, admission for NEW only, caution in APR', async () => {
    const both = [ids.I.classId, ids.II.classId];
    await ok(api('post', '/fee-structure', { sessionId: ids.session, classIds: both, headId: ids.tuition, amountEveryPeriod: 2000 }));
    await ok(api('post', '/fee-structure', { sessionId: ids.session, classIds: [ids.I.classId], headId: ids.admission, appliesTo: 'NEW', amounts: [{ periodId: ids.p.APR, amount: 5000 }] }));
    await ok(api('post', '/fee-structure', { sessionId: ids.session, classIds: both, headId: ids.caution, amounts: [{ periodId: ids.p.APR, amount: 1000 }] }));
    await fails(api('post', '/fee-structure', { sessionId: ids.session, classIds: [ids.I.classId], headId: ids.transportHead, amountEveryPeriod: 500 }), 400);
    await ok(api('post', '/category-rules', { sessionId: ids.session, categoryId: ids.staff, headId: ids.tuition, concType: 'PERCENT', value: 50 }), 201);
    const grid = await ok(api('get', `/fee-structure?sessionId=${ids.session}&classId=${ids.I.classId}`));
    expect(grid.length).toBe(12 + 1 + 1);
  });

  it('transport route with stops', async () => {
    const bus = await ok(api('post', '/transport/buses', { busNo: 'up65 ab 1234', driverName: 'Ramesh' }), 201);
    const r = await ok(api('post', '/transport/routes', { sessionId: ids.session, busId: bus.id, name: 'Route 1', stops: [{ name: 'Lanka', monthlyFare: 800 }, { name: 'BHU', monthlyFare: 600 }] }), 201);
    ids.stopLanka = r.stops[0].id; ids.stopBHU = r.stops[1].id;
  });
});

describe('Students and dues', () => {
  it('sync from Student Directory enrolls active students and generates dues', async () => {
    const r = await ok(api('post', '/enrollments/sync', { sessionId: ids.session }));
    expect(r.added).toBe(4);
    const list = await ok(api('get', `/students?q=${RUN}`));
    const en = (adm: string) => list.find((s: any) => s.adm_no === adm).enrollment_id;
    ids.s1 = en(ids.st1.admNo); ids.s2 = en(ids.st2.admNo); ids.s3 = en(ids.st3.admNo); ids.s4 = en(ids.st4.admNo);
    const l = await ledger(ids.s1);
    expect(l.student.is_new_admission).toBe(true);
    expect(l.totals.net).toBe(30000); // 12 x 2000 + 5000 admission + 1000 caution
    expect(l.student.category).toBe('GENERAL');
    const again = await ok(api('post', '/enrollments/sync', { sessionId: ids.session }));
    expect(again.added).toBe(0);
  });

  it('staff ward category gets 50% tuition concession automatically', async () => {
    const r = await ok(api('put', `/students/${ids.st2.studentId}/enrollment`, { sessionId: ids.session, classId: ids.I.classId, sectionId: ids.I.sectionId, feeCategoryId: ids.staff }));
    expect(r.dues.categoryConcessions).toBe(12);
    const l = await ledger(ids.s2);
    expect(l.totals.gross).toBe(25000);
    expect(l.totals.concession).toBe(12000);
    expect(l.totals.net).toBe(13000);
    await ok(api('put', `/students/${ids.st4.studentId}/enrollment`, { sessionId: ids.session, classId: ids.II.classId, feeCategoryId: ids.staff }));
  });

  it('transport from APR: 11 months x 800 (JUN excluded)', async () => {
    await ok(api('post', '/transport/assign', { enrollmentId: ids.s1, stopId: ids.stopLanka, fromPeriodId: ids.p.APR }));
    const l = await ledger(ids.s1);
    const tr = l.dues.filter((d: any) => d.head_code === 'TRANSPORT');
    expect(tr.length).toBe(11);
    expect(tr.find((d: any) => d.period_code === 'JUN')).toBeUndefined();
    expect(l.totals.net).toBe(30000 + 8800);
  });

  it('re-running generation changes nothing', async () => {
    const r = await ok(api('post', '/dues/generate', { sessionId: ids.session }));
    expect(r).toMatchObject({ inserted: 0, updated: 0, voided: 0, students: 4 });
  });
});

describe('Collection', () => {
  it('AUTO 9000 on 5 Apr: all of APR + 200 of MAY tuition, no late fee', async () => {
    const body = { enrollmentId: ids.s1, receiptDate: '2026-04-05', allocation: { mode: 'AUTO', amount: 9000 } };
    const pv = await ok(api('post', '/collect/preview', body));
    expect(pv.fineTotal).toBe(0);
    expect(pv.items.map((i: any) => `${i.headCode}:${i.periodCode}:${i.amount}`)).toEqual([
      'ADMISSION:APR:5000', 'TUITION:APR:2000', 'CAUTION:APR:1000', 'TRANSPORT:APR:800', 'TUITION:MAY:200']);
    await fails(api('post', '/collect', { ...body, payments: [{ mode: 'CASH', amount: 8999 }] }), 400);
    const r = await ok(api('post', '/collect', { ...body, payments: [{ mode: 'CASH', amount: 9000 }] }), 201);
    expect(r.receipt_code).toBe('R/2026-27/000001');
    expect(r.items.length).toBe(5);
    expect(r.student_name).toBe('Aarav Test');
    ids.r1 = r.id;
  });

  it('cannot collect more than the outstanding dues', async () => {
    const r = await fails(api('post', '/collect/preview', { enrollmentId: ids.s1, receiptDate: '2026-04-05', allocation: { mode: 'AUTO', amount: 100000 } }), 400);
    expect(r.code).toBe('OVERPAY');
    expect(r.details.maxAmount).toBe(38800 - 9000);
  });

  it('ITEMS + late fee + waiver + cash/cheque split', async () => {
    const l = await ledger(ids.s1);
    const items = [
      { dueId: due(l, 'TUITION', 'MAY').due_id, amount: 1800 },
      { dueId: due(l, 'TRANSPORT', 'MAY').due_id, amount: 800 },
      { dueId: due(l, 'TUITION', 'JUN').due_id, amount: 2000 },
    ];
    const base = { enrollmentId: ids.s1, receiptDate: '2026-06-20', allocation: { mode: 'ITEMS', items }, fineWaiver: { amount: 100, reason: 'Parent request' } };
    const pv = await ok(api('post', '/collect/preview', base));
    expect(pv.fineLines.map((f: any) => `${f.periodCode}:${f.amount}`)).toEqual(['MAY:300', 'JUN:100']);
    expect(pv.payable).toBe(4600 + 400 - 100);
    await fails(api('post', '/collect', { ...base, payments: [{ mode: 'CASH', amount: 1900 }, { mode: 'CHEQUE', amount: 3000, instrumentNo: '123456' }] }), 400);
    const r = await ok(api('post', '/collect', { ...base,
      payments: [{ mode: 'CASH', amount: 1900 }, { mode: 'CHEQUE', amount: 3000, instrumentNo: '123456', instrumentDate: '2026-06-20', bankId: ids.bank }] }), 201);
    expect(n(r.total_amount)).toBe(4900);
    expect(n(r.fine_amount)).toBe(300);
    expect(r.payments.find((p: any) => p.mode === 'CHEQUE').status).toBe('PENDING');
    ids.chequeId = r.payments.find((p: any) => p.mode === 'CHEQUE').id;
    const after = await ledger(ids.s1);
    expect(after.dues.filter((d: any) => d.head_code === 'LATE_FINE').length).toBe(2);
  });

  it('cheque return: receipt returned, charge added, cash re-issued on a new receipt', async () => {
    const r = await ok(api('post', `/payments/${ids.chequeId}/bounce`, { bounceDate: '2026-06-25', charge: 250, reason: 'Insufficient funds' }));
    expect(n(r.replacement.total_amount)).toBe(1900);
    expect(r.replacement.receipt_code).toBe('R/2026-27/000003');
    ids.r3 = r.replacement.id;
    const l = await ledger(ids.s1);
    expect(n(due(l, 'TUITION', 'MAY').balance)).toBe(0);
    expect(n(due(l, 'TRANSPORT', 'MAY').balance)).toBe(700);
    expect(n(due(l, 'TUITION', 'JUN').balance)).toBe(2000);
    expect(n(due(l, 'CHQ_BOUNCE', null).balance)).toBe(250);
    const fines = l.dues.filter((d: any) => d.head_code === 'LATE_FINE');
    expect(fines.reduce((a: number, d: any) => a + n(d.balance), 0)).toBe(300);
    await fails(api('post', `/payments/${ids.chequeId}/bounce`, { reason: 'again' }), 400);
  });

  it('cancelling a receipt reopens its dues; cannot cancel twice', async () => {
    await fails(api('post', `/receipts/${ids.r3}/cancel`, { reason: 'abc' }), 400);
    await ok(api('post', `/receipts/${ids.r3}/cancel`, { reason: 'Issued to the wrong student' }));
    const l = await ledger(ids.s1);
    expect(n(due(l, 'TUITION', 'MAY').balance)).toBe(1800);
    await fails(api('post', `/receipts/${ids.r3}/cancel`, { reason: 'Issued to the wrong student' }), 400);
  });

  it('refunds: refundable heads only, up to the paid amount; blocks cancellation', async () => {
    const l = await ledger(ids.s1);
    await fails(api('post', '/refunds', { dueId: due(l, 'TUITION', 'APR').due_id, amount: 100, mode: 'CASH', reason: 'x test' }), 400);
    await ok(api('post', '/refunds', { dueId: due(l, 'CAUTION', 'APR').due_id, amount: 600, mode: 'CASH', reason: 'TC refund' }), 201);
    const over = await fails(api('post', '/refunds', { dueId: due(l, 'CAUTION', 'APR').due_id, amount: 500, mode: 'CASH', reason: 'TC refund' }), 400);
    expect(over.code).toBe('OVER_REFUND');
    const c = await fails(api('post', `/receipts/${ids.r1}/cancel`, { reason: 'test cancel' }), 400);
    expect(c.code).toBe('HAS_REFUND');
  });

  it('20 concurrent collections: unique receipt numbers, no over-collection', async () => {
    const before = await ledger(ids.s2);
    const res = await Promise.all(Array.from({ length: 20 }, () => api('post', '/collect', {
      enrollmentId: ids.s2, receiptDate: '2026-04-08', allocation: { mode: 'AUTO', amount: 100 }, payments: [{ mode: 'CASH', amount: 100 }] })));
    expect(res.every((r) => r.status === 201)).toBe(true);
    expect(new Set(res.map((r) => r.body.data.receipt_code)).size).toBe(20);
    const after = await ledger(ids.s2);
    expect(after.totals.paid - before.totals.paid).toBe(2000);
    expect(after.dues.every((d: any) => n(d.balance) >= 0)).toBe(true);
  });
});

describe('Concessions, structure change, exit, transport change', () => {
  it('manual concession of 500 on JUL-SEP tuition, and its removal', async () => {
    const r = await ok(api('post', '/concessions', { enrollmentId: ids.s1, headIds: [ids.tuition], periodIds: [ids.p.JUL, ids.p.AUG, ids.p.SEP], concType: 'FLAT', value: 500, reason: 'Sibling' }), 201);
    expect(r.applied.length).toBe(3);
    expect(r.total).toBe(1500);
    expect(n(due(await ledger(ids.s1), 'TUITION', 'JUL').net_amount)).toBe(1500);
    await ok(api('delete', `/concessions/${r.applied[0].concessionId}`));
    expect(n(due(await ledger(ids.s1), 'TUITION', 'JUL').net_amount)).toBe(2000);
  });

  it('tuition 2000 -> 2200 updates dues and recalculates category concessions', async () => {
    await ok(api('post', '/fee-structure', { sessionId: ids.session, classIds: [ids.I.classId], headId: ids.tuition, amountEveryPeriod: 2200 }));
    const g = await ok(api('post', '/dues/generate', { sessionId: ids.session, classId: ids.I.classId }));
    expect(g.updated).toBe(24);
    expect(g.conflicts.length).toBe(0);
    const l2 = await ledger(ids.s2);
    expect(n(due(l2, 'TUITION', 'DEC').concession)).toBe(1100);
    expect(n(due(l2, 'TUITION', 'APR').concession)).toBe(1000); // already paid, so the old concession is kept
  });

  it('withdrawal from DEC voids unpaid DEC-MAR dues and they are not regenerated', async () => {
    await ok(api('post', `/enrollments/${ids.s3}/exit`, { status: 'TC', leftDate: '2026-11-25', fromPeriodId: ids.p.DEC }));
    const l = await ledger(ids.s3);
    expect(l.dues.filter((d: any) => d.head_code === 'TUITION').map((d: any) => d.period_code)).toEqual(['APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV']);
    expect(l.student.exit_status).toBe('TC');
    const g = await ok(api('post', '/dues/generate', { sessionId: ids.session }));
    expect(g.inserted).toBe(0);
  });

  it('stop change from AUG: 800 until JUL, 600 from AUG; fare change updates dues', async () => {
    await ok(api('post', '/transport/assign', { enrollmentId: ids.s1, stopId: ids.stopBHU, fromPeriodId: ids.p.AUG }));
    let l = await ledger(ids.s1);
    expect(n(due(l, 'TRANSPORT', 'JUL').gross_amount)).toBe(800);
    expect(n(due(l, 'TRANSPORT', 'AUG').gross_amount)).toBe(600);
    await ok(api('patch', `/transport/stops/${ids.stopBHU}`, { monthlyFare: 650 }));
    l = await ledger(ids.s1);
    expect(n(due(l, 'TRANSPORT', 'MAR').gross_amount)).toBe(650);
  });
});

describe('Tenant isolation and shift', () => {
  it("another school cannot read or change this school's data", async () => {
    await fails(api('get', `/ledger/${ids.s1}`, undefined, ids.tokenB), 404);
    await fails(api('post', '/collect', { enrollmentId: ids.s1, allocation: { mode: 'AUTO', amount: 100 }, payments: [{ mode: 'CASH', amount: 100 }] }, ids.tokenB), 404);
    await fails(api('get', `/receipts/${ids.r1}`, undefined, ids.tokenB), 404);
    await fails(api('get', `/fee-structure?sessionId=${ids.session}`, undefined, ids.tokenB), 404);
    const list = await ok(api('get', '/students', undefined, ids.tokenB));
    expect(list.length).toBe(0);
  });

  it('shift cash reconciliation', async () => {
    await ok(api('post', '/shifts/open', { openingCash: 500 }), 201);
    await fails(api('post', '/shifts/open', { openingCash: 500 }), 400);
    const l4 = await ledger(ids.s4);
    const caution = l4.dues.find((d: any) => d.head_code === 'CAUTION');
    const body = { enrollmentId: ids.s4, allocation: { mode: 'ITEMS', items: [{ dueId: caution.due_id, amount: 1000 }] } };
    const pv = await ok(api('post', '/collect/preview', body));
    await ok(api('post', '/collect', { ...body, fineWaiver: pv.fineTotal ? { amount: pv.fineTotal, reason: 'test waive' } : undefined,
      payments: [{ mode: 'CASH', amount: 1000 }] }), 201);
    const closed = await ok(api('post', '/shifts/close', { countedCash: 1490 }));
    expect(n(closed.expected_cash)).toBe(1500);
    expect(n(closed.difference)).toBe(-10);
  });
});

describe('Online payment', () => {
  it('order -> mock pay -> verify -> receipt; verification is idempotent', async () => {
    const o = await ok(api('post', '/online/orders', { enrollmentId: ids.s4, allocation: { mode: 'AUTO', amount: 1500 } }), 201);
    const t = new URLSearchParams(o.payPath.split('?')[1]).get('t');
    const info = await ok(pub('get', `/public/orders/${o.gateway_order_id}?t=${t}`));
    expect(info.student_name).toBe('Divya Test');
    await fails(pub('get', `/public/orders/${o.gateway_order_id}?t=bad`), 401);
    // a login token cannot be used as a pay-link token
    await fails(pub('get', `/public/orders/${o.gateway_order_id}?t=${T}`), 401);
    await fails(pub('post', `/public/orders/${o.gateway_order_id}/verify?t=${t}`, { razorpay_payment_id: 'pay_x', razorpay_signature: 'f'.repeat(64) }), 400);
    const sig = await ok(pub('post', `/public/orders/${o.gateway_order_id}/mock-pay?t=${t}`));
    const v = await ok(pub('post', `/public/orders/${o.gateway_order_id}/verify?t=${t}`, sig));
    expect(v.status).toBe('PAID');
    const info2 = await ok(pub('get', `/public/orders/${o.gateway_order_id}?t=${t}`));
    expect(info2.receipt_code).toBeTruthy();
    const v2 = await ok(pub('post', `/public/orders/${o.gateway_order_id}/verify?t=${t}`, sig));
    expect(v2.status).toBe('PAID');
    const orders = await ok(api('get', '/online/orders'));
    expect(orders.filter((x: any) => x.gateway_order_id === o.gateway_order_id && x.receipt_id).length).toBe(1);
  });

  it('webhook rejects a bad signature', async () => {
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_wh_1', order_id: 'order_x' } } } });
    await fails(request(app).post('/api/v1/fees/online/webhook').set('Content-Type', 'application/json').set('x-razorpay-signature', 'bad').send(body), 401);
  });
});

describe('Student app endpoints', () => {
  it('my-fees and my-receipts keep the earlier response shape', async () => {
    const st = ids.st1.token;
    const f = await ok(request(app).get('/api/v1/fees/my-fees').set('Authorization', `Bearer ${st}`));
    expect(f.fees.length).toBeGreaterThan(0);
    expect(f.fees[0]).toEqual(expect.objectContaining({ id: expect.any(String), fee_title: expect.any(String), amount: expect.any(Number), amount_paid: expect.any(Number), status: expect.any(String) }));
    const l = await ledger(ids.s1);
    expect(Math.round(f.summary.total_outstanding * 100)).toBe(Math.round(l.totals.balance * 100));
    const r = await ok(request(app).get('/api/v1/fees/my-receipts').set('Authorization', `Bearer ${st}`));
    expect(r.map((x: any) => x.receipt_number)).toContain('R/2026-27/000001');
    expect(r[0]).toEqual(expect.objectContaining({ receipt_number: expect.any(String), amount_paid: expect.any(Number), payment_mode: expect.any(String) }));
    await fails(request(app).get('/api/v1/fees/my-fees').set('Authorization', `Bearer ${T}`), 403);
  });
});

describe('Reminders and reports', () => {
  it('defaulter SMS queue and send (console)', async () => {
    const q = await ok(api('post', '/reminders/queue', { sessionId: ids.session, asOfDate: '2026-06-30' }));
    expect(q.queued).toBeGreaterThan(0);
    const s = await ok(api('post', '/reminders/send', {}));
    expect(s.sent).toBe(q.queued);
    const sent = await ok(api('get', '/reminders?status=SENT'));
    expect(sent[0].message).toMatch(/fees of Rs \d+ are outstanding/);
  });

  it('collection reports reconcile with each other', async () => {
    const q = '?from=2026-04-01&to=2027-03-31';
    const all = await ok(api('get', `/reports/daily-collection${q}`));
    const rows = await ok(api('get', `/reports/receipt-register${q}`));
    const heads = await ok(api('get', `/reports/head-wise${q}`));
    const sum = (r: any[], k: string) => Math.round(r.reduce((a, x) => a + n(x[k]), 0) * 100);
    expect(sum(all.rows, 'total')).toBe(Math.round(n(all.grandTotal.total) * 100));
    expect(sum(rows, 'total_amount')).toBe(sum(all.rows, 'total'));
    expect(sum(heads, 'collected')).toBe(sum(all.rows, 'total'));
  });

  it('year reports: class summary = student summary = head-month', async () => {
    const cls = await ok(api('get', `/reports/class-summary?sessionId=${ids.session}`));
    const st = await ok(api('get', `/reports/student-summary?sessionId=${ids.session}`));
    const hp = await ok(api('get', `/reports/head-period?sessionId=${ids.session}`));
    const s = (rows: any[], k: string) => Math.round(rows.reduce((a, r) => a + n(r[k]), 0) * 100);
    for (const k of ['net', 'paid', 'balance']) {
      expect(s(st, k)).toBe(s(cls, k));
      expect(s(hp, k)).toBe(s(cls, k));
    }
    const def = await ok(api('get', `/reports/defaulters?sessionId=${ids.session}&asOfDate=2026-06-30`));
    expect(def.length).toBeGreaterThan(0);
    for (const r of ['concessions', 'transport']) await ok(api('get', `/reports/${r}?sessionId=${ids.session}`));
    for (const r of ['cheques', 'cancelled']) await ok(api('get', `/reports/${r}?from=2026-04-01&to=2027-03-31`));
    const dash = await ok(api('get', `/reports/dashboard?sessionId=${ids.session}`));
    expect(n(dash.session.balance)).toBe(s(cls, 'balance') / 100);
  });

  it('CSV export', async () => {
    const r = await api('get', `/reports/student-summary?sessionId=${ids.session}&format=csv`);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    expect(r.text.split('\r\n')[0]).toContain('adm_no');
  });

  it('data checks report no issues', async () => {
    const hc = await ok(api('get', `/reports/health?sessionId=${ids.session}`));
    expect(hc.overpaidDues).toEqual([]);
    expect(hc.receiptTotalMismatch).toEqual([]);
    expect(hc.receiptNumberGaps).toEqual([]);
    expect(hc.overRefunded).toEqual([]);
    expect(hc.studentsWithoutDues).toEqual([]);
    expect(hc.studentsNotEnrolled).toEqual([]);
  });
});
