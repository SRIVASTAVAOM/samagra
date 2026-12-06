/**
 * Fee setup: billing periods of an academic year, fee heads, categories and
 * concession rules, banks, fee structure, late-fee rule and receipt settings.
 * Academic years, classes and sections come from SAMAGRA's academic masters.
 */
import { Router } from 'express';
import { z } from 'zod';
import {
  feePool as pool, withTx, one, many, h, ok, me, allow, own, audit, badRequest, notFound,
  toPaise, sqlAmt, isoDate, ensureFeeSetup, CLASS_ORDER,
} from './fee.lib';

export const mastersRouter = Router();

const id = z.coerce.number().int().positive();
const uuid = z.string().uuid();
const date = z.string().regex(isoDate, 'Use YYYY-MM-DD');
const amount = z.coerce.number().min(0).max(10_000_000);
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Everything the fee screens need to start: years, classes, heads, categories, banks. */
mastersRouter.get('/setup/context', h(async (req, res) => {
  const u = me(req);
  await ensureFeeSetup(pool, u.schoolId);
  const [years, classes, heads, categories, banks, school] = await Promise.all([
    many(pool, `SELECT y.id, y.label, y.start_date, y.end_date, y.is_current,
                       (SELECT count(*)::int FROM fee_periods p WHERE p.session_id = y.id) AS periods
                  FROM academic_years y WHERE y.school_id = $1 AND (y.is_active OR y.is_current) ORDER BY y.start_date DESC`, [u.schoolId]),
    many(pool, `SELECT c.id, c.name,
                       COALESCE((SELECT json_agg(json_build_object('id', s.id, 'name', s.name) ORDER BY s.name)
                                   FROM sections s WHERE s.class_id = c.id), '[]') AS sections
                  FROM classes c WHERE c.school_id = $1 ORDER BY ${CLASS_ORDER}`, [u.schoolId]),
    many(pool, 'SELECT * FROM fee_heads WHERE school_id = $1 ORDER BY priority, id', [u.schoolId]),
    many(pool, 'SELECT * FROM fee_categories WHERE school_id = $1 ORDER BY id', [u.schoolId]),
    many(pool, 'SELECT * FROM banks WHERE school_id = $1 ORDER BY name', [u.schoolId]),
    one(pool, 'SELECT id, name, code, address, contact_phone, receipt_prefix FROM schools WHERE id = $1', [u.schoolId]),
  ]);
  const current = years.find((y) => y.is_current) ?? years[0] ?? null;
  ok(res, { school, years, currentYearId: current?.id ?? null, classes, heads, categories, banks });
}));

mastersRouter.put('/settings', allow(), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ receiptPrefix: z.string().trim().min(1).max(10).regex(/^[A-Za-z0-9-]+$/, 'Letters, numbers and - only') }).parse(req.body);
  ok(res, await one(pool, 'UPDATE schools SET receipt_prefix = $2 WHERE id = $1 RETURNING id, receipt_prefix', [u.schoolId, b.receiptPrefix.toUpperCase()]));
}));

// ---------------- PERIODS ----------------
mastersRouter.get('/years/:id/periods', h(async (req, res) => {
  const u = me(req); const sid = uuid.parse(req.params.id);
  await own(pool, 'session', sid, u.schoolId);
  ok(res, await many(pool, 'SELECT * FROM fee_periods WHERE session_id = $1 ORDER BY sort_order', [sid]));
}));

/** Creates one billing period per calendar month of the academic year. */
mastersRouter.post('/years/:id/periods/monthly', allow(), h(async (req, res) => {
  const u = me(req); const sid = uuid.parse(req.params.id);
  await own(pool, 'session', sid, u.schoolId);
  const b = z.object({
    dueDay: z.number().int().min(1).max(28).default(10),
    noTransportMonths: z.array(z.enum(MONTHS)).default([]),
  }).parse(req.body ?? {});
  const rows = await withTx(async (c) => {
    const y = await one(c, 'SELECT start_date, end_date FROM academic_years WHERE id = $1', [sid]);
    const n = await one(c, 'SELECT count(*)::int AS n FROM fee_periods WHERE session_id = $1', [sid]);
    if (n.n > 0) throw badRequest('PERIODS_EXIST', 'Billing months are already set up for this academic year');
    const start = String(y.start_date), end = String(y.end_date);
    let yr = Number(start.slice(0, 4)), m = Number(start.slice(5, 7)) - 1;
    const endKey = Number(end.slice(0, 4)) * 12 + Number(end.slice(5, 7)) - 1;
    let sort = 1; const out = [];
    while (yr * 12 + m <= endKey) {
      const due = `${yr}-${String(m + 1).padStart(2, '0')}-${String(b.dueDay).padStart(2, '0')}`;
      out.push(await one(c, `INSERT INTO fee_periods (session_id, code, name, sort_order, due_date, transport_applicable)
                             VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [sid, MONTHS[m], `${MONTH_NAMES[m]} ${yr}`, sort++, due, !b.noTransportMonths.includes(MONTHS[m])]));
      if (++m === 12) { m = 0; yr++; }
    }
    await c.query('INSERT INTO receipt_counters (school_id, session_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [u.schoolId, sid]);
    await audit(c, u.schoolId, u.userId, 'PERIODS_CREATE', 'fee_periods', null, { sessionId: sid, ...b });
    return out;
  });
  ok(res, rows, 201);
}));

/** Custom periods (quarterly or term-wise billing). Allowed only while the year has no periods. */
mastersRouter.post('/years/:id/periods', allow(), h(async (req, res) => {
  const u = me(req); const sid = uuid.parse(req.params.id);
  await own(pool, 'session', sid, u.schoolId);
  const b = z.array(z.object({ code: z.string().min(1).max(10), name: z.string().min(1).max(40), dueDate: date, transportApplicable: z.boolean().default(true) })).min(1).max(24).parse(req.body);
  const rows = await withTx(async (c) => {
    const n = await one(c, 'SELECT count(*)::int AS n FROM fee_periods WHERE session_id = $1', [sid]);
    if (n.n > 0) throw badRequest('PERIODS_EXIST', 'Billing periods are already set up for this academic year');
    const out = [];
    for (const [i, p] of b.entries()) {
      out.push(await one(c, `INSERT INTO fee_periods (session_id, code, name, sort_order, due_date, transport_applicable)
                             VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [sid, p.code.toUpperCase(), p.name, i + 1, p.dueDate, p.transportApplicable]));
    }
    await c.query('INSERT INTO receipt_counters (school_id, session_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [u.schoolId, sid]);
    return out;
  });
  ok(res, rows, 201);
}));

mastersRouter.patch('/periods/:id', allow(), h(async (req, res) => {
  const u = me(req); const pid = id.parse(req.params.id);
  await own(pool, 'period', pid, u.schoolId);
  const b = z.object({ dueDate: date.optional(), name: z.string().min(1).max(40).optional(), transportApplicable: z.boolean().optional() }).parse(req.body);
  ok(res, await one(pool, `UPDATE fee_periods SET due_date = COALESCE($2, due_date), name = COALESCE($3, name),
                              transport_applicable = COALESCE($4, transport_applicable) WHERE id = $1 RETURNING *`,
    [pid, b.dueDate ?? null, b.name ?? null, b.transportApplicable ?? null]));
}));

// ---------------- FEE HEADS ----------------
mastersRouter.get('/heads', h(async (req, res) => {
  const u = me(req);
  await ensureFeeSetup(pool, u.schoolId);
  ok(res, await many(pool, 'SELECT * FROM fee_heads WHERE school_id = $1 ORDER BY priority, id', [u.schoolId]));
}));

mastersRouter.post('/heads', allow(), h(async (req, res) => {
  const u = me(req);
  const b = z.object({
    code: z.string().trim().min(2).max(30).regex(/^[A-Za-z0-9_]+$/, 'Letters, numbers and _ only'), name: z.string().trim().min(2).max(80),
    headType: z.enum(['RECURRING', 'ONE_TIME', 'MISC']),
    isRefundable: z.boolean().default(false), priority: z.number().int().min(1).max(899).default(100),
  }).parse(req.body);
  ok(res, await one(pool,
    `INSERT INTO fee_heads (school_id, code, name, head_type, is_refundable, priority) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [u.schoolId, b.code.toUpperCase(), b.name, b.headType, b.isRefundable, b.priority]), 201);
}));

mastersRouter.patch('/heads/:id', allow(), h(async (req, res) => {
  const u = me(req); const hid = id.parse(req.params.id);
  const b = z.object({ name: z.string().trim().min(2).max(80).optional(), priority: z.number().int().min(1).max(899).optional(),
    isActive: z.boolean().optional(), isRefundable: z.boolean().optional() }).parse(req.body);
  const row = await one(pool, `UPDATE fee_heads SET name = COALESCE($3,name), priority = CASE WHEN is_system THEN priority ELSE COALESCE($4,priority) END,
                                 is_active = COALESCE($5,is_active), is_refundable = COALESCE($6,is_refundable)
                                WHERE id = $1 AND school_id = $2 RETURNING *`,
    [hid, u.schoolId, b.name ?? null, b.priority ?? null, b.isActive ?? null, b.isRefundable ?? null]);
  if (!row) throw notFound('Fee head');
  ok(res, row);
}));

// ---------------- CATEGORIES + CONCESSION RULES ----------------
mastersRouter.get('/categories', h(async (req, res) => {
  ok(res, await many(pool, 'SELECT * FROM fee_categories WHERE school_id = $1 ORDER BY id', [me(req).schoolId]));
}));

mastersRouter.post('/categories', allow(), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ name: z.string().trim().min(2).max(60), description: z.string().max(300).optional() }).parse(req.body);
  ok(res, await one(pool, 'INSERT INTO fee_categories (school_id, name, description) VALUES ($1,$2,$3) RETURNING *', [u.schoolId, b.name.toUpperCase(), b.description ?? null]), 201);
}));

mastersRouter.get('/category-rules', h(async (req, res) => {
  const u = me(req); const sid = uuid.parse(req.query.sessionId);
  await own(pool, 'session', sid, u.schoolId);
  ok(res, await many(pool, `SELECT r.*, c.name AS category_name, h.name AS head_name, p.code AS period_code
                               FROM category_concession_rules r JOIN fee_categories c ON c.id = r.category_id
                               JOIN fee_heads h ON h.id = r.head_id LEFT JOIN fee_periods p ON p.id = r.period_id
                              WHERE r.session_id = $1 ORDER BY c.name, h.priority`, [sid]));
}));

/** e.g. 50% on Tuition for STAFF WARD: { sessionId, categoryId, headId, concType: 'PERCENT', value: 50 } */
mastersRouter.post('/category-rules', allow(), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ sessionId: uuid, categoryId: id, headId: id, periodId: id.optional(), concType: z.enum(['PERCENT', 'FLAT']), value: z.number().positive() }).parse(req.body);
  await own(pool, 'session', b.sessionId, u.schoolId); await own(pool, 'category', b.categoryId, u.schoolId);
  await own(pool, 'head', b.headId, u.schoolId); await own(pool, 'period', b.periodId, u.schoolId);
  if (b.concType === 'PERCENT' && b.value > 100) throw badRequest('BAD_PERCENT', 'Percentage cannot be more than 100');
  ok(res, await one(pool,
    `INSERT INTO category_concession_rules (session_id, category_id, head_id, period_id, conc_type, value)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (session_id, category_id, head_id, COALESCE(period_id, 0)) DO UPDATE SET conc_type = EXCLUDED.conc_type, value = EXCLUDED.value
     RETURNING *`, [b.sessionId, b.categoryId, b.headId, b.periodId ?? null, b.concType, b.value]), 201);
}));

mastersRouter.delete('/category-rules/:id', allow(), h(async (req, res) => {
  const u = me(req);
  const r = await pool.query(`DELETE FROM category_concession_rules r USING academic_years s
                               WHERE r.id = $1 AND s.id = r.session_id AND s.school_id = $2`, [id.parse(req.params.id), u.schoolId]);
  if (!r.rowCount) throw notFound('Rule');
  ok(res, { deleted: true });
}));

// ---------------- BANKS ----------------
mastersRouter.get('/banks', h(async (req, res) => {
  ok(res, await many(pool, 'SELECT * FROM banks WHERE school_id = $1 ORDER BY name', [me(req).schoolId]));
}));
mastersRouter.post('/banks', allow('ACCOUNTANT'), h(async (req, res) => {
  const b = z.object({ name: z.string().trim().min(2).max(100) }).parse(req.body);
  ok(res, await one(pool, 'INSERT INTO banks (school_id, name) VALUES ($1,$2) RETURNING *', [me(req).schoolId, b.name.toUpperCase()]), 201);
}));

// ---------------- FEE STRUCTURE ----------------
mastersRouter.get('/fee-structure', h(async (req, res) => {
  const u = me(req);
  const q = z.object({ sessionId: uuid, classId: uuid.optional() }).parse(req.query);
  await own(pool, 'session', q.sessionId, u.schoolId);
  ok(res, await many(pool, `
    SELECT fs.id, fs.class_id, c.name AS class_name, fs.head_id, h.code AS head_code, h.name AS head_name,
           fs.period_id, p.code AS period_code, fs.applies_to, fs.amount
      FROM fee_structure fs JOIN classes c ON c.id = fs.class_id JOIN fee_heads h ON h.id = fs.head_id
      JOIN fee_periods p ON p.id = fs.period_id
     WHERE fs.session_id = $1 AND ($2::uuid IS NULL OR fs.class_id = $2)
     ORDER BY ${CLASS_ORDER}, h.priority, p.sort_order`, [q.sessionId, q.classId ?? null]));
}));

/**
 * Sets the fee structure for one head across one or more classes, either
 *  - amountEveryPeriod: the same amount in every period, or
 *  - amounts: [{ periodId, amount }] for specific periods.
 * An amount of 0 removes the entry.
 */
mastersRouter.post('/fee-structure', allow(), h(async (req, res) => {
  const u = me(req);
  const b = z.object({
    sessionId: uuid, classIds: z.array(uuid).min(1), headId: id,
    appliesTo: z.enum(['ALL', 'NEW', 'OLD']).default('ALL'),
    amountEveryPeriod: amount.optional(),
    amounts: z.array(z.object({ periodId: id, amount })).optional(),
  }).refine((x) => (x.amountEveryPeriod !== undefined) !== (x.amounts !== undefined), 'Provide either amountEveryPeriod or amounts, not both')
    .parse(req.body);

  await own(pool, 'session', b.sessionId, u.schoolId);
  await own(pool, 'head', b.headId, u.schoolId);
  for (const c of b.classIds) await own(pool, 'class', c, u.schoolId);
  const head = await one(pool, 'SELECT head_type FROM fee_heads WHERE id = $1', [b.headId]);
  if (['TRANSPORT', 'FINE'].includes(head.head_type)) throw badRequest('SYSTEM_HEAD', 'Transport and late fees are calculated automatically and cannot be added to the structure');

  const periods = await many(pool, 'SELECT id FROM fee_periods WHERE session_id = $1 ORDER BY sort_order', [b.sessionId]);
  if (!periods.length) throw badRequest('NO_PERIODS', 'Set up the billing months for this academic year first');
  const pIds = new Set(periods.map((p) => p.id));
  const list = b.amounts ?? periods.map((p) => ({ periodId: p.id, amount: b.amountEveryPeriod! }));
  for (const l of list) if (!pIds.has(l.periodId)) throw badRequest('BAD_PERIOD', 'A selected month does not belong to this academic year');

  let upserted = 0, removed = 0;
  await withTx(async (c) => {
    for (const classId of b.classIds) for (const l of list) {
      if (toPaise(l.amount) === 0) {
        const r = await c.query(`DELETE FROM fee_structure WHERE session_id=$1 AND class_id=$2 AND head_id=$3 AND period_id=$4 AND applies_to=$5`,
          [b.sessionId, classId, b.headId, l.periodId, b.appliesTo]);
        removed += r.rowCount ?? 0;
      } else {
        await c.query(`INSERT INTO fee_structure (session_id, class_id, head_id, period_id, applies_to, amount) VALUES ($1,$2,$3,$4,$5,$6)
                       ON CONFLICT (session_id, class_id, head_id, period_id, applies_to) DO UPDATE SET amount = EXCLUDED.amount`,
          [b.sessionId, classId, b.headId, l.periodId, b.appliesTo, sqlAmt(toPaise(l.amount))]);
        upserted++;
      }
    }
    await audit(c, u.schoolId, u.userId, 'STRUCTURE_SET', 'fee_structure', null, b);
  });
  ok(res, { upserted, removed });
}));

/** Copies a structure into another academic year, matching periods by code, with an optional revision. */
mastersRouter.post('/fee-structure/copy', allow(), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ fromSessionId: uuid, toSessionId: uuid, increasePercent: z.number().min(-50).max(100).default(0) }).parse(req.body);
  await own(pool, 'session', b.fromSessionId, u.schoolId); await own(pool, 'session', b.toSessionId, u.schoolId);
  const r = await pool.query(`
    INSERT INTO fee_structure (session_id, class_id, head_id, period_id, applies_to, amount)
    SELECT $2, fs.class_id, fs.head_id, np.id, fs.applies_to, ROUND(fs.amount * (100 + $3::numeric) / 100, 0)
      FROM fee_structure fs JOIN fee_periods op ON op.id = fs.period_id
      JOIN fee_periods np ON np.session_id = $2 AND np.code = op.code
     WHERE fs.session_id = $1
    ON CONFLICT DO NOTHING`, [b.fromSessionId, b.toSessionId, b.increasePercent]);
  ok(res, { copied: r.rowCount });
}));

// ---------------- LATE FEE RULE ----------------
mastersRouter.get('/fine-rule', h(async (req, res) => {
  const u = me(req); const sid = uuid.parse(req.query.sessionId);
  await own(pool, 'session', sid, u.schoolId);
  ok(res, await one(pool, 'SELECT * FROM fine_rules WHERE session_id = $1', [sid]));
}));

mastersRouter.put('/fine-rule', allow(), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ sessionId: uuid, fineType: z.enum(['PER_DAY', 'PER_MONTH', 'FLAT']), amount, graceDays: z.number().int().min(0).max(365).default(0),
    maxAmount: amount.nullable().default(null), isActive: z.boolean().default(true) }).parse(req.body);
  await own(pool, 'session', b.sessionId, u.schoolId);
  ok(res, await one(pool, `
    INSERT INTO fine_rules (session_id, fine_type, amount, grace_days, max_amount, is_active) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (session_id) DO UPDATE SET fine_type = EXCLUDED.fine_type, amount = EXCLUDED.amount,
      grace_days = EXCLUDED.grace_days, max_amount = EXCLUDED.max_amount, is_active = EXCLUDED.is_active
    RETURNING *`, [b.sessionId, b.fineType, b.amount, b.graceDays, b.maxAmount, b.isActive]));
}));
