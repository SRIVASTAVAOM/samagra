/**
 * Document Template Engine + Transfer Certificate, end to end with two schools.
 */
import request from 'supertest';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { PDFDocument } from 'pdf-lib';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { feePool } from '../src/modules/fees/fee.lib';
import { env } from '../src/config/env.config';

const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const ids: Record<string, any> = {};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const call = (token: string, method: 'get' | 'post' | 'put', url: string, body?: any) => {
  const r = request(app)[method](url).set('Authorization', `Bearer ${token}`);
  return body !== undefined ? r.send(body) : r;
};
const ok = async (p: any, status = 200) => {
  const r = await p;
  if (r.status !== status) throw new Error(`Expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body.data !== undefined ? r.body.data : r.body;
};
const fails = async (p: any, status: number, code?: string) => {
  const r = await p;
  if (r.status !== status) throw new Error(`Expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`);
  if (code) expect(r.body.code).toBe(code);
  return r.body;
};
const pdf = async (p: any) => {
  const r = await p.buffer(true).parse((res: any, cb: any) => { const d: Buffer[] = []; res.on('data', (x: Buffer) => d.push(x)); res.on('end', () => cb(null, Buffer.concat(d))); });
  if (r.status !== 200) throw new Error(`PDF failed ${r.status}: ${r.body?.toString?.().slice(0, 300)}`);
  expect(r.headers['content-type']).toBe('application/pdf');
  expect(r.body.slice(0, 4).toString()).toBe('%PDF');
  return r.body as Buffer;
};
const role = async (n: string) => (await pool.query('SELECT id FROM roles WHERE name = $1', [n])).rows[0].id;
const tok = (userId: string, schoolId: string | null, roles: string[]) =>
  jwt.sign({ userId, schoolId, identifier: 'x', email: null, roles, profileId: null, wingId: null, classId: null, sectionId: null }, env.JWT_SECRET, { expiresIn: '1h' });

async function school(tag: string) {
  const s = (await pool.query(`INSERT INTO schools (name, code, address, contact_phone) VALUES ($1,$2,'Ramghat Road, Aligarh','9000000000') RETURNING id`, [`TC School ${tag} ${RUN}`, `TC${tag}${RUN}`])).rows[0];
  const wing = (await pool.query(`INSERT INTO wings (school_id, name) VALUES ($1,'Main') RETURNING id`, [s.id])).rows[0];
  const year = (await pool.query(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2026-2027','2026-04-01','2027-03-31',TRUE) RETURNING id`, [s.id])).rows[0];
  const admin = (await pool.query(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [s.id, `adm_tc${tag}${RUN}`.toLowerCase()])).rows[0];
  await pool.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2)', [admin.id, await role('ADMIN')]);
  const cls = (await pool.query(`INSERT INTO classes (school_id, wing_id, name) VALUES ($1,$2,'Class 6') RETURNING id`, [s.id, wing.id])).rows[0];
  await pool.query(`INSERT INTO classes (school_id, wing_id, name) VALUES ($1,$2,'Class 7')`, [s.id, wing.id]);
  const sec = (await pool.query(`INSERT INTO sections (class_id, name) VALUES ($1,'A') RETURNING id`, [cls.id])).rows[0];
  return { id: s.id, yearId: year.id, token: tok(admin.id, s.id, ['ADMIN']), classId: cls.id, sectionId: sec.id };
}

async function student(sc: any, adm: string) {
  const u = (await pool.query(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [sc.id, `${adm}_${RUN}`.toLowerCase()])).rows[0];
  await pool.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2)', [u.id, await role('STUDENT')]);
  const sp = (await pool.query(`
    INSERT INTO student_profiles (user_id, admission_number, first_name, last_name, current_class_id, current_section_id, admission_date,
                                  date_of_birth, father_name, mother_name, gender, extra_data)
    VALUES ($1,$2,'Aarav','Sharma',$3,$4,'2020-04-01','2015-01-05','Rakesh Sharma','Sunita Sharma','MALE','{"category":"General","pen_no":"12345678901"}') RETURNING id`,
  [u.id, `${adm}-${RUN}`, sc.classId, sc.sectionId])).rows[0];
  return { id: sp.id, userId: u.id };
}

beforeAll(async () => {
  ids.A = await school('A'); ids.B = await school('B');
  ids.s1 = await student(ids.A, 'T1'); ids.s2 = await student(ids.A, 'T2'); ids.sb = await student(ids.B, 'TB');
  const sa = (await pool.query(`INSERT INTO users (school_id, identifier, password_hash) VALUES (NULL,$1,'x') RETURNING id`, [`sa_${RUN}`.toLowerCase()])).rows[0];
  await pool.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2)', [sa.id, await role('SUPER_ADMIN')]);
  ids.SA = tok(sa.id, null, ['SUPER_ADMIN']);
  // Fees for school A: 12 months x 1000, first 3 months paid by student 1
  const T = ids.A.token;
  const f = (m: any, u: string, b?: any) => call(T, m, `/api/v1/fees${u}`, b);
  const periods = await ok(f('post', `/years/${ids.A.yearId}/periods/monthly`, { dueDay: 10 }), 201);
  ids.p = Object.fromEntries(periods.map((p: any) => [p.code, p.id]));
  const head = await ok(f('post', '/heads', { code: 'TUITION', name: 'Tuition Fee', headType: 'RECURRING', priority: 10 }), 201);
  await ok(f('post', '/fee-structure', { sessionId: ids.A.yearId, classIds: [ids.A.classId], headId: head.id, amountEveryPeriod: 1000 }));
  for (const s of [ids.s1, ids.s2]) {
    const r = await ok(f('put', `/students/${s.id}/enrollment`, { sessionId: ids.A.yearId, classId: ids.A.classId, sectionId: ids.A.sectionId }));
    s.en = r.enrollment.id;
  }
  await ok(f('post', '/collect', { enrollmentId: ids.s1.en, receiptDate: '2026-04-05', allocation: { mode: 'AUTO', amount: 3000 }, payments: [{ mode: 'CASH', amount: 3000 }] }), 201);
});
afterAll(async () => { await feePool.end(); await pool.end(); });

describe('Document templates', () => {
  it('lists the TC type and returns the default design until saved', async () => {
    const types = await ok(call(ids.A.token, 'get', '/api/v1/documents/types'));
    expect(types[0].type).toBe('TC');
    const t = await ok(call(ids.A.token, 'get', '/api/v1/documents/templates/tc'));
    expect(t.saved).toBe(false);
    expect(t.layout.flow.fields.length).toBeGreaterThan(10);
    ids.layout = t.layout;
    await pdf(call(ids.A.token, 'post', '/api/v1/documents/templates/tc/preview', { layout: t.layout }));
  });

  it('uploads letterhead (PNG and PDF); rejects other files', async () => {
    const lh = await ok(call(ids.A.token, 'post', '/api/v1/documents/assets').field('kind', 'LETTERHEAD').attach('file', PNG, { filename: 'lh.png', contentType: 'image/png' }), 201);
    ids.lh = Number(lh.id);
    const d = await PDFDocument.create(); d.addPage([595, 842]).drawText('Letterhead', { x: 50, y: 800 });
    const blank = await PDFDocument.create(); blank.addPage([595, 842]);
    await fails(call(ids.A.token, 'post', '/api/v1/documents/assets').field('kind', 'LETTERHEAD').attach('file', Buffer.from(await blank.save()), { filename: 'b.pdf', contentType: 'application/pdf' }), 400);
    const pdfLh = await ok(call(ids.A.token, 'post', '/api/v1/documents/assets').field('kind', 'LETTERHEAD').attach('file', Buffer.from(await d.save()), { filename: 'lh.pdf', contentType: 'application/pdf' }), 201);
    ids.lhPdf = Number(pdfLh.id);
    const sig = await ok(call(ids.A.token, 'post', '/api/v1/documents/assets').field('kind', 'SIGNATURE').attach('file', PNG, { filename: 's.png', contentType: 'image/png' }), 201);
    ids.sig = Number(sig.id);
    await fails(call(ids.A.token, 'post', '/api/v1/documents/assets').field('kind', 'LOGO').attach('file', Buffer.from('hello'), { filename: 'a.txt', contentType: 'text/plain' }), 400);
  });

  it('saves versions per school; another school cannot use these files', async () => {
    const layout = { ...ids.layout, background: { assetId: ids.lhPdf },
      items: [...ids.layout.items, { id: 'sign', type: 'IMAGE', x: 150, y: 255, w: 40, h: 15, assetId: ids.sig }],
      customFields: [{ key: 'custom_house', label: 'House' }],
      flow: { ...ids.layout.flow, fields: [...ids.layout.flow.fields, { key: 'custom_house', label: 'House', visible: true }] } };
    const v1 = await ok(call(ids.A.token, 'post', '/api/v1/documents/templates/tc', { layout, note: 'First design' }), 201);
    expect(v1.versionNo).toBe(1);
    ids.layoutA = layout;
    await fails(call(ids.B.token, 'post', '/api/v1/documents/templates/tc', { layout }), 400, 'BAD_ASSET');
    await fails(call(ids.A.token, 'post', '/api/v1/documents/templates/tc', { layout: { ...layout, flow: { ...layout.flow, fields: [{ key: 'nope', label: 'x', visible: true }] } } }), 400, 'BAD_FIELD');
    await pdf(call(ids.A.token, 'post', '/api/v1/documents/templates/tc/preview', { layout, studentId: ids.s1.id }));
  });

  it('Super Admin edits any school\'s template; a school admin cannot pick another school', async () => {
    await fails(call(ids.SA, 'get', '/api/v1/documents/templates/tc'), 400, 'SCHOOL_REQUIRED');
    const t = await ok(call(ids.SA, 'get', `/api/v1/documents/templates/tc?schoolId=${ids.B.id}`));
    expect(t.saved).toBe(false);
    await ok(call(ids.SA, 'post', `/api/v1/documents/templates/tc?schoolId=${ids.B.id}`, { layout: t.layout }), 201);
    expect((await ok(call(ids.B.token, 'get', '/api/v1/documents/templates/tc'))).versionNo).toBe(1);
    // School A's own template is untouched (the query is ignored for a school admin)
    expect((await ok(call(ids.A.token, 'get', `/api/v1/documents/templates/tc?schoolId=${ids.B.id}`))).layout.background.assetId).toBe(ids.lhPdf);
    await fails(call(ids.SA, 'get', '/api/v1/documents/tc/issued'), 403);
  });
});

describe('Transfer Certificate', () => {
  it('fills data from the ERP with fee balance and a suggested number', async () => {
    const p = await ok(call(ids.A.token, 'get', `/api/v1/documents/tc/prefill/${ids.s1.id}`));
    expect(p.values).toMatchObject({ student_name: 'Aarav Sharma', father_name: 'Rakesh Sharma', date_of_birth: '05-01-2015',
      dob_in_words: 'Fifth January Two Thousand Fifteen', current_class: 'Class 6', promotion_qualified: 'Yes, to Class 7',
      fees_paid_upto: 'June 2026', category: 'General', pen_no: '12345678901', gender: 'Male', nationality: 'Indian' });
    expect(p.balances).toEqual([{ session_name: '2026-2027', balance: 9000 }]);
    expect(p.suggestedNo).toBe('TC/2026-27/0001');
    expect(p.periods.length).toBe(12);
  });

  it('issues: month required, fees from that month become zero, login off, data frozen', async () => {
    const body = { studentId: ids.s1.id, values: { reason_for_leaving: 'Parents transferred', leaving_date: '30-11-2026', custom_house: 'Blue', student_name: 'Aarav Kumar Sharma' } };
    await fails(call(ids.A.token, 'post', '/api/v1/documents/tc/issue', body), 400, 'MONTH_REQUIRED');
    await pdf(call(ids.A.token, 'post', '/api/v1/documents/tc/preview', body));
    const r = await ok(call(ids.A.token, 'post', '/api/v1/documents/tc/issue', { ...body, exitPeriodId: ids.p.DEC }), 201);
    expect(r.docNo).toBe('TC/2026-27/0001');
    ids.tc1 = r.id;
    const l = await ok(call(ids.A.token, 'get', `/api/v1/fees/ledger/${ids.s1.en}`));
    expect(l.student.exit_status).toBe('TC');
    expect(l.totals.balance).toBe(5000); // JUL-NOV unpaid; DEC-MAR now zero
    expect((await pool.query('SELECT is_active FROM users WHERE id = $1', [ids.s1.userId])).rows[0].is_active).toBe(false);
    await fails(call(ids.A.token, 'post', '/api/v1/documents/tc/issue', { ...body, exitPeriodId: ids.p.DEC }), 409, 'TC_EXISTS');
    const d = (await pool.query('SELECT data FROM issued_documents WHERE id = $1', [ids.tc1])).rows[0].data;
    expect(d).toMatchObject({ student_name: 'Aarav Kumar Sharma', custom_house: 'Blue', tc_no: 'TC/2026-27/0001' });
  });

  it('a template change later does not change the issued TC', async () => {
    const v2 = await ok(call(ids.A.token, 'post', '/api/v1/documents/templates/tc', { layout: { ...ids.layoutA, background: { assetId: ids.lh } }, note: 'New letterhead' }), 201);
    expect(v2.versionNo).toBe(2);
    const row = (await pool.query(`SELECT v.version_no FROM issued_documents d JOIN document_template_versions v ON v.id = d.template_version_id WHERE d.id = $1`, [ids.tc1])).rows[0];
    expect(row.version_no).toBe(1);
    await pdf(call(ids.A.token, 'get', `/api/v1/documents/tc/issued/${ids.tc1}/pdf`));
    await pdf(call(ids.A.token, 'get', `/api/v1/documents/tc/issued/${ids.tc1}/pdf?copy=duplicate`));
  });

  it('manual number is allowed, duplicates refused, series continues; prefix setting', async () => {
    await fails(call(ids.A.token, 'post', '/api/v1/documents/tc/issue', { studentId: ids.s2.id, exitPeriodId: ids.p.MAR, docNo: 'TC/2026-27/0001' }), 409, 'DUPLICATE_NO');
    const r = await ok(call(ids.A.token, 'post', '/api/v1/documents/tc/issue', { studentId: ids.s2.id, exitPeriodId: ids.p.MAR, docNo: 'TC/2026-27/0010' }), 201);
    expect(r.docNo).toBe('TC/2026-27/0010');
    const s = await ok(call(ids.A.token, 'put', '/api/v1/documents/tc/number-settings', { prefix: 'SPS-TC', includeSession: false, digits: 5 }));
    expect(s.example).toBe('SPS-TC/00011');
  });

  it('history by session; cancel restores status, fees and login', async () => {
    const h = await ok(call(ids.A.token, 'get', `/api/v1/documents/tc/issued?sessionId=${ids.A.yearId}`));
    expect(h.map((x: any) => x.doc_no).sort()).toEqual(['TC/2026-27/0001', 'TC/2026-27/0010']);
    expect(h.find((x: any) => x.doc_no.endsWith('0001')).version_no).toBe(1);
    expect((await ok(call(ids.B.token, 'get', '/api/v1/documents/tc/issued'))).length).toBe(0);
    await ok(call(ids.A.token, 'post', `/api/v1/documents/tc/issued/${ids.tc1}/cancel`, { reason: 'Issued by mistake' }));
    await fails(call(ids.A.token, 'post', `/api/v1/documents/tc/issued/${ids.tc1}/cancel`, { reason: 'again' }), 400);
    const l = await ok(call(ids.A.token, 'get', `/api/v1/fees/ledger/${ids.s1.en}`));
    expect([l.student.exit_status, l.totals.balance]).toEqual([null, 9000]);
    expect((await pool.query('SELECT is_active FROM users WHERE id = $1', [ids.s1.userId])).rows[0].is_active).toBe(true);
    await pdf(call(ids.A.token, 'get', `/api/v1/documents/tc/issued/${ids.tc1}/pdf`)); // prints with CANCELLED mark
  });
});
