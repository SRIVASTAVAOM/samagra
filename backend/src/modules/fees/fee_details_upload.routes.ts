/**
 * Fees > Upload Fees > Fee Details: fees outside the class fee structure (old dues, picnic ...).
 *
 *   GET  /upload/details/template?sessionId=   sample .xlsx with this year's students
 *   POST /upload/details                       multipart: file, sessionId, preview ('true' = check only)
 *
 * One row = one student, one fee head, one month. Each row that passes becomes a MANUAL due,
 * the same as a charge added on Collect Fee. The class fee structure is never changed:
 * a head and month the student already pays through the structure is an error.
 */
import { Router } from 'express';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { feePool as pool, withTx, many, Db, h, ok, me, allow, own, audit, toPaise, sqlAmt, badRequest } from './fee.lib';
import {
  Head, Period, Student, Column, chargeable, headFinder, loadMasters, monthFinder, norm, openSheet, parseAmount, parseDate,
  receiveFile, rupees, sampleFile, sendExcel, studentFinder, text, uploadBody, uploadedFile, uuid,
} from './upload.lib';

export const feeDetailsUploadRouter = Router();

const MAX_ROWS = 5000;
const SHEET = 'Fee Details';
const COLS = {
  adm: 'Admission No', name: 'Student Name', cls: 'Class', head: 'Fee Head', month: 'Month', amount: 'Amount', due: 'Due Date', remarks: 'Remarks',
} as const;
type ColKey = keyof typeof COLS;
const KEYS = Object.keys(COLS) as ColKey[];
const REQUIRED: ColKey[] = ['adm', 'head', 'month', 'amount'];

feeDetailsUploadRouter.get('/upload/details/template', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req);
  const { sessionId } = z.object({ sessionId: uuid }).parse(req.query);
  await own(pool, 'session', sessionId, u.schoolId);
  const { heads, periods } = await loadMasters(pool, u.schoolId, sessionId);
  const allowed = heads.filter(chargeable);
  const extra: Record<ColKey, Omit<Column, 'title' | 'required'>> = {
    adm: { width: 16 }, name: { width: 26, note: 'For reference only' }, cls: { width: 12, note: 'For reference only' },
    head: { width: 16, list: allowed.map((x) => x.code) }, month: { width: 10, list: periods.map((p) => p.code) },
    amount: { width: 13, kind: 'amount' }, due: { width: 14, kind: 'date', note: 'DD-MM-YYYY. Blank = due date of the month.' }, remarks: { width: 32 },
  };
  const { data, year } = await sampleFile(pool, u.schoolId, sessionId, {
    sheet: SHEET, maxRows: MAX_ROWS, columns: KEYS.map((k) => ({ title: COLS[k], required: REQUIRED.includes(k), ...extra[k] })),
    info: (y) => [
      `Fee Details: fees outside the fee structure, academic year ${y}`,
      `Fill the "${SHEET}" sheet. Do not rename its columns. Orange headers are required.`,
      'One row = one student, one fee head, one month. Add more rows for a student with more fees.',
      'Students with nothing filled in are left out.',
      'Fee Head must exist in the Fee Head master. Fees that come from the fee structure cannot be entered here.',
      'Dates are DD-MM-YYYY. A blank Due Date uses the due date of the month.',
      `Up to ${MAX_ROWS} rows per file.`,
    ],
    tables: [
      { titles: ['Fee Head', 'Name'], rows: allowed.map((x) => [x.code, x.name]) },
      { titles: ['Month', 'Billing month', 'Due date'], rows: periods.map((p) => [p.code, p.name, p.due_date.split('-').reverse().join('-')]) },
    ],
  });
  sendExcel(res, data, `fee-details-${year}.xlsx`);
}));

// ---------------------------------------------------------------------------
// Checking the file (no database access, so it can be tested on its own)
// ---------------------------------------------------------------------------
export interface DetailRow {
  row: number; admNo: string; name: string; className: string; head: string; month: string; amount: number | null;
  status: 'OK' | 'ERROR'; messages: string[]; warnings: string[];
}
export interface Detail { result: DetailRow; enrollmentId: number; headId: number; periodId: number; paise: number; dueDate: string | null; remarks: string }

export function readDetails(ws: ExcelJS.Worksheet, m: { heads: Head[]; periods: Period[]; findStudent: (adm: string) => Student | string }): Detail[] {
  const colOf: Partial<Record<ColKey, number>> = {};
  ws.getRow(1).eachCell((c, n) => {
    const k = KEYS.find((x) => norm(COLS[x]) === norm(text(c.value)));
    if (!k) return;
    if (colOf[k]) throw badRequest('NOT_TEMPLATE', `The column "${COLS[k]}" is in the file twice`);
    colOf[k] = n;
  });
  const missing = REQUIRED.filter((k) => !colOf[k]).map((k) => COLS[k]);
  if (missing.length) throw badRequest('NOT_TEMPLATE', `Missing columns: ${missing.join(', ')}. Please use the sample file.`);

  const findHead = headFinder(m.heads), findMonth = monthFinder(m.periods);
  const out: Detail[] = [];
  const seen = new Map<string, Detail>();
  ws.eachRow({ includeEmpty: false }, (r, row) => {
    if (row === 1) return;
    const cell = (k: ColKey) => (colOf[k] ? r.getCell(colOf[k]!).value : null);
    const t = (k: ColKey) => text(cell(k));
    if (!(['head', 'month', 'amount', 'due', 'remarks'] as ColKey[]).some((k) => t(k))) return; // student with nothing filled in
    if (out.length >= MAX_ROWS) throw badRequest('TOO_MANY', `Too many rows. Up to ${MAX_ROWS} rows per file.`);

    const result: DetailRow = { row, admNo: t('adm'), name: t('name'), className: '', head: t('head'), month: t('month'), amount: null, status: 'OK', messages: [], warnings: [] };
    const err = (s: string) => { result.messages.push(s); };
    const st = m.findStudent(result.admNo);
    if (typeof st === 'string') err(st);
    else {
      if (result.name && norm(result.name) !== norm(st.name)) result.warnings.push(`The file says "${result.name}"`);
      result.name = st.name; result.className = st.className;
    }
    const head = findHead(result.head);
    if (!result.head) err('Fee Head is blank');
    else if (!head) err(`Fee Head "${result.head}" is not in the Fee Head master`);
    else if (head.head_type === 'TRANSPORT') err('Transport fee comes from the bus stop and cannot be entered here');
    else if (head.head_type === 'FINE') err('Late fee is added when a payment is received and cannot be entered here');
    else if (!chargeable(head)) err(head.is_active ? `Fee Head ${head.code} cannot be entered here` : `Fee Head ${head.code} is not active`);
    const period = findMonth(result.month);
    if (!result.month) err('Month is blank');
    else if (!period) err(`Month "${result.month}" is not a billing month of this academic year`);
    const amount = t('amount') ? parseAmount(cell('amount')) : 'is blank';
    if (typeof amount === 'string') err(`Amount ${amount}`);
    else if (!amount) err('Amount must be more than zero');
    else result.amount = amount / 100;
    const due = parseDate(cell('due'));
    if (due && typeof due === 'object') err(`Due Date ${due.error}`);
    if (t('remarks').length > 280) err('Remarks can have at most 280 characters');

    const d: Detail = {
      result, enrollmentId: typeof st === 'string' ? 0 : st.enrollmentId, headId: head?.id ?? 0, periodId: period?.id ?? 0,
      paise: typeof amount === 'number' ? amount : 0, dueDate: typeof due === 'string' ? due : null, remarks: t('remarks') || 'Fee upload',
    };
    if (d.enrollmentId && d.headId && d.periodId) {
      const k = keyOf(d.enrollmentId, d.headId, d.periodId), first = seen.get(k);
      if (first) err(`Same student, fee head and month as row ${first.result.row}`);
      else seen.set(k, d);
    }
    out.push(d);
  });
  if (!out.length) throw badRequest('EMPTY', `No fees found. Fill Fee Head, Month and Amount on the "${SHEET}" sheet.`);
  return out;
}

const keyOf = (en: number, head: number, period: number) => `${en}|${head}|${period}`;

async function check(db: Db, schoolId: string, sessionId: string, ws: ExcelJS.Worksheet) {
  const masters = await loadMasters(db, schoolId, sessionId);
  const rows = readDetails(ws, { ...masters, findStudent: await studentFinder(db, schoolId, sessionId) });
  const ids = [...new Set(rows.map((r) => r.enrollmentId).filter(Boolean))];

  // Fees already on these students, and structure fees that are not generated yet
  const structure = new Set<string>(); const added = new Map<string, number>();
  if (ids.length) {
    for (const d of await many(db, `
      SELECT enrollment_id, head_id, period_id, source, gross_amount FROM student_fee_dues
       WHERE enrollment_id = ANY($1::bigint[]) AND NOT is_void AND period_id IS NOT NULL AND source IN ('STRUCTURE','MANUAL')`, [ids])) {
      const k = keyOf(d.enrollment_id, d.head_id, d.period_id);
      if (d.source === 'STRUCTURE') structure.add(k); else added.set(k, (added.get(k) ?? 0) + toPaise(d.gross_amount));
    }
    for (const s of await many(db, `
      SELECT DISTINCT en.id AS enrollment_id, fs.head_id, fs.period_id
        FROM fee_enrollments en
        JOIN fee_structure fs ON fs.session_id = en.session_id AND fs.class_id = en.class_id AND fs.amount > 0
             AND (fs.applies_to = 'ALL' OR (fs.applies_to = 'NEW') = en.is_new_admission)
       WHERE en.id = ANY($1::bigint[])`, [ids])) structure.add(keyOf(s.enrollment_id, s.head_id, s.period_id));
  }
  for (const r of rows) {
    const k = keyOf(r.enrollmentId, r.headId, r.periodId);
    if (structure.has(k)) r.result.messages.push('Already charged from the fee structure');
    else if (added.has(k)) r.result.messages.push(`Already added to this student (${rupees(added.get(k)!)})`);
    if (r.result.messages.length) r.result.status = 'ERROR';
  }
  const good = rows.filter((r) => r.result.status === 'OK');
  return {
    good,
    summary: {
      fileRows: rows.length, okRows: good.length, errorRows: rows.length - good.length,
      students: new Set(good.map((r) => r.enrollmentId)).size, totalAmount: good.reduce((a, r) => a + r.paise, 0) / 100,
    },
    rows: rows.map((r) => r.result),
  };
}

feeDetailsUploadRouter.post('/upload/details', allow('ACCOUNTANT'), receiveFile, h(async (req, res) => {
  const u = me(req);
  const b = uploadBody.parse(req.body);
  const file = uploadedFile(req);
  await own(pool, 'session', b.sessionId, u.schoolId);
  const ws = await openSheet(file.data, SHEET);

  if (b.preview === 'true') {
    const { summary, rows } = await check(pool, u.schoolId, b.sessionId, ws);
    ok(res, { preview: true, ...summary, rows });
    return;
  }
  ok(res, await withTx(async (c) => {
    // Same lock as fee generation for this year, so nothing is charged between the check and the save
    await c.query('SELECT pg_advisory_xact_lock(1001, hashtext($1::text))', [b.sessionId]);
    const { good, summary, rows } = await check(c, u.schoolId, b.sessionId, ws);
    if (good.length) {
      await c.query(`
        INSERT INTO student_fee_dues (enrollment_id, head_id, period_id, gross_amount, source, due_date, remarks)
        SELECT x.en, x.head, x.period, x.amt, 'MANUAL', x.due, x.rem
          FROM unnest($1::bigint[], $2::bigint[], $3::bigint[], $4::numeric[], $5::date[], $6::text[]) AS x(en, head, period, amt, due, rem)`,
      [good.map((r) => r.enrollmentId), good.map((r) => r.headId), good.map((r) => r.periodId), good.map((r) => sqlAmt(r.paise)), good.map((r) => r.dueDate), good.map((r) => r.remarks)]);
      await audit(c, u.schoolId, u.userId, 'FEE_DETAILS_UPLOAD', 'student_fee_dues', null, { sessionId: b.sessionId, file: file.name, ...summary });
    }
    return { preview: false, ...summary, rows };
  }));
}));
