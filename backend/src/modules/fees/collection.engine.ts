/**
 * Collection engine: receipts, late fees, cancellation, cheque returns and refunds.
 *
 * Allocation modes:
 *   AUTO  — an amount is applied to the oldest dues first (due date, then head priority)
 *   ITEMS — the operator chooses each due and the amount against it
 * No due ever receives more than its outstanding balance.
 *
 * Late fee: each period touched by a receipt and paid after due_date + grace days
 * incurs the late fee once. It may be waived with a recorded reason.
 */
import { PoolClient } from 'pg';
import {
  one, many, Db, badRequest, notFound, conflict, toPaise, sqlAmt, daysBetween, today, audit, lockEnrollment,
} from './fee.lib';

export type Allocation =
  | { mode: 'AUTO'; amount: number; uptoPeriodId?: number; headIds?: number[] }
  | { mode: 'ITEMS'; items: { dueId: number; amount: number }[] };

export interface PaymentIn {
  mode: 'CASH' | 'CHEQUE' | 'DD' | 'UPI' | 'CARD' | 'NEFT' | 'ONLINE';
  amount: number; instrumentNo?: string; instrumentDate?: string; bankId?: number;
}
export interface FineLine { periodId: number; periodCode: string; daysLate: number; amount: number /* paise */ }
export interface PlanItem { dueId: number; amount: number /* paise */; headCode: string; periodCode: string | null }

export interface Plan {
  items: PlanItem[]; fineLines: FineLine[];
  feeTotal: number; fineTotal: number; waiver: number; payable: number; // all in paise
}

const rs = (p: number) => `₹${(p / 100).toLocaleString('en-IN')}`;

/** Builds the allocation and late-fee plan without writing anything. Used by preview and collect. */
export async function planCollection(db: Db, enrollmentId: number, receiptDate: string, alloc: Allocation,
  opts: { skipFine?: boolean; fixedFine?: FineLine[]; waiver?: number } = {}): Promise<Plan> {
  const open = await many(db, `
    SELECT due_id, head_code, head_name, head_type, head_id, period_id, period_code, period_sort, due_date, balance, is_carried
      FROM v_due_status WHERE collect_enrollment_id = $1 AND balance > 0
     ORDER BY due_date NULLS LAST, period_sort NULLS LAST, head_priority, due_id`, [enrollmentId]);
  const byId = new Map(open.map((d) => [d.due_id, d]));
  const items: PlanItem[] = [];

  if (alloc.mode === 'AUTO') {
    let left = toPaise(alloc.amount);
    if (left <= 0) throw badRequest('BAD_AMOUNT', 'Amount must be greater than zero');
    let upto: any = null;
    if (alloc.uptoPeriodId) {
      upto = await one(db, 'SELECT sort_order, due_date FROM fee_periods WHERE id = $1', [alloc.uptoPeriodId]);
      if (!upto) throw notFound('Period');
    }
    const pool = open.filter((d) =>
      (!alloc.headIds?.length || alloc.headIds.includes(d.head_id)) &&
      (!upto || (d.period_sort !== null ? d.period_sort <= upto.sort_order : d.due_date <= upto.due_date)));
    const max = pool.reduce((a, d) => a + toPaise(d.balance), 0);
    if (left > max) throw badRequest('OVERPAY', `Amount is more than the outstanding dues. Maximum that can be collected is ${rs(max)}`, { maxAmount: max / 100 });
    for (const d of pool) {
      if (left <= 0) break;
      const take = Math.min(left, toPaise(d.balance));
      items.push({ dueId: d.due_id, amount: take, headCode: d.head_code, periodCode: d.period_code });
      left -= take;
    }
  } else {
    const seen = new Set<number>();
    for (const it of alloc.items) {
      const d = byId.get(it.dueId);
      if (!d) throw badRequest('DUE_NOT_OPEN', 'One of the selected items is no longer outstanding. Reload the student and try again');
      if (seen.has(it.dueId)) throw badRequest('DUPLICATE_DUE', 'The same fee item is selected twice');
      seen.add(it.dueId);
      const amt = toPaise(it.amount);
      if (amt <= 0) throw badRequest('BAD_AMOUNT', 'Each item amount must be greater than zero');
      if (amt > toPaise(d.balance)) {
        throw badRequest('OVERPAY', `${d.head_name}${d.period_code ? ' ' + d.period_code : ''}: only ${rs(toPaise(d.balance))} is outstanding`,
          { dueId: d.due_id, balance: Number(d.balance) });
      }
      items.push({ dueId: d.due_id, amount: amt, headCode: d.head_code, periodCode: d.period_code });
    }
    if (!items.length) throw badRequest('NO_ITEMS', 'Select at least one fee item');
  }

  const feeTotal = items.reduce((a, i) => a + i.amount, 0);
  let fineLines: FineLine[] = [];
  if (opts.fixedFine) fineLines = opts.fixedFine;
  else if (!opts.skipFine) fineLines = await computeFine(db, enrollmentId, receiptDate, items.map((i) => byId.get(i.dueId)));
  const fineTotal = fineLines.reduce((a, f) => a + f.amount, 0);
  const waiver = opts.waiver ?? 0;
  if (waiver < 0 || waiver > fineTotal) throw badRequest('BAD_WAIVER', `Late fee waiver must be between ₹0 and ${rs(fineTotal)}`);
  return { items, fineLines, feeTotal, fineTotal, waiver, payable: feeTotal + fineTotal - waiver };
}

async function computeFine(db: Db, enrollmentId: number, receiptDate: string, dues: any[]): Promise<FineLine[]> {
  const rule = await one(db, `SELECT fr.* FROM fine_rules fr JOIN fee_enrollments e ON e.session_id = fr.session_id
                              WHERE e.id = $1 AND fr.is_active`, [enrollmentId]);
  if (!rule) return [];
  // Once per period; late fees do not apply to FINE or MISC heads, or to Last Year Balance
  const periods = new Map<number, any>();
  for (const d of dues) if (d.period_id && !d.is_carried && !['FINE', 'MISC'].includes(d.head_type) && !periods.has(d.period_id)) periods.set(d.period_id, d);
  if (!periods.size) return [];
  const already = new Set((await many(db, `SELECT period_id FROM student_fee_dues WHERE enrollment_id = $1 AND source = 'FINE' AND NOT is_void`, [enrollmentId])).map((r) => r.period_id));
  const lines: FineLine[] = [];
  for (const [pid, d] of periods) {
    if (already.has(pid)) continue;
    const pr = await one(db, 'SELECT due_date FROM fee_periods WHERE id = $1', [pid]);
    const days = daysBetween(pr.due_date, receiptDate);
    if (days <= rule.grace_days) continue;
    let amt = rule.fine_type === 'PER_DAY' ? days * toPaise(rule.amount)
      : rule.fine_type === 'PER_MONTH' ? Math.ceil(days / 30) * toPaise(rule.amount)
      : toPaise(rule.amount);
    if (rule.max_amount !== null) amt = Math.min(amt, toPaise(rule.max_amount));
    if (amt > 0) lines.push({ periodId: pid, periodCode: d.period_code, daysLate: days, amount: amt });
  }
  return lines;
}

export interface CollectInput {
  schoolId: string; userId: string | null; enrollmentId: number; receiptDate: string;
  allocation: Allocation; payments: PaymentIn[];
  fineWaiver?: { amount: number; reason: string };
  channel?: 'COUNTER' | 'ONLINE'; remarks?: string;
  skipFine?: boolean; fixedFine?: FineLine[]; replacesReceiptId?: number;
  /** Money taken earlier (old receipts upload): keep it out of the user's open cash shift */
  noShift?: boolean;
}

/** Issues a receipt. Must be called inside a transaction (withTx). */
export async function collect(c: PoolClient, inp: CollectInput) {
  await lockEnrollment(c, inp.enrollmentId);
  const en = await one(c, `SELECT e.session_id, y.start_date, y.end_date, e.exit_status FROM fee_enrollments e
                           JOIN academic_years y ON y.id = e.session_id WHERE e.id = $1`, [inp.enrollmentId]);
  if (!en) throw notFound('Student fee record');
  const startDate = String(en.start_date);
  if (inp.receiptDate > today()) throw badRequest('FUTURE_DATE', 'Receipt date cannot be in the future');
  if (inp.receiptDate < startDate) throw badRequest('BEFORE_SESSION', 'Receipt date is before the start of the academic year');

  const waiverPaise = toPaise(inp.fineWaiver?.amount ?? 0);
  if (waiverPaise > 0 && !inp.fineWaiver?.reason?.trim()) throw badRequest('WAIVER_REASON', 'A reason is required to waive the late fee');
  const plan = await planCollection(c, inp.enrollmentId, inp.receiptDate, inp.allocation,
    { skipFine: inp.skipFine, fixedFine: inp.fixedFine, waiver: waiverPaise });
  if (plan.payable <= 0) throw badRequest('NOTHING_TO_PAY', 'Nothing to collect');

  // Payments must equal the payable amount exactly
  if (!inp.payments.length) throw badRequest('NO_PAYMENT', 'Add at least one payment');
  const paySum = inp.payments.reduce((a, p) => a + toPaise(p.amount), 0);
  if (paySum !== plan.payable) {
    throw badRequest('PAYMENT_MISMATCH', `Payments add up to ${rs(paySum)} but the amount payable is ${rs(plan.payable)}`,
      { payable: plan.payable / 100, fee: plan.feeTotal / 100, fine: plan.fineTotal / 100, waiver: plan.waiver / 100 });
  }
  for (const p of inp.payments) {
    if (toPaise(p.amount) <= 0) throw badRequest('BAD_PAYMENT', 'Payment amount must be greater than zero');
    if (['CHEQUE', 'DD'].includes(p.mode) && (!p.instrumentNo || !p.bankId)) throw badRequest('CHEQUE_DETAILS', 'Cheque/DD number and bank are required');
    if (['UPI', 'NEFT', 'CARD', 'ONLINE'].includes(p.mode) && !p.instrumentNo) throw badRequest('TXN_ID', `Transaction reference is required for ${p.mode}`);
    if (p.bankId) { const bk = await one(c, 'SELECT id FROM banks WHERE id = $1 AND school_id = $2', [p.bankId, inp.schoolId]); if (!bk) throw notFound('Bank'); }
  }

  // Sequential receipt number; the counter row lock prevents duplicates and gaps
  await c.query('INSERT INTO receipt_counters (school_id, session_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [inp.schoolId, en.session_id]);
  const cnt = await one(c, `UPDATE receipt_counters SET last_no = last_no + 1 WHERE school_id = $1 AND session_id = $2 RETURNING last_no`, [inp.schoolId, en.session_id]);
  const school = await one(c, 'SELECT receipt_prefix FROM schools WHERE id = $1', [inp.schoolId]);
  const shortYear = `${startDate.slice(0, 4)}-${String(en.end_date).slice(2, 4)}`;
  const code = `${school.receipt_prefix}/${shortYear}/${String(cnt.last_no).padStart(6, '0')}`;
  const shift = inp.userId && !inp.noShift ? await one(c, `SELECT id FROM cashier_shifts WHERE user_id = $1 AND status = 'OPEN'`, [inp.userId]) : null;

  const rc = await one(c, `
    INSERT INTO receipts (school_id, session_id, receipt_no, receipt_code, receipt_date, enrollment_id, total_amount,
                          fine_amount, channel, remarks, collected_by, shift_id, replaces_receipt_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    [inp.schoolId, en.session_id, cnt.last_no, code, inp.receiptDate, inp.enrollmentId, sqlAmt(plan.payable),
     sqlAmt(plan.fineTotal - plan.waiver), inp.channel ?? 'COUNTER', inp.remarks ?? null, inp.userId, shift?.id ?? null, inp.replacesReceiptId ?? null]);

  // Late-fee dues, waivers and their receipt items
  const fineHead = await one(c, `SELECT id FROM fee_heads WHERE school_id = $1 AND code = 'LATE_FINE'`, [inp.schoolId]);
  let waiverLeft = plan.waiver;
  const fineItems: PlanItem[] = [];
  for (const f of plan.fineLines) {
    const due = await one(c, `INSERT INTO student_fee_dues (enrollment_id, head_id, period_id, gross_amount, source, remarks, created_by_receipt_id)
                              VALUES ($1,$2,$3,$4,'FINE',$5,$6) RETURNING id`,
      [inp.enrollmentId, fineHead.id, f.periodId, sqlAmt(f.amount), `${f.daysLate} days late`, rc.id]);
    const w = Math.min(waiverLeft, f.amount);
    if (w > 0) {
      await c.query(`INSERT INTO student_concessions (due_id, amount, source, reason, approved_by) VALUES ($1,$2,'WAIVER',$3,$4)`,
        [due.id, sqlAmt(w), inp.fineWaiver!.reason, inp.userId]);
      waiverLeft -= w;
    }
    if (f.amount - w > 0) fineItems.push({ dueId: due.id, amount: f.amount - w, headCode: 'LATE_FINE', periodCode: f.periodCode });
  }

  for (const it of [...plan.items, ...fineItems]) {
    await c.query('INSERT INTO receipt_items (receipt_id, due_id, amount) VALUES ($1,$2,$3)', [rc.id, it.dueId, sqlAmt(it.amount)]);
  }
  for (const p of inp.payments) {
    const pending = ['CHEQUE', 'DD'].includes(p.mode);
    await c.query(`INSERT INTO receipt_payments (receipt_id, mode, amount, instrument_no, instrument_date, bank_id, status, cleared_date)
                   VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [rc.id, p.mode, sqlAmt(toPaise(p.amount)), p.instrumentNo ?? null, p.instrumentDate ?? null, p.bankId ?? null,
       pending ? 'PENDING' : 'CLEARED', pending ? null : inp.receiptDate]);
  }
  await audit(c, inp.schoolId, inp.userId, 'RECEIPT_CREATE', 'receipts', rc.id, { code, total: plan.payable / 100, waiver: plan.waiver / 100 });
  return getReceipt(c, inp.schoolId, rc.id);
}

/** Full receipt detail for display and printing */
export async function getReceipt(db: Db, schoolId: string, receiptId: number) {
  const r = await one(db, `
    SELECT r.*, st.adm_no, st.name AS student_name, st.father_name, c.name AS class_name, sec.name AS section,
           y.label AS session_name, u.full_name AS collected_by_name,
           sc.name AS school_name, sc.address AS school_address, sc.contact_phone AS school_phone
      FROM receipts r JOIN fee_enrollments e ON e.id = r.enrollment_id JOIN v_fee_students st ON st.id = e.student_id
      JOIN classes c ON c.id = e.class_id LEFT JOIN sections sec ON sec.id = e.section_id
      JOIN academic_years y ON y.id = r.session_id JOIN schools sc ON sc.id = r.school_id
      LEFT JOIN v_fee_users u ON u.id = r.collected_by
     WHERE r.id = $1 AND r.school_id = $2`, [receiptId, schoolId]);
  if (!r) throw notFound('Receipt');
  r.items = await many(db, `
    SELECT ri.id, ri.due_id, ri.amount, h.code AS head_code, h.name AS head_name, p.code AS period_code, p.name AS period_name,
           (d.enrollment_id <> $2) AS is_last_year, y.label AS due_session_name
      FROM receipt_items ri JOIN student_fee_dues d ON d.id = ri.due_id JOIN fee_heads h ON h.id = d.head_id
      LEFT JOIN fee_periods p ON p.id = d.period_id
      JOIN fee_enrollments de ON de.id = d.enrollment_id JOIN academic_years y ON y.id = de.session_id
     WHERE ri.receipt_id = $1 ORDER BY (d.enrollment_id <> $2) DESC, y.start_date, p.sort_order NULLS LAST, h.priority, ri.id`, [receiptId, r.enrollment_id]);
  r.payments = await many(db, `SELECT p.*, b.name AS bank_name FROM receipt_payments p LEFT JOIN banks b ON b.id = p.bank_id WHERE p.receipt_id = $1 ORDER BY p.id`, [receiptId]);
  return r;
}

/** Cancels a receipt: its dues become outstanding again and late fees it created are voided. */
export async function cancelReceipt(c: PoolClient, schoolId: string, userId: string, receiptId: number, reason: string) {
  const r = await one(c, 'SELECT id, status, enrollment_id FROM receipts WHERE id = $1 AND school_id = $2', [receiptId, schoolId]);
  if (!r) throw notFound('Receipt');
  await lockEnrollment(c, r.enrollment_id);
  const cur = await one(c, 'SELECT status FROM receipts WHERE id = $1 FOR UPDATE', [receiptId]);
  if (cur.status !== 'ACTIVE') throw badRequest('NOT_ACTIVE', `This receipt is already ${cur.status.toLowerCase()}`);
  const blocked = await one(c, `
    SELECT v.head_name FROM receipt_items ri JOIN v_due_status v ON v.due_id = ri.due_id
     WHERE ri.receipt_id = $1 AND v.refunded > v.paid - ri.amount LIMIT 1`, [receiptId]);
  if (blocked) throw badRequest('HAS_REFUND', `${blocked.head_name} on this receipt has been refunded, so it cannot be cancelled`);
  await c.query(`UPDATE receipts SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3 WHERE id = $1`, [receiptId, userId, reason]);
  await c.query(`UPDATE student_fee_dues SET is_void = TRUE WHERE created_by_receipt_id = $1 AND source = 'FINE'`, [receiptId]);
  await audit(c, schoolId, userId, 'RECEIPT_CANCEL', 'receipts', receiptId, { reason });
  return getReceipt(c, schoolId, receiptId);
}

/**
 * Cheque/DD return:
 *  - the receipt is marked BOUNCED and its dues become outstanding again
 *  - late fees on it remain (the payment was late) and become outstanding
 *  - an optional return charge is added as a new due
 *  - other payments on the same receipt (e.g. cash) are re-issued on a new receipt
 */
export async function bouncePayment(c: PoolClient, schoolId: string, userId: string, paymentId: number,
  b: { bounceDate: string; charge: number; reason: string }) {
  const p = await one(c, `SELECT p.*, r.enrollment_id, r.receipt_date, r.receipt_code FROM receipt_payments p JOIN receipts r ON r.id = p.receipt_id
                          WHERE p.id = $1 AND r.school_id = $2`, [paymentId, schoolId]);
  if (!p) throw notFound('Payment');
  await lockEnrollment(c, p.enrollment_id);
  const r = await one(c, 'SELECT id, status FROM receipts WHERE id = $1 FOR UPDATE', [p.receipt_id]);
  if (!['CHEQUE', 'DD'].includes(p.mode)) throw badRequest('NOT_CHEQUE', 'Only cheque or DD payments can be marked as returned');
  if (p.status === 'BOUNCED') throw badRequest('ALREADY', 'This payment is already marked as returned');
  if (r.status !== 'ACTIVE') throw badRequest('NOT_ACTIVE', `This receipt is ${r.status.toLowerCase()}`);
  const blocked = await one(c, `SELECT 1 FROM receipt_items ri JOIN v_due_status v ON v.due_id = ri.due_id
                                 WHERE ri.receipt_id = $1 AND v.refunded > v.paid - ri.amount LIMIT 1`, [r.id]);
  if (blocked) throw badRequest('HAS_REFUND', 'A fee item on this receipt has been refunded');

  await c.query(`UPDATE receipt_payments SET status = 'BOUNCED', bounce_date = $2, bounce_reason = $3 WHERE id = $1`, [paymentId, b.bounceDate, b.reason]);
  await c.query(`UPDATE receipts SET status = 'BOUNCED' WHERE id = $1`, [r.id]);

  let chargeDueId: number | null = null;
  if (toPaise(b.charge) > 0) {
    const hd = await one(c, `SELECT id FROM fee_heads WHERE school_id = $1 AND code = 'CHQ_BOUNCE'`, [schoolId]);
    const d = await one(c, `INSERT INTO student_fee_dues (enrollment_id, head_id, gross_amount, source, due_date, remarks)
                            VALUES ($1,$2,$3,'BOUNCE',$4,$5) RETURNING id`,
      [p.enrollment_id, hd.id, sqlAmt(toPaise(b.charge)), b.bounceDate, `Cheque ${p.instrument_no} returned: ${b.reason}`]);
    chargeDueId = d.id;
  }

  // Re-issue the remaining payments against the original items, in order
  const others = await many(c, `SELECT * FROM receipt_payments WHERE receipt_id = $1 AND id <> $2 AND status <> 'BOUNCED' ORDER BY id`, [r.id, paymentId]);
  let replacement = null;
  if (others.length) {
    let left = others.reduce((a, o) => a + toPaise(o.amount), 0);
    const oldItems = await many(c, `SELECT ri.due_id, ri.amount, v.balance FROM receipt_items ri JOIN v_due_status v ON v.due_id = ri.due_id
                                    WHERE ri.receipt_id = $1 ORDER BY ri.id`, [r.id]);
    const items: { dueId: number; amount: number }[] = [];
    for (const it of oldItems) {
      if (left <= 0) break;
      const take = Math.min(left, toPaise(it.amount), toPaise(it.balance));
      if (take > 0) { items.push({ dueId: it.due_id, amount: take / 100 }); left -= take; }
    }
    if (left > 0) throw conflict('REALLOCATE_FAILED', 'Could not re-allocate the remaining payment; review manually');
    replacement = await collect(c, {
      schoolId, userId, enrollmentId: p.enrollment_id, receiptDate: p.receipt_date,
      allocation: { mode: 'ITEMS', items }, skipFine: true, replacesReceiptId: r.id,
      remarks: `Re-issued after cheque return on receipt ${p.receipt_code}`,
      payments: others.map((o) => ({ mode: o.mode, amount: Number(o.amount), instrumentNo: o.instrument_no ?? undefined,
        instrumentDate: o.instrument_date ?? undefined, bankId: o.bank_id ?? undefined })),
    });
  }
  await audit(c, schoolId, userId, 'CHEQUE_BOUNCE', 'receipt_payments', paymentId, { ...b, chargeDueId, replacementReceiptId: replacement?.id ?? null });
  return { bouncedReceiptId: r.id, chargeDueId, replacement };
}

/** Refund against a refundable head, limited to the amount paid less earlier refunds. */
export async function refundDue(c: PoolClient, schoolId: string, userId: string,
  b: { dueId: number; amount: number; refundDate: string; mode: 'CASH' | 'CHEQUE' | 'NEFT' | 'UPI'; referenceNo?: string; reason: string }) {
  const d = await one(c, `SELECT d.enrollment_id FROM student_fee_dues d JOIN fee_enrollments e ON e.id = d.enrollment_id
                          WHERE d.id = $1 AND e.school_id = $2`, [b.dueId, schoolId]);
  if (!d) throw notFound('Fee due');
  await lockEnrollment(c, d.enrollment_id);
  const v = await one(c, `SELECT v.*, h.is_refundable FROM v_due_status v JOIN fee_heads h ON h.id = v.head_id WHERE v.due_id = $1`, [b.dueId]);
  if (!v) throw notFound('Fee due');
  if (!v.is_refundable) throw badRequest('NOT_REFUNDABLE', `${v.head_name} is not refundable`);
  const left = toPaise(v.paid) - toPaise(v.refunded);
  if (toPaise(b.amount) > left) throw badRequest('OVER_REFUND', `Maximum refundable amount is ${rs(left)}`);
  if (b.mode !== 'CASH' && !b.referenceNo) throw badRequest('REFERENCE', 'Reference number is required for non-cash refunds');
  const shift = await one(c, `SELECT id FROM cashier_shifts WHERE user_id = $1 AND status = 'OPEN'`, [userId]);
  const row = await one(c, `INSERT INTO refunds (school_id, due_id, refund_date, amount, mode, reference_no, reason, created_by, shift_id)
                            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [schoolId, b.dueId, b.refundDate, sqlAmt(toPaise(b.amount)), b.mode, b.referenceNo ?? null, b.reason, userId, shift?.id ?? null]);
  await audit(c, schoolId, userId, 'REFUND', 'refunds', row.id, b);
  return row;
}
