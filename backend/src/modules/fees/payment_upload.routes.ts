/**
 * Fees > Upload Fees > Payments Received: receipts issued before the school joined Samagra.
 *
 *   GET  /upload/payments/template?sessionId=   sample .xlsx with this year's students and one column per fee head
 *   POST /upload/payments                       multipart: file, sessionId, preview ('true' = check only)
 *
 * One row = one old receipt and one month. Rows with the same Old Receipt No become one receipt,
 * saved completely or not at all. Receipts are made by the same engine as the counter (collect).
 * An amount above the month's balance goes to the next months of the same fee head.
 * CANCELLED and BOUNCED receipts are saved for the record and do not count as paid.
 *
 * "Check" does exactly what "Save" does and then rolls the transaction back.
 */
import { Router } from 'express';
import ExcelJS from 'exceljs';
import { PoolClient } from 'pg';
import { z } from 'zod';
import { feePool as pool, withTx, many, one, h, ok, me, allow, own, audit, badRequest, toPaise, today, daysBetween, AppError } from './fee.lib';
import { collect, FineLine } from './collection.engine';
import {
  Head, Period, Student, Column, OpenDue, allocate, headFinder, loadMasters, monthFinder, norm, openSheet, parseAmount, parseDate,
  receivable, receiveFile, rupees, sampleFile, sendExcel, studentFinder, text, uploadBody, uploadedFile, uuid,
} from './upload.lib';

export const paymentUploadRouter = Router();

const MAX_ROWS = 300; // each receipt takes many queries, and the counter waits for the receipt number meanwhile
const SHEET = 'Payments';
const MODES = ['CASH', 'UPI', 'NEFT', 'CARD', 'CHEQUE', 'DD'] as const;
type Mode = (typeof MODES)[number];
const STATUSES = ['PAID', 'CANCELLED', 'BOUNCED'] as const;
type Status = (typeof STATUSES)[number];

// The fee head columns come between Month and Late Fee
const COLS = {
  adm: 'Admission No', name: 'Student Name', cls: 'Class', no: 'Old Receipt No', date: 'Receipt Date', month: 'Month',
  late: 'Late Fee', total: 'Total', mode: 'Payment Mode', ref: 'Reference / Cheque No', bank: 'Bank', chqDate: 'Cheque Date',
  status: 'Status', cancelDate: 'Cancel Date', reason: 'Cancel Reason', remarks: 'Remarks',
} as const;
type ColKey = keyof typeof COLS;
const KEYS = Object.keys(COLS) as ColKey[];
const REQUIRED: ColKey[] = ['adm', 'no', 'date', 'month', 'total', 'mode'];
const REFERENCE_ONLY: ColKey[] = ['adm', 'name', 'cls'];

paymentUploadRouter.get('/upload/payments/template', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req);
  const { sessionId } = z.object({ sessionId: uuid }).parse(req.query);
  await own(pool, 'session', sessionId, u.schoolId);
  const { heads, periods } = await loadMasters(pool, u.schoolId, sessionId);
  const allowed = heads.filter(receivable);
  const clash = allowed.find((x) => KEYS.some((k) => norm(COLS[k]) === norm(x.code)));
  if (clash) throw badRequest('HEAD_NAME', `Fee head code ${clash.code} is the same as a column of this file, so it cannot be used here`);
  const banks = await many(pool, 'SELECT name FROM banks WHERE school_id = $1 ORDER BY name', [u.schoolId]);
  const extra: Record<ColKey, Omit<Column, 'title' | 'required'>> = {
    adm: { width: 16 }, name: { width: 26, note: 'For reference only' }, cls: { width: 12, note: 'For reference only' },
    no: { width: 14 }, date: { width: 14, kind: 'date' }, month: { width: 10, list: periods.map((p) => p.code) },
    late: { width: 11, kind: 'amount' }, total: { width: 13, kind: 'amount', note: 'Must equal the fee heads plus Late Fee' },
    mode: { width: 13, list: [...MODES] }, ref: { width: 20 }, bank: { width: 20, list: banks.map((b) => b.name) }, chqDate: { width: 14, kind: 'date' },
    status: { width: 13, list: [...STATUSES], note: 'Blank = PAID' }, cancelDate: { width: 14, kind: 'date' }, reason: { width: 24 }, remarks: { width: 26 },
  };
  const fixed = (k: ColKey): Column => ({ title: COLS[k], required: REQUIRED.includes(k), ...extra[k] });
  const at = KEYS.indexOf('late');
  const { data, year } = await sampleFile(pool, u.schoolId, sessionId, {
    sheet: SHEET, maxRows: MAX_ROWS, total: { title: COLS.total, from: allowed[0].code, to: COLS.late },
    columns: [...KEYS.slice(0, at).map(fixed), ...allowed.map((x): Column => ({ title: x.code, width: 13, kind: 'amount', note: x.name })), ...KEYS.slice(at).map(fixed)],
    info: (y) => [
      `Payments Received: receipts issued before joining Samagra, academic year ${y}`,
      `Fill the "${SHEET}" sheet. Orange headers are required. Students with nothing filled in are left out.`,
      'One row = one receipt and one month. Rows with the same Old Receipt No become one receipt.',
      'Write each amount under its fee head. A fee head column you do not need can be removed; other columns cannot be added.',
      'Total must equal the fee heads plus Late Fee. It turns red when it does not.',
      'An amount above the fee of the month goes to the next month of the same fee head.',
      'UPI, NEFT and CARD need a Reference No. CHEQUE and DD need the number and the Bank.',
      'Status blank means PAID. CANCELLED and BOUNCED receipts are not counted as paid and need a Cancel Date and Cancel Reason.',
      'Dates are DD-MM-YYYY.',
      `Up to ${MAX_ROWS} filled rows per file. Keep all rows of one receipt in the same file.`,
    ],
    tables: [{ titles: ['Fee Head', 'Name'], rows: allowed.map((x) => [x.code, x.name]) }],
  });
  sendExcel(res, data, `payments-received-${year}.xlsx`);
}));

// ---------------------------------------------------------------------------
// Reading the file (no database access, so it can be tested on its own)
// ---------------------------------------------------------------------------
export interface PaymentRow {
  row: number; admNo: string; name: string; className: string; receiptNo: string; date: string; month: string; amount: number | null; mode: string;
  receiptStatus: string; status: 'OK' | 'ERROR'; receiptCode: string | null; balance: number | null; messages: string[]; warnings: string[];
}
export interface Line { result: PaymentRow; period?: Period; amounts: { headId: number; code: string; paise: number }[]; late: number }
export interface OldReceipt {
  no: string; lines: Line[]; enrollmentId: number; date: string; mode: Mode; ref: string; bankId?: number; chqDate?: string;
  status: Status; cancelDate: string; reason: string; remarks: string;
}

export function readPayments(ws: ExcelJS.Worksheet, m: {
  heads: Head[]; periods: Period[]; banks: { id: number; name: string }[]; findStudent: (adm: string) => Student | string; today: string;
}): OldReceipt[] {
  const findHead = headFinder(m.heads.filter(receivable)), findMonth = monthFinder(m.periods);
  const colOf: Partial<Record<ColKey, number>> = {};
  const headCols: { col: number; head: Head }[] = [];
  const unknown: string[] = [];
  ws.getRow(1).eachCell((c, n) => {
    const label = text(c.value);
    if (!label) return;
    const k = KEYS.find((x) => norm(COLS[x]) === norm(label));
    const head = k ? undefined : findHead(label);
    if ((k && colOf[k]) || (head && headCols.some((x) => x.head.id === head.id))) throw badRequest('NOT_TEMPLATE', `The column "${label}" is in the file twice`);
    if (k) colOf[k] = n; else if (head) headCols.push({ col: n, head }); else unknown.push(label);
  });
  if (unknown.length) throw badRequest('UNKNOWN_HEAD', `Not in the Fee Head master: ${unknown.join(', ')}. Add the fee head first, or remove the column.`);
  const missing = REQUIRED.filter((k) => !colOf[k]).map((k) => COLS[k]);
  if (missing.length) throw badRequest('NOT_TEMPLATE', `Missing columns: ${missing.join(', ')}. Please use the sample file.`);
  if (!headCols.length) throw badRequest('NOT_TEMPLATE', 'The file has no fee head column. Please use the sample file.');

  const bankBy = new Map(m.banks.map((b) => [norm(b.name), Number(b.id)]));
  const receipts = new Map<string, OldReceipt>();
  let count = 0;
  ws.eachRow({ includeEmpty: false }, (r, row) => {
    if (row === 1) return;
    const cell = (k: ColKey) => (colOf[k] ? r.getCell(colOf[k]!).value : null);
    const t = (k: ColKey) => text(cell(k));
    if (!KEYS.some((k) => !REFERENCE_ONLY.includes(k) && t(k)) && !headCols.some((x) => text(r.getCell(x.col).value))) return;
    if (++count > MAX_ROWS) throw badRequest('TOO_MANY', `Too many rows. Up to ${MAX_ROWS} filled rows per file. Split the file, keeping all rows of one receipt together.`);

    const mode = t('mode').toUpperCase() as Mode;
    const status = (t('status').toUpperCase() || 'PAID') as Status;
    const result: PaymentRow = {
      row, admNo: t('adm'), name: t('name'), className: '', receiptNo: t('no'), date: t('date'), month: t('month'), amount: null, mode,
      receiptStatus: status, status: 'OK', receiptCode: null, balance: null, messages: [], warnings: [],
    };
    const err = (s: string) => { result.messages.push(s); };
    const day = (k: ColKey): string => {
      const d = parseDate(cell(k));
      if (d && typeof d === 'object') { err(`${COLS[k]} ${d.error}`); return ''; }
      return d ?? '';
    };
    const money = (label: string, v: ExcelJS.CellValue): number => {
      if (!text(v)) return 0;
      const p = parseAmount(v);
      if (typeof p === 'string') { err(`${label} ${p}`); return 0; }
      return p;
    };

    const st = m.findStudent(result.admNo);
    if (typeof st === 'string') err(st);
    else {
      if (result.name && norm(result.name) !== norm(st.name)) result.warnings.push(`The file says "${result.name}"`);
      result.name = st.name; result.className = st.className;
    }
    if (!result.receiptNo) err('Old Receipt No is blank');
    else if (result.receiptNo.length > 40) err('Old Receipt No can have at most 40 characters');
    const date = day('date');
    if (!t('date')) err('Receipt Date is blank');
    else if (date > m.today) err('Receipt Date cannot be in the future');
    if (date) result.date = date;
    const period = findMonth(result.month);
    if (!result.month) err('Month is blank');
    else if (!period) err(`Month "${result.month}" is not a billing month of this academic year`);

    const before = result.messages.length;
    const amounts = headCols.map((x) => ({ headId: x.head.id, code: x.head.code, paise: money(x.head.code, r.getCell(x.col).value) })).filter((a) => a.paise > 0);
    const late = money(COLS.late, cell('late')), total = money(COLS.total, cell('total'));
    const sum = amounts.reduce((a, x) => a + x.paise, 0) + late;
    if (!t('total')) err('Total is blank');
    else if (result.messages.length === before) {
      if (total !== sum) err(`Total is ${rupees(total)} but the fee heads and Late Fee add up to ${rupees(sum)}`);
      else if (!total) err('Total must be more than zero');
      else result.amount = total / 100;
    }

    const ref = t('ref'), bankName = t('bank'), bankId = bankBy.get(norm(bankName)), cheque = mode === 'CHEQUE' || mode === 'DD';
    if (!MODES.includes(mode)) err(`Payment Mode must be one of ${MODES.join(', ')}`);
    else if (mode !== 'CASH' && !ref) err(`Reference / Cheque No is required for ${mode}`);
    if (ref.length > 60) err('Reference / Cheque No can have at most 60 characters');
    if (bankName && !bankId) err(`Bank "${bankName}" is not in the bank list of Fee Structure`);
    else if (cheque && !bankId) err(`Bank is required for ${mode}`);
    const chqDate = day('chqDate');

    const cancelDate = day('cancelDate'), reason = t('reason');
    if (!STATUSES.includes(status)) err(`Status must be one of ${STATUSES.join(', ')}`);
    else if (status === 'PAID') { if (t('cancelDate') || reason) err('Cancel Date and Cancel Reason are filled but Status is not CANCELLED or BOUNCED'); }
    else {
      if (status === 'BOUNCED' && !cheque) err('Only a CHEQUE or DD receipt can be BOUNCED');
      if (!t('cancelDate')) err(`Cancel Date is required for ${status}`);
      else if (cancelDate && cancelDate > m.today) err('Cancel Date cannot be in the future');
      else if (cancelDate && date && cancelDate < date) err('Cancel Date is before the Receipt Date');
      if (!reason) err(`Cancel Reason is required for ${status}`);
    }
    if (t('remarks').length > 280 || reason.length > 280) err('Remarks and Cancel Reason can have at most 280 characters');

    const line: Line = { result, period, amounts, late };
    const mine: OldReceipt = {
      no: result.receiptNo, lines: [line], enrollmentId: typeof st === 'string' ? 0 : st.enrollmentId, date, mode, ref, bankId,
      chqDate: chqDate || undefined, status, cancelDate, reason, remarks: t('remarks'),
    };
    const key = result.receiptNo ? result.receiptNo.toLowerCase() : `row ${row}`;
    const first = receipts.get(key);
    if (!first) { receipts.set(key, mine); return; }
    // Rows of one receipt must agree on everything except month and amounts
    const same: [string, unknown, unknown][] = [
      ['Admission No', first.enrollmentId, mine.enrollmentId], ['Receipt Date', first.date, mine.date], ['Payment Mode', first.mode, mine.mode],
      ['Reference / Cheque No', first.ref, mine.ref], ['Bank', first.bankId, mine.bankId], ['Cheque Date', first.chqDate, mine.chqDate],
      ['Status', first.status, mine.status], ['Cancel Date', first.cancelDate, mine.cancelDate], ['Cancel Reason', first.reason, mine.reason],
    ];
    const differ = same.filter(([, a, b]) => a !== b).map(([l]) => l);
    if (differ.length) err(`Different from row ${first.lines[0].result.row} of receipt ${first.no}: ${differ.join(', ')}`);
    const twin = period && first.lines.find((l) => l.period?.id === period.id);
    if (twin) err(`Receipt ${first.no} already has ${period!.code} in row ${twin.result.row}. Write one row per month`);
    if (!first.remarks) first.remarks = mine.remarks;
    first.lines.push(line);
  });
  if (!receipts.size) throw badRequest('EMPTY', `No payments found. Fill the "${SHEET}" sheet.`);

  for (const rc of receipts.values()) {
    if (rc.lines.every((l) => !l.result.messages.length) && !rc.lines.some((l) => l.amounts.length)) rc.lines[0].result.messages.push('Write an amount in at least one fee head');
    failTogether(rc);
  }
  return [...receipts.values()];
}

const failed = (rc: OldReceipt) => rc.lines.some((l) => l.result.messages.length > 0);

/** A receipt is saved completely or not at all, so an error in one row stops its other rows too. */
function failTogether(rc: OldReceipt) {
  const bad = rc.lines.find((l) => l.result.messages.length);
  if (!bad) return;
  for (const l of rc.lines) {
    l.result.status = 'ERROR'; l.result.receiptCode = null;
    if (!l.result.messages.length) l.result.messages.push(`Receipt ${rc.no} has an error in row ${bad.result.row}`);
  }
}

/** Receipts that do not count as paid come first, while their fees are still open. Then the oldest first. */
export const savingOrder = (a: OldReceipt, b: OldReceipt) =>
  Number(a.status === 'PAID') - Number(b.status === 'PAID') || a.date.localeCompare(b.date) || a.lines[0].result.row - b.lines[0].result.row;

/** Splits a receipt over the student's open dues. Adds a message to the row when an amount cannot be placed. */
export function placeReceipt(rc: OldReceipt, dues: OpenDue[]): { dueId: number; amount: number }[] {
  const byDue = new Map<number, number>();
  for (const l of rc.lines) for (const a of l.amounts) {
    const { parts, over } = allocate(dues, a.headId, l.period!.sort_order, a.paise);
    if (over) {
      l.result.messages.push(parts.length
        ? `${a.code}: ${rupees(over)} is more than the unpaid fees from ${l.period!.code} onwards`
        : `${a.code}: no unpaid fee from ${l.period!.code} onwards. Check the fee structure or upload it in Fee Details first`);
    }
    for (const p of parts) byDue.set(p.due.dueId, (byDue.get(p.due.dueId) ?? 0) + p.amount);
    const moved = parts.filter((p) => p.due.sort !== l.period!.sort_order);
    if (moved.length && !over) l.result.warnings.push(`${a.code}: ${moved.map((p) => `${rupees(p.amount)} goes to ${p.due.month}`).join(', ')}`);
  }
  return [...byDue].map(([dueId, amount]) => ({ dueId, amount }));
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------
async function saveReceipt(c: PoolClient, u: { schoolId: string; userId: string }, rc: OldReceipt) {
  const dues = (await many(c, `
    SELECT due_id, head_id, period_sort, period_code, balance FROM v_due_status
     WHERE enrollment_id = $1 AND collect_enrollment_id = $1 AND balance > 0`, [rc.enrollmentId]))
    .map((d): OpenDue => ({ dueId: d.due_id, headId: d.head_id, sort: d.period_sort, month: d.period_code, left: toPaise(d.balance) }));
  const items = placeReceipt(rc, dues);

  const fines: FineLine[] = [];
  for (const l of rc.lines) {
    if (!l.late) continue;
    const old = await one(c, `SELECT id FROM student_fee_dues WHERE enrollment_id = $1 AND period_id = $2 AND source = 'FINE' AND NOT is_void`, [rc.enrollmentId, l.period!.id]);
    if (old) l.result.messages.push(`Late fee of ${l.period!.code} is already entered for this student`);
    fines.push({ periodId: l.period!.id, periodCode: l.period!.code, daysLate: Math.max(0, daysBetween(l.period!.due_date, rc.date)), amount: l.late });
  }
  if (failed(rc)) return;

  const total = [...items, ...fines].reduce((a, x) => a + x.amount, 0);
  const receipt = await collect(c, {
    schoolId: u.schoolId, userId: u.userId, enrollmentId: rc.enrollmentId, receiptDate: rc.date,
    allocation: { mode: 'ITEMS', items: items.map((i) => ({ dueId: i.dueId, amount: i.amount / 100 })) },
    payments: [{ mode: rc.mode, amount: total / 100, instrumentNo: rc.ref || undefined, instrumentDate: rc.chqDate, bankId: rc.bankId }],
    fixedFine: fines, noShift: true, remarks: rc.remarks || undefined,
  });
  await c.query('UPDATE receipts SET old_receipt_no = $2 WHERE id = $1', [receipt.id, rc.no]);
  if (rc.status === 'PAID') {
    // An old cheque is already in the bank, so it must not wait in the list of cheques to clear
    await c.query(`UPDATE receipt_payments SET status = 'CLEARED', cleared_date = $2 WHERE receipt_id = $1 AND status = 'PENDING'`, [receipt.id, rc.date]);
  } else {
    await c.query(`UPDATE receipts SET status = $2, cancelled_at = ($3::date + time '12:00') AT TIME ZONE 'Asia/Kolkata', cancelled_by = $4, cancel_reason = $5 WHERE id = $1`,
      [receipt.id, rc.status, rc.cancelDate, u.userId, rc.reason]);
    await c.query(`UPDATE student_fee_dues SET is_void = TRUE WHERE created_by_receipt_id = $1 AND source = 'FINE'`, [receipt.id]);
    if (rc.status === 'BOUNCED') {
      await c.query(`UPDATE receipt_payments SET status = 'BOUNCED', bounce_date = $2, bounce_reason = $3 WHERE receipt_id = $1`, [receipt.id, rc.cancelDate, rc.reason]);
    } else {
      await c.query(`UPDATE receipt_payments SET status = 'CLEARED' WHERE receipt_id = $1 AND status = 'PENDING'`, [receipt.id]);
    }
  }
  for (const l of rc.lines) l.result.receiptCode = receipt.receipt_code;
}

async function saveAll(c: PoolClient, u: { schoolId: string; userId: string }, sessionId: string, ws: ExcelJS.Worksheet): Promise<OldReceipt[]> {
  // One upload at a time per school. Then this year's fees and the students, in a fixed order, before the receipt counter
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`fee-payment-upload:${u.schoolId}`]);
  await c.query('SELECT pg_advisory_xact_lock(1001, hashtext($1::text))', [sessionId]);
  const masters = await loadMasters(c, u.schoolId, sessionId);
  const banks = await many(c, 'SELECT id, name FROM banks WHERE school_id = $1', [u.schoolId]);
  const all = readPayments(ws, { ...masters, banks, findStudent: await studentFinder(c, u.schoolId, sessionId), today: today() });

  const used = new Map((await many(c, `
    SELECT lower(old_receipt_no) AS no, receipt_code FROM receipts
     WHERE school_id = $1 AND session_id = $2 AND lower(old_receipt_no) = ANY($3::text[])`, [u.schoolId, sessionId, all.map((r) => r.no.toLowerCase())]))
    .map((r) => [r.no as string, r.receipt_code as string]));
  for (const rc of all) {
    const code = used.get(rc.no.toLowerCase());
    if (code) { rc.lines[0].result.messages.push(`Old receipt ${rc.no} is already entered as ${code}`); failTogether(rc); }
  }

  const todo = all.filter((r) => !failed(r)).sort(savingOrder);
  const ids = [...new Set(todo.map((r) => r.enrollmentId))];
  if (ids.length) await c.query('SELECT id FROM fee_enrollments WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [ids]);
  for (const rc of todo) {
    await c.query('SAVEPOINT old_receipt');
    try {
      await saveReceipt(c, u, rc);
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      rc.lines[0].result.messages.push(e.message);
    }
    if (failed(rc)) { await c.query('ROLLBACK TO SAVEPOINT old_receipt'); failTogether(rc); }
    await c.query('RELEASE SAVEPOINT old_receipt');
  }

  if (ids.length) {
    const left = new Map((await many(c, `
      SELECT collect_enrollment_id AS id, SUM(balance) AS balance FROM v_due_status
       WHERE collect_enrollment_id = ANY($1::bigint[]) GROUP BY collect_enrollment_id`, [ids])).map((r) => [Number(r.id), Number(r.balance)]));
    for (const rc of all) if (!failed(rc)) for (const l of rc.lines) l.result.balance = left.get(rc.enrollmentId) ?? 0;
  }
  return all;
}

/** Thrown to undo a check-only run. */
class CheckOnly { constructor(public receipts: OldReceipt[]) {} }

paymentUploadRouter.post('/upload/payments', allow('ACCOUNTANT'), receiveFile, h(async (req, res) => {
  const u = me(req);
  const b = uploadBody.parse(req.body);
  const file = uploadedFile(req);
  await own(pool, 'session', b.sessionId, u.schoolId);
  const ws = await openSheet(file.data, SHEET);
  const preview = b.preview === 'true';

  let all: OldReceipt[];
  try {
    all = await withTx(async (c) => {
      const out = await saveAll(c, u, b.sessionId, ws);
      if (preview) throw new CheckOnly(out);
      const saved = out.filter((r) => !failed(r)).length;
      if (saved) await audit(c, u.schoolId, u.userId, 'PAYMENT_UPLOAD', 'receipts', null, { sessionId: b.sessionId, file: file.name, receipts: saved, failed: out.length - saved });
      return out;
    });
  } catch (e) {
    if (!(e instanceof CheckOnly)) throw e;
    all = e.receipts;
  }

  const rows = all.flatMap((r) => r.lines.map((l) => ({ ...l.result, receiptCode: preview ? null : l.result.receiptCode }))).sort((a, c) => a.row - c.row);
  const good = all.filter((r) => !failed(r)), paid = good.filter((r) => r.status === 'PAID');
  ok(res, {
    preview, fileRows: rows.length, okRows: rows.filter((r) => r.status === 'OK').length, errorRows: rows.filter((r) => r.status === 'ERROR').length,
    receipts: good.length, notCounted: good.length - paid.length, students: new Set(good.map((r) => r.enrollmentId)).size,
    totalAmount: Math.round(paid.reduce((a, r) => a + r.lines.reduce((s, l) => s + (l.result.amount ?? 0), 0), 0) * 100) / 100,
    rows,
  });
}));
