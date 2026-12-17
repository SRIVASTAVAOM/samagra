/**
 * Online payments (Razorpay-compatible).
 *
 *  1. Staff create an order: POST /online/orders returns a pay link valid for 7 days.
 *  2. The parent opens the /pay page of the admin site and pays through the gateway.
 *  3. The gateway result is verified (signature) via /public/orders/:id/verify or the webhook.
 *  4. On success a receipt is issued automatically (channel ONLINE).
 */
import { Router, raw } from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { PoolClient } from 'pg';
import { feePool as pool, withTx, one, many, h, ok, me, own, audit, AppError, badRequest, notFound, today, sqlAmt } from './fee.lib';
import { feeConfig as config } from './fee.config';
import { publicPaymentRateLimiter } from '../../middlewares/rateLimit.middleware';
import { planCollection, collect, FineLine } from './collection.engine';
import { allocationSchema } from './collection.routes';

const id = z.coerce.number().int().positive();

export const hmac = (data: string | Buffer, secret: string) => crypto.createHmac('sha256', secret).update(data).digest('hex');
const safeEq = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function gatewayCreateOrder(amountPaise: number, ref: string): Promise<{ gateway: string; orderId: string }> {
  if (config.PAYMENT_GATEWAY === 'NONE') throw new AppError(400, 'ONLINE_OFF', 'Online payment is not set up for this school yet');
  if (config.PAYMENT_GATEWAY === 'MOCK') return { gateway: 'MOCK', orderId: `order_mock_${crypto.randomBytes(8).toString('hex')}` };
  if (!config.RAZORPAY_KEY_ID || !config.RAZORPAY_KEY_SECRET) throw new AppError(400, 'ONLINE_OFF', 'Payment gateway keys are missing');
  const r = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`${config.RAZORPAY_KEY_ID}:${config.RAZORPAY_KEY_SECRET}`).toString('base64') },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt: ref }),
  });
  if (!r.ok) throw new AppError(502, 'GATEWAY', `Payment gateway rejected the order (${r.status})`);
  const j: any = await r.json();
  return { gateway: 'RAZORPAY', orderId: j.id };
}

const payToken = (orderId: string) => jwt.sign({ purpose: 'pay', orderId }, config.PAY_LINK_SECRET, { expiresIn: '7d' });

// ---- Staff endpoints (mounted behind authentication) ----
export const onlineRouter = Router();

onlineRouter.get('/online/status', h(async (_req, res) => {
  ok(res, { gateway: config.PAYMENT_GATEWAY });
}));

onlineRouter.post('/online/orders', h(async (req, res) => {
  const u = me(req);
  const b = z.object({ enrollmentId: id, allocation: allocationSchema }).parse(req.body);
  await own(pool, 'enrollment', b.enrollmentId, u.schoolId);
  const plan = await planCollection(pool, b.enrollmentId, today(), b.allocation);
  const g = await gatewayCreateOrder(plan.payable, `en${b.enrollmentId}`);
  const allocation = { items: plan.items.map((i) => ({ dueId: i.dueId, amount: i.amount / 100 })), fine: plan.fineLines };
  const row = await one(pool, `INSERT INTO payment_orders (school_id, enrollment_id, gateway, gateway_order_id, amount, allocation)
                               VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, gateway_order_id, amount, status`,
    [u.schoolId, b.enrollmentId, g.gateway, g.orderId, sqlAmt(plan.payable), JSON.stringify(allocation)]);
  await audit(pool, u.schoolId, u.userId, 'ONLINE_ORDER', 'payment_orders', row.id, { amount: plan.payable / 100 });
  ok(res, { ...row, payPath: `/pay?order=${encodeURIComponent(row.gateway_order_id)}&t=${payToken(row.gateway_order_id)}` }, 201);
}));

onlineRouter.get('/online/orders', h(async (req, res) => {
  const u = me(req);
  const q = z.object({ status: z.enum(['CREATED', 'PAID', 'FAILED', 'REVIEW']).optional() }).parse(req.query);
  ok(res, await many(pool, `
    SELECT o.id, o.gateway, o.gateway_order_id, o.amount, o.status, o.review_note, o.gateway_payment_id, o.created_at, o.paid_at,
           r.id AS receipt_id, r.receipt_code, st.adm_no, st.name AS student_name
      FROM payment_orders o JOIN fee_enrollments e ON e.id = o.enrollment_id JOIN v_fee_students st ON st.id = e.student_id
      LEFT JOIN receipts r ON r.id = o.receipt_id
     WHERE o.school_id = $1 AND ($2::text IS NULL OR o.status = $2) ORDER BY o.id DESC LIMIT 500`, [u.schoolId, q.status ?? null]));
}));

/**
 * Issues the receipt for a confirmed payment. Tries the allocation fixed at order time;
 * if dues changed meanwhile, applies the same amount with AUTO allocation; failing that,
 * marks the order REVIEW for manual handling (the money has been received).
 */
async function finalizeOrder(c: PoolClient, gatewayOrderId: string, paymentId: string) {
  const o = await one(c, 'SELECT * FROM payment_orders WHERE gateway_order_id = $1 FOR UPDATE', [gatewayOrderId]);
  if (!o) throw notFound('Order');
  if (o.status === 'PAID' || o.status === 'REVIEW') return o; // idempotent: verify and webhook may both arrive
  const base = {
    schoolId: o.school_id, userId: null, enrollmentId: o.enrollment_id, receiptDate: today(), channel: 'ONLINE' as const,
    payments: [{ mode: 'ONLINE' as const, amount: Number(o.amount), instrumentNo: paymentId }], remarks: `Online order ${gatewayOrderId}`,
  };
  const attempts = [
    () => collect(c, { ...base, allocation: { mode: 'ITEMS', items: o.allocation.items }, fixedFine: o.allocation.fine as FineLine[] }),
    () => collect(c, { ...base, allocation: { mode: 'AUTO', amount: Number(o.amount) }, skipFine: true }),
  ];
  let lastErr = '';
  for (const attempt of attempts) {
    await c.query('SAVEPOINT try_collect');
    try {
      const receipt = await attempt();
      await c.query('RELEASE SAVEPOINT try_collect');
      return one(c, `UPDATE payment_orders SET status = 'PAID', gateway_payment_id = $2, receipt_id = $3, paid_at = now() WHERE id = $1 RETURNING *`,
        [o.id, paymentId, receipt.id]);
    } catch (e: any) {
      await c.query('ROLLBACK TO SAVEPOINT try_collect');
      lastErr = e.message;
    }
  }
  return one(c, `UPDATE payment_orders SET status = 'REVIEW', gateway_payment_id = $2, paid_at = now(), review_note = $3 WHERE id = $1 RETURNING *`,
    [o.id, paymentId, `Receipt could not be issued: ${lastErr}`]);
}

// ---- Public endpoints for parents (authorised by the pay-link token) ----
export const publicPayRouter = Router();
publicPayRouter.use('/public/orders', publicPaymentRateLimiter);

function checkPayToken(orderId: string, t: unknown) {
  try {
    const p: any = jwt.verify(String(t ?? ''), config.PAY_LINK_SECRET);
    if (p.purpose !== 'pay' || p.orderId !== orderId) throw new Error();
  } catch { throw new AppError(401, 'BAD_LINK', 'This payment link is invalid or has expired'); }
}

publicPayRouter.get('/public/orders/:orderId', h(async (req, res) => {
  checkPayToken(req.params.orderId, req.query.t);
  const o = await one(pool, `
    SELECT o.gateway_order_id, o.amount, o.status, o.gateway, sc.name AS school_name, st.name AS student_name, st.adm_no, c.name AS class_name,
           r.receipt_code, r.receipt_date
      FROM payment_orders o JOIN schools sc ON sc.id = o.school_id JOIN fee_enrollments e ON e.id = o.enrollment_id
      JOIN v_fee_students st ON st.id = e.student_id JOIN classes c ON c.id = e.class_id LEFT JOIN receipts r ON r.id = o.receipt_id
     WHERE o.gateway_order_id = $1`, [req.params.orderId]);
  if (!o) throw notFound('Order');
  ok(res, { ...o, keyId: o.gateway === 'RAZORPAY' ? config.RAZORPAY_KEY_ID : null });
}));

publicPayRouter.post('/public/orders/:orderId/verify', h(async (req, res) => {
  const orderId = req.params.orderId;
  checkPayToken(orderId, req.query.t);
  const b = z.object({ razorpay_payment_id: z.string().min(3), razorpay_signature: z.string().min(10) }).parse(req.body);
  if (!config.RAZORPAY_KEY_SECRET) throw new AppError(400, 'ONLINE_OFF', 'Online payment is not set up');
  const expected = hmac(`${orderId}|${b.razorpay_payment_id}`, config.RAZORPAY_KEY_SECRET);
  if (!safeEq(expected, b.razorpay_signature)) throw badRequest('BAD_SIGNATURE', 'Payment could not be verified');
  const o = await withTx((c) => finalizeOrder(c, orderId, b.razorpay_payment_id));
  ok(res, { status: o.status });
}));

/** MOCK mode only (never in production): simulates a successful gateway payment */
publicPayRouter.post('/public/orders/:orderId/mock-pay', h(async (req, res) => {
  if (config.PAYMENT_GATEWAY !== 'MOCK') throw new AppError(404, 'NOT_FOUND', 'Not found');
  checkPayToken(req.params.orderId, req.query.t);
  const paymentId = `pay_mock_${crypto.randomBytes(6).toString('hex')}`;
  ok(res, { razorpay_payment_id: paymentId, razorpay_signature: hmac(`${req.params.orderId}|${paymentId}`, config.RAZORPAY_KEY_SECRET) });
}));

// ---- Gateway webhook (signature over the raw body; mounted before the JSON parser) ----
export const webhookRouter = Router();
webhookRouter.post('/online/webhook', raw({ type: '*/*', limit: '1mb' }), h(async (req, res) => {
  const secret = config.RAZORPAY_WEBHOOK_SECRET;
  const sig = String(req.headers['x-razorpay-signature'] ?? '');
  if (!secret || !Buffer.isBuffer(req.body) || !safeEq(hmac(req.body, secret), sig)) throw new AppError(401, 'BAD_SIGNATURE', 'Invalid webhook signature');
  const ev = JSON.parse(req.body.toString('utf8'));
  const pay = ev?.payload?.payment?.entity;
  if (ev.event === 'payment.captured' && pay?.order_id) {
    const exists = await one(pool, 'SELECT id FROM payment_orders WHERE gateway_order_id = $1', [pay.order_id]);
    if (exists) await withTx((c) => finalizeOrder(c, pay.order_id, pay.id));
  } else if (ev.event === 'payment.failed' && pay?.order_id) {
    await pool.query(`UPDATE payment_orders SET status = 'FAILED' WHERE gateway_order_id = $1 AND status = 'CREATED'`, [pay.order_id]);
  }
  ok(res, { received: true });
}));
