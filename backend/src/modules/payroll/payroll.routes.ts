/**
 * Staff > Payroll API (/api/v1/payroll). Admin only; limited admins need the
 * "/staff/payroll" menu (Settings > Users & Roles). Every change of an amount,
 * days, bank detail or status is written to payroll_activity_logs.
 *
 *   Heads      GET /heads · POST /heads · POST /heads/defaults · PATCH /heads/:id
 *   Salary     GET /staff · GET /staff/:staffId/structures · PUT /staff/:staffId/salary
 *   Months     GET /months · GET /months/:month · POST /months/:month/generate
 *              POST /months/:month/finalize · POST /months/:month/unlock
 *   Lines      PATCH /lines/:id/days · POST /lines/:id/days/auto
 *              PATCH /lines/:id/items/:headId · POST /lines/:id/items/:headId/auto
 *              PATCH /lines/:id/payment
 *   Log        GET /logs
 */
import { Router } from 'express';
import { z } from 'zod';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { badRequest, Db, feeErrorHandler, feePool as pool, h, many, notFound, ok, one, withTx } from '../fees/fee.lib';
import {
  ACTIVE_STAFF_SQL, autoPayableDays, daysInMonth, fetchAttendance, logActivity, monthStart, payUser, PayUser,
  recalcLine, structuresInForce,
} from './payroll.lib';

const router = Router();
router.use(authenticateToken, requireRole(['ADMIN']));

const id = z.coerce.number().int().positive();
const uuid = z.string().uuid();
const money = z.coerce.number().min(0).max(10_000_000).transform((v) => Math.round(v * 100) / 100);

// =================== SALARY HEADS ===================

router.get('/heads', h(async (req, res) => {
  const u = payUser(req);
  ok(res, await many(pool, `SELECT id, name, head_type, prorate, sort_order, is_active FROM salary_heads
                             WHERE school_id = $1 ORDER BY head_type, sort_order, id`, [u.schoolId]));
}));

const headBody = z.object({
  name: z.string().trim().min(1).max(60),
  headType: z.enum(['EARNING', 'DEDUCTION']),
  prorate: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).max(999).optional(),
});

router.post('/heads', h(async (req, res) => {
  const u = payUser(req);
  const b = headBody.parse(req.body);
  const out = await withTx(async (c) => {
    const row = await one(c, `INSERT INTO salary_heads (school_id, name, head_type, prorate, sort_order)
                              VALUES ($1, $2, $3, $4, $5) RETURNING id, name, head_type, prorate, sort_order, is_active`,
      [u.schoolId, b.name, b.headType, b.prorate, b.sortOrder ?? 0]);
    await logActivity(c, u, { action: 'HEAD_ADD', entity: 'salary_head', entityId: row.id, field: 'name', newValue: b.name, details: b });
    return row;
  });
  ok(res, out, 201);
}));

/** Adds the usual heads (skips any that already exist). */
router.post('/heads/defaults', h(async (req, res) => {
  const u = payUser(req);
  const defaults: Array<[string, 'EARNING' | 'DEDUCTION', boolean, number]> = [
    ['Basic', 'EARNING', true, 1], ['HRA', 'EARNING', true, 2], ['DA', 'EARNING', true, 3],
    ['Conveyance', 'EARNING', true, 4], ['Other Allowance', 'EARNING', true, 5],
    ['PF', 'DEDUCTION', false, 1], ['ESI', 'DEDUCTION', false, 2], ['Advance', 'DEDUCTION', false, 3],
    ['Other Deduction', 'DEDUCTION', false, 4],
  ];
  const added = await withTx(async (c) => {
    const names: string[] = [];
    for (const [name, type, prorate, order] of defaults) {
      const r = await one(c, `INSERT INTO salary_heads (school_id, name, head_type, prorate, sort_order) VALUES ($1, $2, $3, $4, $5)
                              ON CONFLICT (school_id, name) DO NOTHING RETURNING id`, [u.schoolId, name, type, prorate, order]);
      if (r) names.push(name);
    }
    if (names.length) await logActivity(c, u, { action: 'HEAD_ADD', entity: 'salary_head', field: 'name', newValue: names.join(', '), details: { defaults: true } });
    return names;
  });
  ok(res, { added });
}));

router.patch('/heads/:id', h(async (req, res) => {
  const u = payUser(req);
  const headId = id.parse(req.params.id);
  const b = z.object({
    name: z.string().trim().min(1).max(60).optional(),
    prorate: z.boolean().optional(),
    sortOrder: z.coerce.number().int().min(0).max(999).optional(),
    isActive: z.boolean().optional(),
  }).parse(req.body);
  const out = await withTx(async (c) => {
    const old = await one(c, 'SELECT * FROM salary_heads WHERE id = $1 AND school_id = $2 FOR UPDATE', [headId, u.schoolId]);
    if (!old) throw notFound('Salary head');
    const next = {
      name: b.name ?? old.name, prorate: b.prorate ?? old.prorate,
      sort_order: b.sortOrder ?? old.sort_order, is_active: b.isActive ?? old.is_active,
    };
    const row = await one(c, `UPDATE salary_heads SET name = $2, prorate = $3, sort_order = $4, is_active = $5 WHERE id = $1
                              RETURNING id, name, head_type, prorate, sort_order, is_active`,
      [headId, next.name, next.prorate, next.sort_order, next.is_active]);
    for (const f of ['name', 'prorate', 'sort_order', 'is_active'] as const) {
      if (String(old[f]) !== String(next[f])) {
        await logActivity(c, u, { action: 'HEAD_UPDATE', entity: 'salary_head', entityId: headId, field: f, oldValue: old[f], newValue: next[f], details: { head: old.name } });
      }
    }
    return row;
  });
  ok(res, out);
}));

// =================== STAFF SALARY STRUCTURE + BANK ===================

/** Active staff with bank details and their latest salary structure. */
router.get('/staff', h(async (req, res) => {
  const u = payUser(req);
  const staff = await many(pool, ACTIVE_STAFF_SQL, [u.schoolId]);
  const items = await many(pool, `
    WITH latest AS (
      SELECT DISTINCT ON (st.staff_id) st.staff_id, st.id, st.effective_from
        FROM staff_salary_structures st WHERE st.school_id = $1
       ORDER BY st.staff_id, st.effective_from DESC
    )
    SELECT latest.staff_id, latest.id AS structure_id, to_char(latest.effective_from, 'YYYY-MM') AS effective_from,
           it.head_id, h.head_type, it.amount::float AS amount
      FROM latest LEFT JOIN staff_salary_structure_items it ON it.structure_id = latest.id
      LEFT JOIN salary_heads h ON h.id = it.head_id`, [u.schoolId]);
  const byStaff = new Map<string, { structureId: number; effectiveFrom: string; items: Array<{ headId: number; amount: number }>; gross: number; deductions: number }>();
  for (const r of items) {
    if (!byStaff.has(r.staff_id)) byStaff.set(r.staff_id, { structureId: r.structure_id, effectiveFrom: r.effective_from, items: [], gross: 0, deductions: 0 });
    const s = byStaff.get(r.staff_id)!;
    if (r.head_id) {
      s.items.push({ headId: r.head_id, amount: r.amount });
      if (r.head_type === 'EARNING') s.gross += r.amount; else s.deductions += r.amount;
    }
  }
  ok(res, staff.map((s) => ({ ...s, structure: byStaff.get(s.id) ?? null })));
}));

router.get('/staff/:staffId/structures', h(async (req, res) => {
  const u = payUser(req);
  const staffId = uuid.parse(req.params.staffId);
  ok(res, await many(pool, `
    SELECT st.id, to_char(st.effective_from, 'YYYY-MM') AS effective_from, st.remarks, st.created_at,
           COALESCE(json_agg(json_build_object('headId', it.head_id, 'headName', h.name, 'headType', h.head_type, 'amount', it.amount::float)
                    ORDER BY h.head_type, h.sort_order) FILTER (WHERE it.head_id IS NOT NULL), '[]') AS items
      FROM staff_salary_structures st
      LEFT JOIN staff_salary_structure_items it ON it.structure_id = st.id
      LEFT JOIN salary_heads h ON h.id = it.head_id
     WHERE st.school_id = $1 AND st.staff_id = $2
     GROUP BY st.id ORDER BY st.effective_from DESC`, [u.schoolId, staffId]));
}));

const salaryBody = z.object({
  effectiveFrom: z.string().optional(), // 'YYYY-MM'; needed when items are sent
  items: z.array(z.object({ headId: id, amount: money })).max(50).optional(),
  remarks: z.string().trim().max(300).optional(),
  bankAccountNo: z.string().trim().max(30).optional().nullable()
    .transform((v) => (v ? v.replace(/\s+/g, '') : null))
    .refine((v) => v === null || /^\d{6,20}$/.test(v), 'Bank account no. must be 6 to 20 digits'),
  bankIfsc: z.string().trim().max(11).optional().nullable()
    .transform((v) => (v ? v.toUpperCase() : null))
    .refine((v) => v === null || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), 'IFSC code must be 11 characters, like SBIN0001234'),
});

/**
 * Saves a staff member's salary structure from a month (replacing that month's structure if any)
 * and the bank details. Each changed head amount and bank field is logged with old and new value.
 */
router.put('/staff/:staffId/salary', h(async (req, res) => {
  const u = payUser(req);
  const staffId = uuid.parse(req.params.staffId);
  const b = salaryBody.parse(req.body);
  const out = await withTx(async (c) => {
    const staff = await one(c, `SELECT s.id, s.bank_account_no, s.bank_ifsc FROM staff_profiles s JOIN users us ON us.id = s.user_id
                                WHERE s.id = $1 AND us.school_id = $2 FOR UPDATE OF s`, [staffId, u.schoolId]);
    if (!staff) throw notFound('Staff member');

    // Bank details (sent fields only)
    const body = (req.body ?? {}) as Record<string, unknown>;
    for (const [field, key, value] of [['bank_account_no', 'bankAccountNo', b.bankAccountNo], ['bank_ifsc', 'bankIfsc', b.bankIfsc]] as const) {
      if (!(key in body)) continue;
      if ((staff[field] ?? null) === value) continue;
      await c.query(`UPDATE staff_profiles SET ${field} = $2 WHERE id = $1`, [staffId, value]);
      await logActivity(c, u, { action: 'BANK_UPDATE', entity: 'staff', staffId, field, oldValue: staff[field], newValue: value });
    }

    let structureId: number | null = null;
    if (b.items) {
      const start = monthStart(b.effectiveFrom);
      const headIds = [...new Set(b.items.map((i) => i.headId))];
      if (headIds.length !== b.items.length) throw badRequest('DUPLICATE_HEAD', 'A salary head is repeated');
      const heads = await many(c, 'SELECT id, name, is_active FROM salary_heads WHERE school_id = $1 AND id = ANY($2::bigint[])', [u.schoolId, headIds]);
      if (heads.length !== headIds.length) throw badRequest('BAD_HEAD', 'A salary head does not belong to this school');
      const headName = new Map<number, string>(heads.map((x) => [Number(x.id), x.name]));

      // The structure in force for that month before this save, to log what changed
      const prev = await many(c, `
        WITH cur AS (SELECT id FROM staff_salary_structures WHERE staff_id = $1 AND effective_from <= $2::date
                      ORDER BY effective_from DESC LIMIT 1)
        SELECT it.head_id, h.name, it.amount::float AS amount FROM cur
          JOIN staff_salary_structure_items it ON it.structure_id = cur.id JOIN salary_heads h ON h.id = it.head_id`, [staffId, start]);
      const oldAmt = new Map<number, { name: string; amount: number }>(prev.map((p) => [Number(p.head_id), { name: p.name, amount: p.amount }]));

      const st = await one(c, `
        INSERT INTO staff_salary_structures (school_id, staff_id, effective_from, remarks, created_by)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (staff_id, effective_from) DO UPDATE SET remarks = EXCLUDED.remarks, created_by = EXCLUDED.created_by
        RETURNING id`, [u.schoolId, staffId, start, b.remarks ?? null, u.userId]);
      structureId = st.id;
      await c.query('DELETE FROM staff_salary_structure_items WHERE structure_id = $1', [structureId]);
      const items = b.items.filter((i) => i.amount > 0);
      for (const i of items) {
        await c.query('INSERT INTO staff_salary_structure_items (structure_id, head_id, amount) VALUES ($1, $2, $3)', [structureId, i.headId, i.amount]);
      }

      let changes = 0;
      const newAmt = new Map(items.map((i) => [i.headId, i.amount]));
      for (const hid of new Set([...oldAmt.keys(), ...newAmt.keys()])) {
        const o = oldAmt.get(hid)?.amount ?? 0;
        const n = newAmt.get(hid) ?? 0;
        if (o === n) continue;
        changes++;
        await logActivity(c, u, {
          action: 'STRUCTURE_SAVE', entity: 'salary_structure', entityId: structureId, staffId, month: start,
          field: headName.get(hid) ?? oldAmt.get(hid)?.name ?? `head ${hid}`, oldValue: o, newValue: n,
        });
      }
      if (!changes) {
        await logActivity(c, u, { action: 'STRUCTURE_SAVE', entity: 'salary_structure', entityId: structureId, staffId, month: start, details: { note: 'Saved without amount changes' } });
      }
    }
    return { structureId };
  });
  ok(res, out);
}));

// =================== MONTHLY SALARY SHEET ===================

router.get('/months', h(async (req, res) => {
  const u = payUser(req);
  ok(res, await many(pool, `
    SELECT m.id, to_char(m.month, 'YYYY-MM') AS month, m.status, m.finalized_at,
           count(l.id)::int AS staff_count, COALESCE(SUM(l.net), 0)::float AS total_net,
           count(l.id) FILTER (WHERE l.payment_status = 'PAID')::int AS paid_count
      FROM payroll_months m LEFT JOIN payroll_lines l ON l.payroll_month_id = m.id
     WHERE m.school_id = $1 GROUP BY m.id ORDER BY m.month DESC`, [u.schoolId]));
}));

async function monthRow(db: Db, schoolId: string, start: string, lock = false) {
  return one(db, `SELECT id, status FROM payroll_months WHERE school_id = $1 AND month = $2${lock ? ' FOR UPDATE' : ''}`, [schoolId, start]);
}

/** Sheet of one month: lines with head-wise amounts and the staff's current bank details. */
router.get('/months/:month', h(async (req, res) => {
  const u = payUser(req);
  const start = monthStart(req.params.month);
  const m = await one(pool, `
    SELECT m.id, to_char(m.month, 'YYYY-MM') AS month, m.status, m.finalized_at,
           COALESCE(fp.full_name, fu.identifier) AS finalized_by_name
      FROM payroll_months m
      LEFT JOIN users fu ON fu.id = m.finalized_by LEFT JOIN admin_user_profiles fp ON fp.user_id = m.finalized_by
     WHERE m.school_id = $1 AND m.month = $2`, [u.schoolId, start]);
  if (!m) return ok(res, { month: req.params.month, sheet: null, lines: [], heads: [], daysInMonth: daysInMonth(start) });
  const lines = await many(pool, `
    SELECT l.id, l.staff_id, l.staff_name, l.employee_code, l.designation, l.days_in_month,
           l.present_days::float AS present_days, l.absent_days::float AS absent_days, l.leave_days::float AS leave_days,
           l.half_days::float AS half_days, l.payable_days::float AS payable_days, l.days_source, l.attendance_fetched_at,
           l.gross::float AS gross, l.deductions::float AS deductions, l.net::float AS net,
           l.payment_status, l.paid_on, l.payment_mode, l.payment_ref, l.remarks,
           s.bank_account_no, s.bank_ifsc,
           COALESCE(json_agg(json_build_object('headId', i.head_id, 'headName', i.head_name, 'headType', i.head_type,
                    'prorate', i.prorate, 'fullAmount', i.full_amount::float, 'amount', i.amount::float, 'isManual', i.is_manual))
                    FILTER (WHERE i.head_id IS NOT NULL), '[]') AS items
      FROM payroll_lines l
      JOIN staff_profiles s ON s.id = l.staff_id
      LEFT JOIN payroll_line_items i ON i.line_id = l.id
     WHERE l.payroll_month_id = $1
     GROUP BY l.id, s.bank_account_no, s.bank_ifsc
     ORDER BY l.staff_name`, [m.id]);
  const heads = await many(pool, `
    SELECT DISTINCT i.head_id, i.head_name, i.head_type, COALESCE(h.sort_order, 999) AS sort_order
      FROM payroll_line_items i JOIN payroll_lines l ON l.id = i.line_id LEFT JOIN salary_heads h ON h.id = i.head_id
     WHERE l.payroll_month_id = $1
     ORDER BY i.head_type DESC, sort_order, i.head_name`, [m.id]);
  ok(res, { month: m.month, sheet: m, lines, heads, daysInMonth: daysInMonth(start) });
}));

/**
 * Creates the month's sheet (DRAFT) and adds a line for every active staff member who has none.
 * refetch = true also re-reads attendance and salary structures for existing lines: payable days
 * change only on lines whose days were not entered by hand, and hand-edited amounts are kept.
 */
router.post('/months/:month/generate', h(async (req, res) => {
  const u = payUser(req);
  const start = monthStart(req.params.month);
  const { refetch } = z.object({ refetch: z.boolean().optional() }).parse(req.body ?? {});
  const days = daysInMonth(start);
  const out = await withTx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`payroll:${u.schoolId}:${start}`]);
    await c.query(`INSERT INTO payroll_months (school_id, month, created_by) VALUES ($1, $2, $3) ON CONFLICT (school_id, month) DO NOTHING`,
      [u.schoolId, start, u.userId]);
    const m = await monthRow(c, u.schoolId, start, true);
    if (m.status === 'FINAL') throw badRequest('MONTH_FINAL', 'This month is locked. Unlock it to make changes.');

    const staff = await many(c, ACTIVE_STAFF_SQL, [u.schoolId]);
    const att = await fetchAttendance(c, u.schoolId, start);
    const structures = await structuresInForce(c, u.schoolId, start);
    const existing = new Map((await many(c, `SELECT id, staff_id, days_source, payable_days::float AS payable_days, net::float AS net
                                              FROM payroll_lines WHERE payroll_month_id = $1`, [m.id])).map((l) => [l.staff_id, l]));
    let added = 0;
    let updated = 0;
    for (const s of staff) {
      const a = att.get(s.id) ?? { present: 0, absent: 0, leave: 0, half: 0 };
      const auto = autoPayableDays(days, a);
      const items = structures.get(s.id) ?? [];
      const line = existing.get(s.id);
      if (line && !refetch) continue;

      let lineId: number;
      if (!line) {
        const r = await one(c, `
          INSERT INTO payroll_lines (payroll_month_id, staff_id, staff_name, employee_code, designation, days_in_month,
                                     present_days, absent_days, leave_days, half_days, payable_days, days_source, attendance_fetched_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'AUTO', now()) RETURNING id`,
          [m.id, s.id, s.name, s.employee_code, s.designation, days, a.present, a.absent, a.leave, a.half, auto]);
        lineId = r.id;
        added++;
      } else {
        lineId = line.id;
        await c.query(`
          UPDATE payroll_lines SET staff_name = $2, employee_code = $3, designation = $4, present_days = $5, absent_days = $6,
                 leave_days = $7, half_days = $8, payable_days = CASE WHEN days_source = 'AUTO' THEN $9 ELSE payable_days END,
                 attendance_fetched_at = now()
           WHERE id = $1`, [lineId, s.name, s.employee_code, s.designation, a.present, a.absent, a.leave, a.half, auto]);
        await c.query('DELETE FROM payroll_line_items WHERE line_id = $1 AND NOT is_manual', [lineId]);
        updated++;
      }
      for (const it of items) {
        await c.query(`
          INSERT INTO payroll_line_items (line_id, head_id, head_name, head_type, prorate, full_amount, amount)
          VALUES ($1, $2, $3, $4, $5, $6, $6)
          ON CONFLICT (line_id, head_id) DO UPDATE SET head_name = EXCLUDED.head_name, prorate = EXCLUDED.prorate, full_amount = EXCLUDED.full_amount`,
          [lineId, it.head_id, it.head_name, it.head_type, it.prorate, it.amount]);
      }
      await recalcLine(c, lineId);
      if (line) {
        const after = await one(c, 'SELECT payable_days::float AS payable_days, net::float AS net FROM payroll_lines WHERE id = $1', [lineId]);
        if (after.net !== line.net || after.payable_days !== line.payable_days) {
          await logActivity(c, u, {
            action: 'REFETCH', entity: 'payroll_line', entityId: lineId, staffId: s.id, month: start, field: 'net',
            oldValue: line.net, newValue: after.net, details: { payableDaysOld: line.payable_days, payableDaysNew: after.payable_days },
          });
        }
      }
    }
    if (added || !refetch) {
      await logActivity(c, u, { action: 'GENERATE', entity: 'payroll_month', entityId: m.id, month: start, details: { added } });
    }
    if (refetch) {
      await logActivity(c, u, { action: 'REFETCH_ALL', entity: 'payroll_month', entityId: m.id, month: start, details: { updated, added } });
    }
    return { added, updated };
  });
  ok(res, out);
}));

router.post('/months/:month/finalize', h(async (req, res) => {
  const u = payUser(req);
  const start = monthStart(req.params.month);
  await withTx(async (c) => {
    const m = await monthRow(c, u.schoolId, start, true);
    if (!m) throw notFound('Salary sheet');
    if (m.status === 'FINAL') throw badRequest('MONTH_FINAL', 'This month is already locked');
    const n = await one(c, 'SELECT count(*)::int AS n FROM payroll_lines WHERE payroll_month_id = $1', [m.id]);
    if (!n.n) throw badRequest('EMPTY_SHEET', 'Fetch attendance and make the sheet before locking');
    await c.query(`UPDATE payroll_months SET status = 'FINAL', finalized_by = $2, finalized_at = now() WHERE id = $1`, [m.id, u.userId]);
    await logActivity(c, u, { action: 'FINALIZE', entity: 'payroll_month', entityId: m.id, month: start, field: 'status', oldValue: 'DRAFT', newValue: 'FINAL' });
  });
  ok(res, { status: 'FINAL' });
}));

router.post('/months/:month/unlock', h(async (req, res) => {
  const u = payUser(req);
  const start = monthStart(req.params.month);
  const { reason } = z.object({ reason: z.string().trim().min(3, 'Write the reason for unlocking').max(300) }).parse(req.body ?? {});
  await withTx(async (c) => {
    const m = await monthRow(c, u.schoolId, start, true);
    if (!m) throw notFound('Salary sheet');
    if (m.status !== 'FINAL') throw badRequest('NOT_FINAL', 'This month is not locked');
    const paid = await one(c, `SELECT count(*)::int AS n FROM payroll_lines WHERE payroll_month_id = $1 AND payment_status = 'PAID'`, [m.id]);
    if (paid.n) throw badRequest('HAS_PAID', `Salary of ${paid.n} staff is marked paid. Mark them unpaid before unlocking.`);
    await c.query(`UPDATE payroll_months SET status = 'DRAFT', finalized_by = NULL, finalized_at = NULL WHERE id = $1`, [m.id]);
    await logActivity(c, u, { action: 'UNLOCK', entity: 'payroll_month', entityId: m.id, month: start, field: 'status', oldValue: 'FINAL', newValue: 'DRAFT', details: { reason } });
  });
  ok(res, { status: 'DRAFT' });
}));

// =================== LINE EDITS ===================

/** A line of this school with its month; edits need a DRAFT month unless allowFinal. */
async function lineFor(db: Db, u: PayUser, lineId: number, allowFinal = false) {
  const l = await one(db, `
    SELECT l.id, l.staff_id, l.days_in_month, l.payable_days::float AS payable_days, l.days_source, l.net::float AS net,
           l.payment_status, l.paid_on, l.payment_mode, l.payment_ref, m.status, m.month
      FROM payroll_lines l JOIN payroll_months m ON m.id = l.payroll_month_id
     WHERE l.id = $1 AND m.school_id = $2 FOR UPDATE OF l`, [lineId, u.schoolId]);
  if (!l) throw notFound('Salary line');
  if (!allowFinal && l.status === 'FINAL') throw badRequest('MONTH_FINAL', 'This month is locked. Unlock it to make changes.');
  return l;
}

router.patch('/lines/:id/days', h(async (req, res) => {
  const u = payUser(req);
  const lineId = id.parse(req.params.id);
  const { payableDays } = z.object({ payableDays: z.coerce.number().min(0).max(31) }).parse(req.body);
  if (Math.round(payableDays * 2) !== payableDays * 2) throw badRequest('BAD_DAYS', 'Days can be whole or half (like 25.5)');
  await withTx(async (c) => {
    const l = await lineFor(c, u, lineId);
    if (payableDays > l.days_in_month) throw badRequest('BAD_DAYS', `Days cannot be more than ${l.days_in_month}`);
    await c.query(`UPDATE payroll_lines SET payable_days = $2, days_source = 'MANUAL' WHERE id = $1`, [lineId, payableDays]);
    await recalcLine(c, lineId);
    const after = await one(c, 'SELECT net::float AS net FROM payroll_lines WHERE id = $1', [lineId]);
    await logActivity(c, u, {
      action: 'DAYS_EDIT', entity: 'payroll_line', entityId: lineId, staffId: l.staff_id, month: l.month, field: 'payable_days',
      oldValue: l.payable_days, newValue: payableDays, details: { netOld: l.net, netNew: after.net },
    });
  });
  ok(res, { ok: true });
}));

/** Payable days back to the attendance figure. */
router.post('/lines/:id/days/auto', h(async (req, res) => {
  const u = payUser(req);
  const lineId = id.parse(req.params.id);
  await withTx(async (c) => {
    const l = await lineFor(c, u, lineId);
    const a = await one(c, `SELECT absent_days::float AS absent, half_days::float AS half FROM payroll_lines WHERE id = $1`, [lineId]);
    const auto = autoPayableDays(l.days_in_month, { present: 0, leave: 0, absent: a.absent, half: a.half });
    await c.query(`UPDATE payroll_lines SET payable_days = $2, days_source = 'AUTO' WHERE id = $1`, [lineId, auto]);
    await recalcLine(c, lineId);
    const after = await one(c, 'SELECT net::float AS net FROM payroll_lines WHERE id = $1', [lineId]);
    await logActivity(c, u, {
      action: 'DAYS_AUTO', entity: 'payroll_line', entityId: lineId, staffId: l.staff_id, month: l.month, field: 'payable_days',
      oldValue: l.payable_days, newValue: auto, details: { netOld: l.net, netNew: after.net },
    });
  });
  ok(res, { ok: true });
}));

router.patch('/lines/:id/items/:headId', h(async (req, res) => {
  const u = payUser(req);
  const lineId = id.parse(req.params.id);
  const headId = id.parse(req.params.headId);
  const { amount } = z.object({ amount: money }).parse(req.body);
  await withTx(async (c) => {
    const l = await lineFor(c, u, lineId);
    let item = await one(c, 'SELECT head_name, amount::float AS amount FROM payroll_line_items WHERE line_id = $1 AND head_id = $2', [lineId, headId]);
    if (!item) {
      // A head not in the staff's structure can be added to this month only
      const head = await one(c, 'SELECT id, name, head_type, prorate FROM salary_heads WHERE id = $1 AND school_id = $2 AND is_active', [headId, u.schoolId]);
      if (!head) throw notFound('Salary head');
      await c.query(`INSERT INTO payroll_line_items (line_id, head_id, head_name, head_type, prorate, full_amount, amount, is_manual)
                     VALUES ($1, $2, $3, $4, $5, 0, $6, TRUE)`, [lineId, headId, head.name, head.head_type, head.prorate, amount]);
      item = { head_name: head.name, amount: 0 };
    } else {
      await c.query('UPDATE payroll_line_items SET amount = $3, is_manual = TRUE WHERE line_id = $1 AND head_id = $2', [lineId, headId, amount]);
    }
    await recalcLine(c, lineId);
    const after = await one(c, 'SELECT net::float AS net FROM payroll_lines WHERE id = $1', [lineId]);
    await logActivity(c, u, {
      action: 'AMOUNT_EDIT', entity: 'payroll_line', entityId: lineId, staffId: l.staff_id, month: l.month, field: item.head_name,
      oldValue: item.amount, newValue: amount, details: { netOld: l.net, netNew: after.net },
    });
  });
  ok(res, { ok: true });
}));

/** A hand-edited amount back to the calculated one. */
router.post('/lines/:id/items/:headId/auto', h(async (req, res) => {
  const u = payUser(req);
  const lineId = id.parse(req.params.id);
  const headId = id.parse(req.params.headId);
  await withTx(async (c) => {
    const l = await lineFor(c, u, lineId);
    const item = await one(c, 'SELECT head_name, amount::float AS amount, full_amount::float AS full_amount FROM payroll_line_items WHERE line_id = $1 AND head_id = $2', [lineId, headId]);
    if (!item) throw notFound('Salary head on this line');
    if (item.full_amount === 0) await c.query('DELETE FROM payroll_line_items WHERE line_id = $1 AND head_id = $2', [lineId, headId]);
    else await c.query('UPDATE payroll_line_items SET is_manual = FALSE WHERE line_id = $1 AND head_id = $2', [lineId, headId]);
    await recalcLine(c, lineId);
    const after = await one(c, 'SELECT amount::float AS amount FROM payroll_line_items WHERE line_id = $1 AND head_id = $2', [lineId, headId]);
    const net = await one(c, 'SELECT net::float AS net FROM payroll_lines WHERE id = $1', [lineId]);
    await logActivity(c, u, {
      action: 'AMOUNT_AUTO', entity: 'payroll_line', entityId: lineId, staffId: l.staff_id, month: l.month, field: item.head_name,
      oldValue: item.amount, newValue: after?.amount ?? 0, details: { netOld: l.net, netNew: net.net },
    });
  });
  ok(res, { ok: true });
}));

/** Paid / unpaid. Only for a locked (FINAL) month. */
router.patch('/lines/:id/payment', h(async (req, res) => {
  const u = payUser(req);
  const lineId = id.parse(req.params.id);
  const b = z.object({
    status: z.enum(['PAID', 'UNPAID']),
    paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    mode: z.enum(['CASH', 'BANK', 'UPI', 'CHEQUE']).optional().nullable(),
    ref: z.string().trim().max(100).optional().nullable(),
  }).parse(req.body);
  if (b.status === 'PAID' && (!b.paidOn || !b.mode)) throw badRequest('PAYMENT_DETAILS', 'Enter the payment date and mode');
  await withTx(async (c) => {
    const l = await lineFor(c, u, lineId, true);
    if (l.status !== 'FINAL') throw badRequest('NOT_FINAL', 'Lock the month before marking salary paid');
    const paid = b.status === 'PAID';
    await c.query(`UPDATE payroll_lines SET payment_status = $2, paid_on = $3, payment_mode = $4, payment_ref = $5, updated_at = now() WHERE id = $1`,
      [lineId, b.status, paid ? b.paidOn : null, paid ? b.mode : null, paid ? b.ref || null : null]);
    await logActivity(c, u, {
      action: 'PAYMENT', entity: 'payroll_line', entityId: lineId, staffId: l.staff_id, month: l.month, field: 'payment_status',
      oldValue: l.payment_status, newValue: b.status,
      details: { paidOn: paid ? b.paidOn : null, mode: paid ? b.mode : null, ref: paid ? b.ref || null : null, net: l.net },
    });
  });
  ok(res, { ok: true });
}));

// =================== ACTIVITY LOG ===================

router.get('/logs', h(async (req, res) => {
  const u = payUser(req);
  const q = z.object({
    month: z.string().optional(),
    staffId: uuid.optional(),
    limit: z.coerce.number().int().min(1).max(1000).optional(),
  }).parse(req.query);
  const params: unknown[] = [u.schoolId];
  const where = ['g.school_id = $1'];
  if (q.month) { params.push(monthStart(q.month)); where.push(`g.month = $${params.length}`); }
  if (q.staffId) { params.push(q.staffId); where.push(`g.staff_id = $${params.length}`); }
  params.push(q.limit ?? 300);
  ok(res, await many(pool, `
    SELECT g.id, g.created_at, g.user_identifier, g.user_name, g.action, g.entity, g.entity_id, g.field, g.old_value, g.new_value,
           g.details, to_char(g.month, 'YYYY-MM') AS month, g.staff_id, TRIM(CONCAT(s.first_name, ' ', s.last_name)) AS staff_name
      FROM payroll_activity_logs g LEFT JOIN staff_profiles s ON s.id = g.staff_id
     WHERE ${where.join(' AND ')}
     ORDER BY g.created_at DESC, g.id DESC LIMIT $${params.length}`, params));
}));

router.use(feeErrorHandler);

export default router;
