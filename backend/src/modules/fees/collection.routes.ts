/**
 * Counter: preview, collect, receipts, cancellation, cheque clearance and
 * returns, refunds and cashier shifts.
 */
import { Router } from 'express';
import { z } from 'zod';
import {
  feePool as pool, withTx, one, many, h, ok, me, allow, own, audit, badRequest, today, toPaise, sqlAmt, isoDate, FeeRole,
} from './fee.lib';
import { planCollection, collect, getReceipt, cancelReceipt, bouncePayment, refundDue } from './collection.engine';

export const collectionRouter = Router();
const id = z.coerce.number().int().positive();
const money = z.number().positive().max(10_000_000);
const date = z.string().regex(isoDate, 'Use YYYY-MM-DD');

export const allocationSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('AUTO'), amount: money, uptoPeriodId: id.optional(), headIds: z.array(id).optional() }),
  z.object({ mode: z.literal('ITEMS'), items: z.array(z.object({ dueId: id, amount: money })).min(1).max(200) }),
]);
const paymentSchema = z.object({
  mode: z.enum(['CASH', 'CHEQUE', 'DD', 'UPI', 'CARD', 'NEFT']),
  amount: money, instrumentNo: z.string().trim().max(60).optional(), instrumentDate: date.optional(), bankId: id.optional(),
});
const waiverSchema = z.object({ amount: z.number().min(0), reason: z.string().trim().min(3) }).optional();

/** Cashiers issue receipts dated today only; back-dating needs ACCOUNTANT or ADMIN. */
function receiptDateFor(role: FeeRole, d?: string) {
  const t = today();
  if (!d || d === t) return t;
  if (role === 'CASHIER') throw badRequest('BACKDATE', 'Cashiers cannot issue back-dated receipts');
  return d;
}

const planOut = (p: Awaited<ReturnType<typeof planCollection>>) => ({
  items: p.items.map((i) => ({ ...i, amount: i.amount / 100 })),
  fineLines: p.fineLines.map((f) => ({ ...f, amount: f.amount / 100 })),
  feeTotal: p.feeTotal / 100, fineTotal: p.fineTotal / 100, waiver: p.waiver / 100, payable: p.payable / 100,
});

/** Preview the allocation and amount payable; nothing is saved. */
collectionRouter.post('/collect/preview', h(async (req, res) => {
  const u = me(req);
  const b = z.object({ enrollmentId: id, receiptDate: date.optional(), allocation: allocationSchema, fineWaiver: waiverSchema }).parse(req.body);
  await own(pool, 'enrollment', b.enrollmentId, u.schoolId);
  const rDate = receiptDateFor(u.role, b.receiptDate);
  const plan = await planCollection(pool, b.enrollmentId, rDate, b.allocation, { waiver: toPaise(b.fineWaiver?.amount ?? 0) });
  ok(res, { receiptDate: rDate, ...planOut(plan) });
}));

collectionRouter.post('/collect', h(async (req, res) => {
  const u = me(req);
  const b = z.object({
    enrollmentId: id, receiptDate: date.optional(), allocation: allocationSchema,
    payments: z.array(paymentSchema).min(1).max(5), fineWaiver: waiverSchema, remarks: z.string().trim().max(300).optional(),
  }).parse(req.body);
  await own(pool, 'enrollment', b.enrollmentId, u.schoolId);
  const receiptDate = receiptDateFor(u.role, b.receiptDate);
  const receipt = await withTx((c) => collect(c, { schoolId: u.schoolId, userId: u.userId, ...b, receiptDate }));
  ok(res, receipt, 201);
}));

collectionRouter.get('/receipts/:id', h(async (req, res) => {
  ok(res, await getReceipt(pool, me(req).schoolId, id.parse(req.params.id)));
}));

collectionRouter.get('/receipts', h(async (req, res) => {
  const u = me(req);
  const q = z.object({ from: date.default(() => today()), to: date.default(() => today()), status: z.enum(['ACTIVE', 'CANCELLED', 'BOUNCED']).optional(),
    code: z.string().trim().max(40).optional() }).parse(req.query);
  ok(res, await many(pool, `
    SELECT r.id, r.receipt_code, r.old_receipt_no, r.receipt_date, r.total_amount, r.fine_amount, r.status, r.channel, r.enrollment_id,
           st.adm_no, st.name AS student_name, c.name AS class_name, s.name AS section, us.full_name AS collected_by,
           (SELECT string_agg(DISTINCT p.mode, '+') FROM receipt_payments p WHERE p.receipt_id = r.id) AS modes
      FROM receipts r JOIN fee_enrollments e ON e.id = r.enrollment_id JOIN v_fee_students st ON st.id = e.student_id
      JOIN classes c ON c.id = e.class_id LEFT JOIN sections s ON s.id = e.section_id LEFT JOIN v_fee_users us ON us.id = r.collected_by
     WHERE r.school_id = $1 AND (($5::text IS NOT NULL AND (r.receipt_code ILIKE '%' || $5 OR lower(r.old_receipt_no) = lower($5))) OR ($5::text IS NULL AND r.receipt_date BETWEEN $2 AND $3))
       AND ($4::text IS NULL OR r.status = $4)
     ORDER BY r.receipt_date DESC, r.receipt_no DESC LIMIT 1000`, [u.schoolId, q.from, q.to, q.status ?? null, q.code || null]));
}));

collectionRouter.post('/receipts/:id/cancel', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ reason: z.string().trim().min(5, 'Reason must be at least 5 characters') }).parse(req.body);
  ok(res, await withTx((c) => cancelReceipt(c, u.schoolId, u.userId, id.parse(req.params.id), b.reason)));
}));

// ---------- Cheques ----------
collectionRouter.get('/payments/pending', h(async (req, res) => {
  ok(res, await many(pool, `
    SELECT p.id, p.mode, p.amount, p.instrument_no, p.instrument_date, b.name AS bank, r.id AS receipt_id, r.receipt_code, r.receipt_date,
           st.adm_no, st.name AS student_name
      FROM receipt_payments p JOIN receipts r ON r.id = p.receipt_id AND r.status = 'ACTIVE'
      JOIN fee_enrollments e ON e.id = r.enrollment_id JOIN v_fee_students st ON st.id = e.student_id
      LEFT JOIN banks b ON b.id = p.bank_id
     WHERE r.school_id = $1 AND p.status = 'PENDING' ORDER BY p.instrument_date NULLS LAST, r.receipt_date`, [me(req).schoolId]));
}));

collectionRouter.post('/payments/:id/clear', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req); const pid = id.parse(req.params.id);
  await own(pool, 'payment', pid, u.schoolId);
  const b = z.object({ clearedDate: date.default(() => today()) }).parse(req.body ?? {});
  const row = await one(pool, `UPDATE receipt_payments SET status = 'CLEARED', cleared_date = $2 WHERE id = $1 AND status = 'PENDING' RETURNING id, status, cleared_date`, [pid, b.clearedDate]);
  if (!row) throw badRequest('NOT_PENDING', 'This payment is not waiting for clearance');
  await audit(pool, u.schoolId, u.userId, 'CHEQUE_CLEAR', 'receipt_payments', pid, b);
  ok(res, row);
}));

collectionRouter.post('/payments/:id/bounce', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ bounceDate: date.default(() => today()), charge: z.number().min(0).max(100_000).default(0), reason: z.string().trim().min(3) }).parse(req.body);
  ok(res, await withTx((c) => bouncePayment(c, u.schoolId, u.userId, id.parse(req.params.id), b)));
}));

// ---------- Refunds ----------
collectionRouter.post('/refunds', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ dueId: id, amount: money, refundDate: date.default(() => today()), mode: z.enum(['CASH', 'CHEQUE', 'NEFT', 'UPI']),
    referenceNo: z.string().trim().max(60).optional(), reason: z.string().trim().min(3) }).parse(req.body);
  await own(pool, 'due', b.dueId, u.schoolId);
  ok(res, await withTx((c) => refundDue(c, u.schoolId, u.userId, b)), 201);
}));

collectionRouter.get('/refunds', h(async (req, res) => {
  const u = me(req);
  const q = z.object({ from: date.default('2000-01-01'), to: date.default(() => today()) }).parse(req.query);
  ok(res, await many(pool, `
    SELECT rf.*, h.name AS head_name, st.adm_no, st.name AS student_name
      FROM refunds rf JOIN student_fee_dues d ON d.id = rf.due_id JOIN fee_heads h ON h.id = d.head_id
      JOIN fee_enrollments e ON e.id = d.enrollment_id JOIN v_fee_students st ON st.id = e.student_id
     WHERE rf.school_id = $1 AND rf.refund_date BETWEEN $2 AND $3 ORDER BY rf.refund_date DESC, rf.id DESC`, [u.schoolId, q.from, q.to]));
}));

// ---------- Cashier shifts (opening and closing cash reconciliation) ----------
async function shiftExpected(shiftId: number) {
  return one(pool, `
    SELECT s.opening_cash
         + COALESCE((SELECT SUM(p.amount) FROM receipt_payments p JOIN receipts r ON r.id = p.receipt_id
                      WHERE r.shift_id = s.id AND r.status = 'ACTIVE' AND p.mode = 'CASH'), 0)
         - COALESCE((SELECT SUM(rf.amount) FROM refunds rf WHERE rf.shift_id = s.id AND rf.mode = 'CASH'), 0) AS expected,
         COALESCE((SELECT json_object_agg(mode, amt) FROM (
             SELECT p.mode, SUM(p.amount) AS amt FROM receipt_payments p JOIN receipts r ON r.id = p.receipt_id
              WHERE r.shift_id = s.id AND r.status = 'ACTIVE' GROUP BY p.mode) x), '{}') AS by_mode,
         (SELECT count(*)::int FROM receipts r WHERE r.shift_id = s.id AND r.status = 'ACTIVE') AS receipts
      FROM cashier_shifts s WHERE s.id = $1`, [shiftId]);
}

collectionRouter.post('/shifts/open', h(async (req, res) => {
  const u = me(req);
  const b = z.object({ openingCash: z.number().min(0).max(10_000_000).default(0) }).parse(req.body ?? {});
  const row = await one(pool, `INSERT INTO cashier_shifts (school_id, user_id, opening_cash) VALUES ($1,$2,$3) RETURNING *`, [u.schoolId, u.userId, b.openingCash])
    .catch((e) => { if (e.code === '23505') throw badRequest('SHIFT_OPEN', 'You already have an open shift'); throw e; });
  ok(res, row, 201);
}));

collectionRouter.get('/shifts/current', h(async (req, res) => {
  const u = me(req);
  const s = await one(pool, `SELECT * FROM cashier_shifts WHERE user_id = $1 AND status = 'OPEN'`, [u.userId]);
  ok(res, s ? { ...s, ...(await shiftExpected(s.id)) } : null);
}));

collectionRouter.post('/shifts/close', h(async (req, res) => {
  const u = me(req);
  const b = z.object({ countedCash: z.number().min(0), remarks: z.string().trim().max(300).optional() }).parse(req.body);
  const s = await one(pool, `SELECT id FROM cashier_shifts WHERE user_id = $1 AND status = 'OPEN'`, [u.userId]);
  if (!s) throw badRequest('NO_SHIFT', 'There is no open shift');
  const e = await shiftExpected(s.id);
  const diff = toPaise(b.countedCash) - toPaise(e.expected);
  const row = await one(pool, `UPDATE cashier_shifts SET status = 'CLOSED', closed_at = now(), expected_cash = $2, counted_cash = $3, difference = $4, remarks = $5
                               WHERE id = $1 RETURNING *`, [s.id, e.expected, b.countedCash, sqlAmt(diff), b.remarks ?? null]);
  await audit(pool, u.schoolId, u.userId, 'SHIFT_CLOSE', 'cashier_shifts', s.id, { expected: e.expected, counted: b.countedCash });
  ok(res, { ...row, byMode: e.by_mode, receipts: e.receipts });
}));
