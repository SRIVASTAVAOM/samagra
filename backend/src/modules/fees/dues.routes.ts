/**
 * Dues: generation, student ledger, manual charges and concessions.
 */
import { Router } from 'express';
import { z } from 'zod';
import {
  feePool as pool, withTx, one, many, Db, h, ok, me, allow, own, audit, lockEnrollment, badRequest, notFound,
  toPaise, sqlAmt, isoDate,
} from './fee.lib';
import { generateDues } from './dues.engine';

export const duesRouter = Router();
const id = z.coerce.number().int().positive();
const uuid = z.string().uuid();

/** Re-syncs dues for an academic year, a class or a single enrollment. */
duesRouter.post('/dues/generate', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ sessionId: uuid, classId: uuid.optional(), enrollmentId: id.optional() }).parse(req.body);
  await own(pool, 'session', b.sessionId, u.schoolId); await own(pool, 'class', b.classId, u.schoolId);
  await own(pool, 'enrollment', b.enrollmentId, u.schoolId);
  const out = await withTx(async (c) => {
    const r = await generateDues(c, { schoolId: u.schoolId, ...b });
    await audit(c, u.schoolId, u.userId, 'DUES_GENERATE', 'student_fee_dues', null, { ...b, ...r, conflicts: r.conflicts.length });
    return r;
  });
  ok(res, out);
}));

/** Full ledger for an enrollment: every due with concession, paid and balance, plus receipts. */
export async function studentLedger(db: Db, schoolId: string, enrollmentId: number) {
  const info = await one(db, `
    SELECT st.id AS student_id, st.adm_no, st.name, st.father_name, st.phone, st.is_active,
           e.id AS enrollment_id, e.session_id, y.label AS session_name, c.name AS class_name, s.name AS section,
           e.class_id, e.section_id, e.fee_category_id, e.is_new_admission, cat.name AS category,
           e.exit_status, e.exit_date, xp.code AS exit_period
      FROM fee_enrollments e JOIN v_fee_students st ON st.id = e.student_id JOIN academic_years y ON y.id = e.session_id
      JOIN classes c ON c.id = e.class_id LEFT JOIN sections s ON s.id = e.section_id
      LEFT JOIN fee_categories cat ON cat.id = e.fee_category_id LEFT JOIN fee_periods xp ON xp.id = e.exit_period_id
     WHERE e.id = $1 AND e.school_id = $2`, [enrollmentId, schoolId]);
  if (!info) throw notFound('Student fee record');
  // This year's dues, plus a previous year's dues whose balance is collected here (Last Year Balance).
  // last_year = due of a previous year collected here; is_carried on this year's own due = collected next year.
  const dues = await many(db, `
    SELECT v.due_id, v.head_id, v.head_code, v.head_name, v.head_type, v.period_id, v.period_code, v.period_sort, v.due_date, v.source,
           v.gross_amount, v.concession, v.net_amount, v.paid, v.balance, v.refunded,
           v.is_carried, (v.enrollment_id <> $1) AS last_year, dy.label AS due_session_name, cy.label AS collect_session_name
      FROM v_due_status v JOIN academic_years dy ON dy.id = v.session_id JOIN academic_years cy ON cy.id = v.collect_session_id
     WHERE v.enrollment_id = $1 OR v.collect_enrollment_id = $1
     ORDER BY (v.enrollment_id <> $1) DESC, dy.start_date, v.period_sort NULLS LAST, v.head_priority, v.due_id`, [enrollmentId]);
  const concessions = await many(db, `
    SELECT sc.id, sc.due_id, sc.amount, sc.source, sc.reason, sc.created_at, h.name AS head_name, p.code AS period_code
      FROM student_concessions sc JOIN student_fee_dues d ON d.id = sc.due_id AND NOT d.is_void
      JOIN fee_heads h ON h.id = d.head_id LEFT JOIN fee_periods p ON p.id = d.period_id
     WHERE d.enrollment_id = $1 AND sc.is_active ORDER BY p.sort_order NULLS LAST, h.priority`, [enrollmentId]);
  const receipts = await many(db, `
    SELECT r.id, r.receipt_code, r.receipt_date, r.total_amount, r.fine_amount, r.status, r.channel,
           (SELECT string_agg(p.mode || COALESCE(' ' || p.instrument_no, '') || CASE WHEN p.status <> 'CLEARED' THEN ' (' || lower(p.status) || ')' ELSE '' END, ', ')
              FROM receipt_payments p WHERE p.receipt_id = r.id) AS payment
      FROM receipts r WHERE r.enrollment_id = $1 ORDER BY r.receipt_date DESC, r.receipt_no DESC`, [enrollmentId]);
  const transport = await many(db, `
    SELECT t.id, ts.name AS stop, r.name AS route, ts.monthly_fare, f.code AS from_period, tp.code AS to_period
      FROM student_transport t JOIN transport_stops ts ON ts.id = t.stop_id JOIN transport_routes r ON r.id = ts.route_id
      JOIN fee_periods f ON f.id = t.from_period_id LEFT JOIN fee_periods tp ON tp.id = t.to_period_id
     WHERE t.enrollment_id = $1 ORDER BY f.sort_order`, [enrollmentId]);
  // gross/net/paid: this year's own dues. balance: what is collected here (this year's own,
  // except any carried to next year, plus Last Year Balance).
  const t = dues.reduce((a, d) => {
    const bal = toPaise(d.balance);
    if (d.last_year) return { ...a, balance: a.balance + bal, lastYearBalance: a.lastYearBalance + bal };
    return {
      ...a,
      gross: a.gross + toPaise(d.gross_amount), concession: a.concession + toPaise(d.concession),
      net: a.net + toPaise(d.net_amount), paid: a.paid + toPaise(d.paid),
      balance: a.balance + (d.is_carried ? 0 : bal), carriedForward: a.carriedForward + (d.is_carried ? bal : 0),
    };
  }, { gross: 0, concession: 0, net: 0, paid: 0, balance: 0, lastYearBalance: 0, carriedForward: 0 });
  const totals = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, (v as number) / 100]));
  const lastYear = await previousYearBalance(db, enrollmentId);
  const carriedTo = await one(db, `
    SELECT ne.id AS enrollment_id, y.label AS session_name FROM fee_enrollments ne JOIN academic_years y ON y.id = ne.session_id
     WHERE ne.promoted_from_enrollment_id = $1 AND ne.last_year_balance_in = 'NEW'`, [enrollmentId]);
  return { student: info, totals, dues, concessions, receipts, transport, lastYear, carriedTo };
}

/**
 * Unpaid balance of the student's earlier academic years, for the Last Year Balance alert.
 * collectHere = true when it is collected in this year (promotion with "collect in new year").
 */
export async function previousYearBalance(db: Db, enrollmentId: number) {
  const rows = await many(db, `
    SELECT pe.id AS enrollment_id, py.label AS session_name, py.start_date,
           SUM(v.balance) AS balance, bool_or(v.collect_enrollment_id = $1) AS collect_here
      FROM fee_enrollments e JOIN academic_years y ON y.id = e.session_id
      JOIN fee_enrollments pe ON pe.student_id = e.student_id AND pe.id <> e.id
      JOIN academic_years py ON py.id = pe.session_id AND py.start_date < y.start_date
      JOIN v_due_status v ON v.enrollment_id = pe.id
     WHERE e.id = $1
     GROUP BY pe.id, py.label, py.start_date
    HAVING SUM(v.balance) > 0
     ORDER BY py.start_date`, [enrollmentId]);
  const total = rows.reduce((a, r) => a + toPaise(r.balance), 0) / 100;
  return {
    total,
    collectHere: rows.filter((r) => r.collect_here).reduce((a, r) => a + toPaise(r.balance), 0) / 100,
    years: rows.map((r) => ({ enrollmentId: Number(r.enrollment_id), sessionName: r.session_name, balance: Number(r.balance), collectHere: !!r.collect_here })),
  };
}

duesRouter.get('/ledger/:enrollmentId', h(async (req, res) => {
  const u = me(req);
  ok(res, await studentLedger(pool, u.schoolId, id.parse(req.params.enrollmentId)));
}));

/** Adds an ad-hoc charge (exam fee, ID card, excursion, damages, ...). */
duesRouter.post('/dues/manual', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ enrollmentId: id, headId: id, periodId: id.optional(), amount: z.number().positive().max(10_000_000),
    dueDate: z.string().regex(isoDate).optional(), remarks: z.string().trim().min(2).max(300) }).parse(req.body);
  await own(pool, 'enrollment', b.enrollmentId, u.schoolId); await own(pool, 'head', b.headId, u.schoolId); await own(pool, 'period', b.periodId, u.schoolId);
  const head = await one(pool, 'SELECT head_type FROM fee_heads WHERE id = $1', [b.headId]);
  if (['TRANSPORT', 'FINE'].includes(head.head_type)) throw badRequest('SYSTEM_HEAD', 'Manual charges are not allowed on this fee head');
  if (!b.periodId && !b.dueDate) throw badRequest('NEED_DATE', 'Choose a month or a due date');
  const row = await one(pool, `INSERT INTO student_fee_dues (enrollment_id, head_id, period_id, gross_amount, source, due_date, remarks)
                               VALUES ($1,$2,$3,$4,'MANUAL',$5,$6) RETURNING *`,
    [b.enrollmentId, b.headId, b.periodId ?? null, sqlAmt(toPaise(b.amount)), b.dueDate ?? null, b.remarks]);
  await audit(pool, u.schoolId, u.userId, 'DUE_MANUAL', 'student_fee_dues', row.id, b);
  ok(res, row, 201);
}));

/** Voids a manual charge that has no payments against it. */
duesRouter.post('/dues/:id/void', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req); const did = id.parse(req.params.id);
  await own(pool, 'due', did, u.schoolId);
  const b = z.object({ reason: z.string().trim().min(3) }).parse(req.body);
  await withTx(async (c) => {
    const en = await one(c, 'SELECT enrollment_id FROM student_fee_dues WHERE id = $1', [did]);
    await lockEnrollment(c, en.enrollment_id);
    const d = await one(c, `SELECT d.source, v.paid FROM student_fee_dues d JOIN v_due_status v ON v.due_id = d.id WHERE d.id = $1 AND NOT d.is_void`, [did]);
    if (!d) throw notFound('Fee due');
    if (!['MANUAL', 'BOUNCE'].includes(d.source)) throw badRequest('NOT_MANUAL', 'Structure and transport fees change only through the fee structure or a withdrawal');
    if (toPaise(d.paid) > 0) throw badRequest('HAS_PAYMENT', 'This charge has payments; cancel the receipt first');
    await c.query('UPDATE student_fee_dues SET is_void = TRUE WHERE id = $1', [did]);
    await audit(c, u.schoolId, u.userId, 'DUE_VOID', 'student_fee_dues', did, b);
  });
  ok(res, { voided: true });
}));

/**
 * Manual concession on selected heads/periods of one enrollment.
 * A concession never exceeds the outstanding balance of a due.
 */
duesRouter.post('/concessions', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req);
  const b = z.object({
    enrollmentId: id,
    headIds: z.array(id).optional(), periodIds: z.array(id).optional(), dueIds: z.array(id).optional(),
    concType: z.enum(['PERCENT', 'FLAT']), value: z.number().positive(),
    reason: z.string().trim().min(3).max(300),
  }).parse(req.body);
  await own(pool, 'enrollment', b.enrollmentId, u.schoolId);
  if (b.concType === 'PERCENT' && b.value > 100) throw badRequest('BAD_PERCENT', 'Percentage cannot be more than 100');
  if (!b.headIds?.length && !b.dueIds?.length) throw badRequest('NEED_TARGET', 'Select the fee heads or items for the concession');

  const out = await withTx(async (c) => {
    await lockEnrollment(c, b.enrollmentId);
    const dues = await many(c, `
      SELECT v.due_id, v.gross_amount, v.balance, v.head_code, v.period_code FROM v_due_status v
       WHERE v.enrollment_id = $1 AND v.head_type <> 'FINE'
         AND ($2::bigint[] IS NULL OR v.head_id = ANY($2)) AND ($3::bigint[] IS NULL OR v.period_id = ANY($3))
         AND ($4::bigint[] IS NULL OR v.due_id = ANY($4))
       ORDER BY v.period_sort, v.head_priority`, [b.enrollmentId, b.headIds?.length ? b.headIds : null, b.periodIds?.length ? b.periodIds : null, b.dueIds?.length ? b.dueIds : null]);
    if (!dues.length) throw badRequest('NO_DUES', 'No fees found for the selected heads and months');
    const applied: any[] = []; const skipped: any[] = [];
    for (const d of dues) {
      const want = b.concType === 'PERCENT' ? Math.round(toPaise(d.gross_amount) * b.value / 100) : toPaise(b.value);
      const amt = Math.min(want, toPaise(d.balance));
      if (amt <= 0) { skipped.push({ dueId: d.due_id, head: d.head_code, period: d.period_code, reason: 'Nothing outstanding' }); continue; }
      const r = await one(c, `INSERT INTO student_concessions (due_id, amount, source, reason, approved_by) VALUES ($1,$2,'MANUAL',$3,$4) RETURNING id`,
        [d.due_id, sqlAmt(amt), b.reason, u.userId]);
      applied.push({ concessionId: r.id, dueId: d.due_id, head: d.head_code, period: d.period_code, amount: amt / 100 });
    }
    await audit(c, u.schoolId, u.userId, 'CONCESSION_ADD', 'student_concessions', null, { ...b, applied: applied.length });
    return { applied, skipped, total: applied.reduce((a, x) => a + toPaise(x.amount), 0) / 100 };
  });
  ok(res, out, 201);
}));

duesRouter.delete('/concessions/:id', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req); const cid = id.parse(req.params.id);
  const row = await withTx(async (c) => {
    const r = await one(c, `
      UPDATE student_concessions sc SET is_active = FALSE
        FROM student_fee_dues d JOIN fee_enrollments e ON e.id = d.enrollment_id
       WHERE sc.id = $1 AND sc.due_id = d.id AND e.school_id = $2 AND sc.is_active AND sc.source = 'MANUAL'
       RETURNING sc.id, sc.amount, sc.due_id`, [cid, u.schoolId]);
    if (!r) throw notFound('Manual concession');
    await audit(c, u.schoolId, u.userId, 'CONCESSION_REMOVE', 'student_concessions', cid, r);
    return r;
  });
  ok(res, { removed: true, id: row.id });
}));
