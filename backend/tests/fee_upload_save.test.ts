/**
 * Fees > Upload Fees end to end against PostgreSQL: sample file, check, save, upload again.
 * Each run creates two fresh test schools, so it never touches other data.
 */
import request from 'supertest';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { feePool } from '../src/modules/fees/fee.lib';
import { env } from '../src/config/env.config';

const MANY = 50; // students in the full-size file, 6 months each
const RUN = crypto.randomBytes(3).toString('hex').toUpperCase();
const adm = (i: number) => `U${i}-${RUN}`;
const sql = async (q: string, p: any[] = []) => (await pool.query(q, p)).rows;
let T = '', TB = '', school = '', year = '', yearB = '', cls = '', sec = '';
const p: Record<string, number> = {}, head: Record<string, number> = {}, en: Record<number, number> = {};

const api = async (method: 'get' | 'post' | 'put', url: string, body?: any, status = 200, token = T) => {
  const r = await request(app)[method](`/api/v1/fees${url}`).set('Authorization', `Bearer ${token}`).set('X-Requested-With', 'XMLHttpRequest').send(body);
  if (r.status !== status) throw new Error(`${url}: expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body.data ?? r.body;
};
async function makeSchool(tag: string) {
  const code = `F${tag}${RUN}`;
  const [s] = await sql('INSERT INTO schools (name, code) VALUES ($1,$2) RETURNING id', [`Upload Test ${tag} ${RUN}`, code]);
  const [y] = await sql(`INSERT INTO academic_years (school_id, label, start_date, end_date, is_current) VALUES ($1,'2026-2027','2026-04-01','2027-03-31',TRUE) RETURNING id`, [s.id]);
  const [u] = await sql(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [s.id, `admin_${code}`.toLowerCase()]);
  await sql(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = 'ADMIN'`, [u.id]);
  const token = jwt.sign({ userId: u.id, schoolId: s.id, identifier: code, email: null, roles: ['ADMIN'], profileId: null, wingId: null, classId: null, sectionId: null }, env.JWT_SECRET, { expiresIn: '1h' });
  return { id: s.id, year: y.id, token };
}
async function makeStudent(i: number) {
  const [u] = await sql(`INSERT INTO users (school_id, identifier, password_hash) VALUES ($1,$2,'x') RETURNING id`, [school, adm(i).toLowerCase()]);
  await sql(`INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = 'STUDENT'`, [u.id]);
  await sql(`INSERT INTO student_profiles (user_id, admission_number, first_name, last_name, current_class_id, current_section_id, admission_date, emergency_phone, father_name)
             VALUES ($1,$2,$3,'Test',$4,$5,'2025-04-01','9000000000','Father')`, [u.id, adm(i), `Kid${i}`, cls, sec]);
}

type Row = Record<string, any>;
/** Downloads the sample file, replaces its rows with these, and returns it as a file */
async function fill(tab: 'details' | 'payments', rows: Row[]) {
  const r = await request(app).get(`/api/v1/fees/upload/${tab}/template?sessionId=${year}`).set('Authorization', `Bearer ${T}`).buffer().parse((res, cb) => {
    const parts: Buffer[] = []; res.on('data', (d: Buffer) => parts.push(d)); res.on('end', () => cb(null, Buffer.concat(parts)));
  });
  if (r.status !== 200) throw new Error(`template ${r.status}: ${r.body}`);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(r.body);
  const ws = wb.worksheets[0], titles = (ws.getRow(1).values as string[]);
  const listed = ws.actualRowCount - 1;
  for (let i = 2; i <= Math.max(ws.rowCount, rows.length + 1); i++) for (let c = 1; c < titles.length; c++) {
    const v = rows[i - 2]?.[titles[c]];
    ws.getRow(i).getCell(c).value = v ?? null;
  }
  return { data: Buffer.from(await wb.xlsx.writeBuffer()), titles: titles.slice(1), listed };
}
async function send(tab: 'details' | 'payments', data: Buffer, preview: boolean, status = 200, token = T, session = year) {
  const r = await request(app).post(`/api/v1/fees/upload/${tab}`).set('Authorization', `Bearer ${token}`).set('X-Requested-With', 'XMLHttpRequest')
    .field('sessionId', session).field('preview', String(preview)).attach('file', data, 'fees.xlsx');
  if (r.status !== status) throw new Error(`expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body.data ?? r.body;
}
const pay = (i: number, no: string, date: string, month: string, o: Row): Row => ({ 'Admission No': adm(i), 'Old Receipt No': no, 'Receipt Date': date, Month: month, 'Payment Mode': 'CASH', ...o });
const ledger = (i: number) => api('get', `/ledger/${en[i]}`);
const due = (l: any, h: string, m: string) => l.dues.find((d: any) => d.head_code === h && d.period_code === m);
const receipt = async (no: string) => (await sql('SELECT * FROM receipts WHERE school_id = $1 AND old_receipt_no = $2', [school, no]))[0];
const count = async () => Number((await sql('SELECT count(*) FROM receipts WHERE school_id = $1', [school]))[0].count);
const errorsOf = (r: any) => r.rows.flatMap((x: any) => x.messages);

beforeAll(async () => {
  const A = await makeSchool('A'), B = await makeSchool('B');
  T = A.token; TB = B.token; school = A.id; year = A.year; yearB = B.year;
  const [w] = await sql(`INSERT INTO wings (school_id, name) VALUES ($1,'Primary') RETURNING id`, [school]);
  cls = (await sql(`INSERT INTO classes (school_id, wing_id, name) VALUES ($1,$2,'Class 6') RETURNING id`, [school, w.id]))[0].id;
  sec = (await sql(`INSERT INTO sections (class_id, name) VALUES ($1,'A') RETURNING id`, [cls]))[0].id;
  for (let i = 1; i <= 5 + MANY; i++) await makeStudent(i);
  await api('get', '/setup/context');
  for (const x of await api('post', `/years/${year}/periods/monthly`, { dueDay: 10 }, 201)) p[x.code] = x.id;
  for (const [code, headType] of [['TUITION', 'RECURRING'], ['OLD_DUE', 'MISC'], ['PICNIC', 'MISC']]) head[code] = (await api('post', '/heads', { code, name: `${code} fee`, headType }, 201)).id;
  await api('post', '/banks', { name: 'Demo Bank' }, 201);
  await api('put', '/fine-rule', { sessionId: year, fineType: 'PER_DAY', amount: 10, graceDays: 0, maxAmount: 300 });
  await api('post', '/fee-structure', { sessionId: year, classIds: [cls], headId: head.TUITION, amountEveryPeriod: 2000 });
  await api('post', '/enrollments/sync', { sessionId: year });
  for (const s of await sql(`SELECT e.id, st.adm_no FROM fee_enrollments e JOIN v_fee_students st ON st.id = e.student_id WHERE e.school_id = $1`, [school])) en[Number(s.adm_no.slice(1).split('-')[0])] = Number(s.id);
  await api('post', '/shifts/open', { openingCash: 0 }, 201);
}, 60_000);

afterAll(async () => { await feePool.end(); await pool.end(); });

const details = [1, 2].map((i): Row => ({ 'Admission No': adm(i), 'Fee Head': 'OLD_DUE', Month: 'APR', Amount: 3500 }));

describe('Fee Details', () => {
  it('sample file lists the students and heads', async () => {
    const f = await fill('details', []);
    expect(f.titles).toEqual(['Admission No', 'Student Name', 'Class', 'Fee Head', 'Month', 'Amount', 'Due Date', 'Remarks']);
    expect(f.listed).toBe(5 + MANY);
  });

  it('check saves nothing, save adds the fees, uploading again adds nothing', async () => {
    const f = (await fill('details', [...details, { 'Admission No': adm(3), 'Fee Head': 'TUITION', Month: 'MAY', Amount: 500 }, { 'Admission No': adm(3), 'Fee Head': 'PICNIC', Month: 'MAY', Amount: 800, 'Due Date': '20-05-2026', Remarks: 'Zoo' }])).data;
    expect(await send('details', f, true)).toMatchObject({ okRows: 3, errorRows: 1, totalAmount: 7800 });
    expect(due(await ledger(1), 'OLD_DUE', 'APR')).toBeUndefined();
    const saved = await send('details', f, false);
    expect(saved).toMatchObject({ okRows: 3, errorRows: 1 });
    expect(errorsOf(saved)).toEqual(['Already charged from the fee structure']);
    expect(due(await ledger(1), 'OLD_DUE', 'APR')).toMatchObject({ source: 'MANUAL', net_amount: '3500.00' });
    expect(due(await ledger(3), 'PICNIC', 'MAY').due_date).toBe('2026-05-20');
    expect(await send('details', f, false)).toMatchObject({ okRows: 0, errorRows: 4 });
  });

  it('generating the class fees again keeps uploaded fees and adds nothing twice', async () => {
    const before = (await ledger(1)).totals.net;
    await api('post', '/dues/generate', { sessionId: year });
    expect((await ledger(1)).totals.net).toBe(before);
    expect(before).toBe(27500);
  });
});

describe('Payments Received', () => {
  const rows = () => [
    pay(1, '245', '10-05-2026', 'APR', { TUITION: 2000, OLD_DUE: 3500, Total: 5500 }),
    pay(1, '245', '10-05-2026', 'MAY', { TUITION: 2000, Total: 2000 }),
    pay(2, '246', '12-05-2026', 'MAY', { TUITION: 2500, Total: 2500, 'Payment Mode': 'UPI', 'Reference / Cheque No': 'UPI889901' }),
    pay(3, '247', '12-05-2026', 'MAY', { TUITION: 2000, 'Late Fee': 20, Total: 2020, 'Payment Mode': 'CHEQUE', 'Reference / Cheque No': '004512', Bank: 'DEMO BANK', Status: 'CANCELLED', 'Cancel Date': '14-05-2026', 'Cancel Reason': 'Wrong student' }),
    pay(3, '248', '20-05-2026', 'MAY', { TUITION: 2000, 'Late Fee': 50, Total: 2050 }),
    pay(4, '249', '12-05-2026', 'APR', { TUITION: 2000, Total: 2000, 'Payment Mode': 'CHEQUE', 'Reference / Cheque No': '77', Bank: 'DEMO BANK', Status: 'BOUNCED', 'Cancel Date': '15-05-2026', 'Cancel Reason': 'No funds' }),
    pay(4, '250', '16-05-2026', 'APR', { TUITION: 2000, Total: 2000, 'Payment Mode': 'CHEQUE', 'Reference / Cheque No': '78', Bank: 'DEMO BANK' }),
    pay(5, '251', '16-05-2026', 'APR', { TUITION: 100, Total: 200 }),
    pay(5, '252', '20-03-2026', 'APR', { TUITION: 2000, Total: 2000 }),
  ];
  let file: Buffer;

  it('check shows the result and leaves nothing behind, not even a receipt number', async () => {
    const f = await fill('payments', rows()); file = f.data;
    expect(f.titles.slice(3, 13)).toEqual(['Old Receipt No', 'Receipt Date', 'Month', 'TRANSPORT', 'TUITION', 'OLD_DUE', 'PICNIC', 'Late Fee', 'Total', 'Payment Mode']);
    const r = await send('payments', file, true);
    expect(r).toMatchObject({ fileRows: 9, okRows: 7, errorRows: 2, receipts: 6, notCounted: 2, students: 4, totalAmount: 14050 });
    expect(errorsOf(r)).toEqual(['Total is Rs 200 but the fee heads and Late Fee add up to Rs 100', 'Receipt date is before the start of the academic year']);
    expect(r.rows[0].balance).toBe(20000);
    expect(r.rows[2].warnings).toEqual(['TUITION: Rs 500 goes to JUN']);
    expect(await count()).toBe(0);
    expect(await sql('SELECT last_no FROM receipt_counters WHERE school_id = $1 AND last_no > 0', [school])).toEqual([]);
  });

  it('save makes the receipts exactly as checked', async () => {
    const r = await send('payments', file, false);
    expect(r).toMatchObject({ okRows: 7, errorRows: 2, receipts: 6, totalAmount: 14050 });
    expect(await count()).toBe(6);
    const a = await receipt('245');
    expect(a).toMatchObject({ total_amount: '7500.00', status: 'ACTIVE', shift_id: null });
    const l1 = await ledger(1);
    expect(['APR', 'MAY', 'JUN'].map((m) => due(l1, 'TUITION', m).balance)).toEqual(['0.00', '0.00', '2000.00']);
    expect(due(l1, 'OLD_DUE', 'APR').balance).toBe('0.00');
    expect(l1.totals.balance).toBe(r.rows[0].balance);
    const l2 = await ledger(2);
    expect(['APR', 'MAY', 'JUN'].map((m) => due(l2, 'TUITION', m).balance)).toEqual(['2000.00', '0.00', '1500.00']);
  });

  it('cancelled and bounced receipts are on record but not counted', async () => {
    const c = await receipt('247'), b = await receipt('249');
    expect(c).toMatchObject({ status: 'CANCELLED', cancel_reason: 'Wrong student' });
    expect(new Date(c.cancelled_at).toISOString().slice(0, 10)).toBe('2026-05-14');
    expect(b.status).toBe('BOUNCED');
    expect((await sql('SELECT status, bounce_reason FROM receipt_payments WHERE receipt_id = $1', [b.id]))[0]).toEqual({ status: 'BOUNCED', bounce_reason: 'No funds' });
    const l3 = await ledger(3);
    expect(due(l3, 'TUITION', 'MAY').paid).toBe('2000.00');
    expect(l3.dues.filter((d: any) => d.source === 'FINE').map((d: any) => [d.period_code, d.net_amount, d.balance])).toEqual([['MAY', '50.00', '0.00']]);
    expect(due(await ledger(4), 'TUITION', 'APR').balance).toBe('0.00');
  });

  it('old cheques do not wait for clearance, and the open cash shift is not touched', async () => {
    expect(await sql(`SELECT 1 FROM receipt_payments rp JOIN receipts r ON r.id = rp.receipt_id WHERE r.school_id = $1 AND rp.status = 'PENDING'`, [school])).toEqual([]);
    const shift = await api('get', '/shifts/current');
    expect(shift.receipts).toBe(0);
    expect(Number(shift.expected)).toBe(0);
  });

  it('the same file again makes no second receipt', async () => {
    const r = await send('payments', file, false);
    expect(r).toMatchObject({ okRows: 0, receipts: 0 });
    expect(errorsOf(r)[0]).toMatch(/^Old receipt 245 is already entered as /);
    expect(await count()).toBe(6);
  });

  it('two uploads at the same moment save the receipt once', async () => {
    const f = (await fill('payments', [pay(5, 'X-1', '01-06-2026', 'APR', { TUITION: 2000, Total: 2000 })])).data;
    const both = await Promise.all([send('payments', f, false), send('payments', f, false)]);
    expect(both.map((r) => r.receipts).sort()).toEqual([0, 1]);
    expect(await sql(`SELECT 1 FROM receipts WHERE school_id = $1 AND old_receipt_no = 'X-1'`, [school])).toHaveLength(1);
  });

  it('an old number is found in the receipt list and is on the print', async () => {
    const list = await api('get', '/receipts?code=x-1');
    expect(list.map((x: any) => x.old_receipt_no)).toEqual(['X-1']);
    expect((await api('get', `/receipts/${list[0].id}`)).old_receipt_no).toBe('X-1');
  });

  it('an uploaded receipt can be cancelled as usual, and a counter receipt gets the next number', async () => {
    const r = await receipt('X-1');
    await api('post', `/receipts/${r.id}/cancel`, { reason: 'Entered by mistake' });
    expect(due(await ledger(5), 'TUITION', 'APR').balance).toBe('2000.00');
    const c = await api('post', '/collect', { enrollmentId: en[5], receiptDate: '2026-04-05', allocation: { mode: 'AUTO', amount: 2000 }, payments: [{ mode: 'CASH', amount: 2000 }] }, 201);
    expect([c.receipt_no, c.old_receipt_no]).toEqual([8, null]);
    expect(Number((await api('get', '/shifts/current')).expected)).toBe(2000); // counter cash still goes in the shift
  });

  it('another school cannot use this year or see these students', async () => {
    await send('payments', file, true, 404, TB);
    await send('details', file, true, 404, TB);
    await send('payments', file, true, 400, TB, yearB); // no billing months there
    await request(app).post('/api/v1/fees/upload/payments').expect(401);
  });

  it('the fee data checks find no problem', async () => {
    const hc = await api('get', `/reports/health?sessionId=${year}`);
    for (const k of ['overpaidDues', 'receiptTotalMismatch', 'receiptNumberGaps', 'overRefunded']) expect(hc[k]).toEqual([]);
  });

  it('a full file of 300 rows is saved', async () => {
    const many: Row[] = [];
    const months = ['APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP'];
    for (let i = 0; i < MANY; i++) months.forEach((m, k) => many.push(pay(6 + i, `B${i}-${m}`, `15-${String(4 + k).padStart(2, '0')}-2026`, m, { TUITION: 2000, Total: 2000 })));
    const f = (await fill('payments', many)).data, t = Date.now();
    const r = await send('payments', f, false);
    console.log(`${many.length} receipts saved in ${Date.now() - t} ms`);
    expect(r).toMatchObject({ okRows: 300, errorRows: 0, totalAmount: 600_000 });
    expect((await ledger(6)).totals.paid).toBe(12000);
  }, 180_000);
});
