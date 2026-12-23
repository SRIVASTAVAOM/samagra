/**
 * Fee reports. Every report also supports ?format=csv.
 * Collection reports are filtered by receipt date; due reports by academic year.
 */
import { Router, Response } from 'express';
import { z } from 'zod';
import { feePool as pool, many, one, h, ok, me, own, today, isoDate, CLASS_ORDER } from './fee.lib';

export const reportsRouter = Router();
const uuid = z.string().uuid();
const date = z.string().regex(isoDate, 'Use YYYY-MM-DD').refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'Use a valid calendar date');
const rangeShape = z.object({
  from: date.default(() => today()),
  to: date.default(() => today()),
  format: z.enum(['json', 'csv']).default('json'),
});
const range = rangeShape.refine((q) => q.from <= q.to, {
  path: ['to'],
  message: 'End date must be on or after start date',
});
const receiptRegisterRange = rangeShape
  .extend({ includeCancelled: z.enum(['true', 'false']).default('false') })
  .refine((q) => q.from <= q.to, {
    path: ['to'],
    message: 'End date must be on or after start date',
  });
const chequeRange = rangeShape
  .extend({ status: z.enum(['PENDING', 'BOUNCED', 'CLEARED']).optional() })
  .refine((q) => q.from <= q.to, {
    path: ['to'],
    message: 'End date must be on or after start date',
  });
const yearQ = z.object({ sessionId: uuid, classId: uuid.optional(), format: z.enum(['json', 'csv']).default('json') });

function send(res: Response, rows: any[], format: string, name: string, extra?: object) {
  if (format !== 'csv') return ok(res, extra ? { ...extra, rows } : rows);
  const cols = rows.length ? Object.keys(rows[0]) : [];
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    // Guard against spreadsheet formula injection
    const safe = /^[=+\-@]/.test(s) && isNaN(Number(s)) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
  return res.send('﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\r\n'));
}

// 1. Daily collection — date-wise, mode-wise
reportsRouter.get('/reports/daily-collection', h(async (req, res) => {
  const u = me(req); const q = range.parse(req.query);
  const rows = await many(pool, `
    SELECT r.receipt_date AS date, count(DISTINCT r.id)::int AS receipts,
           COALESCE(SUM(p.amount) FILTER (WHERE p.mode = 'CASH'), 0)   AS cash,
           COALESCE(SUM(p.amount) FILTER (WHERE p.mode IN ('CHEQUE','DD')), 0) AS cheque_dd,
           COALESCE(SUM(p.amount) FILTER (WHERE p.mode IN ('UPI','CARD','NEFT')), 0) AS upi_card_neft,
           COALESCE(SUM(p.amount) FILTER (WHERE p.mode = 'ONLINE'), 0) AS online,
           SUM(p.amount) AS total
      FROM receipts r JOIN receipt_payments p ON p.receipt_id = r.id
     WHERE r.school_id = $1 AND r.status = 'ACTIVE' AND r.receipt_date BETWEEN $2 AND $3
     GROUP BY r.receipt_date ORDER BY r.receipt_date`, [u.schoolId, q.from, q.to]);
  const total = await one(pool, `SELECT COALESCE(SUM(total_amount),0) AS total, COALESCE(SUM(fine_amount),0) AS fine, count(*)::int AS receipts
                                  FROM receipts WHERE school_id = $1 AND status = 'ACTIVE' AND receipt_date BETWEEN $2 AND $3`, [u.schoolId, q.from, q.to]);
  send(res, rows, q.format, 'daily-collection', { from: q.from, to: q.to, grandTotal: total });
}));

// 2. Receipt register — one row per receipt
reportsRouter.get('/reports/receipt-register', h(async (req, res) => {
  const u = me(req); const q = receiptRegisterRange.parse(req.query);
  const rows = await many(pool, `
    SELECT r.receipt_code, r.receipt_date, st.adm_no, st.name AS student_name, c.name AS class, s.name AS section,
           r.total_amount, r.fine_amount, r.status, r.channel,
           (SELECT string_agg(p.mode, '+' ORDER BY p.id) FROM receipt_payments p WHERE p.receipt_id = r.id) AS mode,
           (SELECT string_agg(p.instrument_no, ', ' ORDER BY p.id) FROM receipt_payments p WHERE p.receipt_id = r.id AND p.instrument_no IS NOT NULL) AS instrument_no,
           (SELECT string_agg(DISTINCT p2.code, ',') FROM receipt_items ri JOIN student_fee_dues d ON d.id = ri.due_id
              JOIN fee_periods p2 ON p2.id = d.period_id WHERE ri.receipt_id = r.id) AS months,
           us.full_name AS collected_by, r.cancel_reason
      FROM receipts r JOIN fee_enrollments e ON e.id = r.enrollment_id JOIN v_fee_students st ON st.id = e.student_id
      JOIN classes c ON c.id = e.class_id LEFT JOIN sections s ON s.id = e.section_id LEFT JOIN v_fee_users us ON us.id = r.collected_by
     WHERE r.school_id = $1 AND r.receipt_date BETWEEN $2 AND $3 AND ($4 OR r.status = 'ACTIVE')
     ORDER BY r.receipt_date, r.receipt_no`, [u.schoolId, q.from, q.to, q.includeCancelled === 'true']);
  send(res, rows, q.format, 'receipt-register');
}));

// 3. Head-wise collection
reportsRouter.get('/reports/head-wise', h(async (req, res) => {
  const u = me(req); const q = range.parse(req.query);
  const rows = await many(pool, `
    SELECT h.code AS head_code, h.name AS head_name, SUM(ri.amount) AS collected, count(DISTINCT r.id)::int AS receipts
      FROM receipts r JOIN receipt_items ri ON ri.receipt_id = r.id JOIN student_fee_dues d ON d.id = ri.due_id
      JOIN fee_heads h ON h.id = d.head_id
     WHERE r.school_id = $1 AND r.status = 'ACTIVE' AND r.receipt_date BETWEEN $2 AND $3
     GROUP BY h.id, h.code, h.name, h.priority ORDER BY h.priority`, [u.schoolId, q.from, q.to]);
  send(res, rows, q.format, 'head-wise-collection');
}));

// 4. Class-wise summary (academic year)
reportsRouter.get('/reports/class-summary', h(async (req, res) => {
  const u = me(req); const q = yearQ.parse(req.query);
  await own(pool, 'session', q.sessionId, u.schoolId);
  const rows = await many(pool, `
    SELECT c.name AS class, count(DISTINCT b.enrollment_id)::int AS students,
           SUM(b.gross) AS gross, SUM(b.concession) AS concession, SUM(b.net) AS net, SUM(b.paid) AS paid, SUM(b.balance) AS balance,
           ROUND(100 * SUM(b.paid) / NULLIF(SUM(b.net), 0), 1) AS paid_percent
      FROM v_student_balance b JOIN classes c ON c.id = b.class_id
     WHERE b.school_id = $1 AND b.session_id = $2
     GROUP BY c.id, c.name ORDER BY ${CLASS_ORDER}`, [u.schoolId, q.sessionId]);
  send(res, rows, q.format, 'class-summary');
}));

// 5. Student-wise paid/unpaid (annual)
reportsRouter.get('/reports/student-summary', h(async (req, res) => {
  const u = me(req); const q = yearQ.parse(req.query);
  await own(pool, 'session', q.sessionId, u.schoolId);
  const rows = await many(pool, `
    SELECT st.adm_no, st.name, st.father_name, c.name AS class, s.name AS section, cat.name AS category, e.exit_status,
           b.gross, b.concession, b.net, b.paid, b.last_year_balance, b.balance, b.carried_forward
      FROM v_student_balance b JOIN fee_enrollments e ON e.id = b.enrollment_id JOIN v_fee_students st ON st.id = b.student_id
      JOIN classes c ON c.id = b.class_id LEFT JOIN sections s ON s.id = e.section_id LEFT JOIN fee_categories cat ON cat.id = e.fee_category_id
     WHERE b.school_id = $1 AND b.session_id = $2 AND ($3::uuid IS NULL OR b.class_id = $3)
     ORDER BY ${CLASS_ORDER}, s.name, st.name`, [u.schoolId, q.sessionId, q.classId ?? null]);
  send(res, rows, q.format, 'student-summary');
}));

// 6. Defaulters — unpaid amounts due on or before asOfDate
reportsRouter.get('/reports/defaulters', h(async (req, res) => {
  const u = me(req);
  const q = yearQ.extend({ asOfDate: date.default(() => today()), minBalance: z.coerce.number().min(0).default(1) }).parse(req.query);
  await own(pool, 'session', q.sessionId, u.schoolId);
  const rows = await many(pool, `
    SELECT e.id AS enrollment_id, st.adm_no, st.name, st.father_name, st.phone, c.name AS class, s.name AS section,
           SUM(v.balance) AS overdue,
           string_agg(DISTINCT v.period_code, ',') FILTER (WHERE v.balance > 0) AS pending_months,
           MIN(v.due_date) FILTER (WHERE v.balance > 0) AS oldest_due
      FROM v_due_status v JOIN v_fee_students st ON st.id = v.student_id JOIN fee_enrollments e ON e.id = v.collect_enrollment_id
      JOIN classes c ON c.id = v.collect_class_id LEFT JOIN sections s ON s.id = e.section_id
     WHERE v.school_id = $1 AND v.collect_session_id = $2 AND ($3::uuid IS NULL OR v.collect_class_id = $3) AND v.due_date <= $4
     GROUP BY e.id, st.adm_no, st.name, st.father_name, st.phone, c.id, c.name, s.name
    HAVING SUM(v.balance) >= $5
     ORDER BY ${CLASS_ORDER}, s.name, overdue DESC`, [u.schoolId, q.sessionId, q.classId ?? null, q.asOfDate, q.minBalance]);
  send(res, rows, q.format, 'defaulters');
}));

// 7. Head x month matrix (annual reconciliation)
reportsRouter.get('/reports/head-period', h(async (req, res) => {
  const u = me(req); const q = yearQ.parse(req.query);
  await own(pool, 'session', q.sessionId, u.schoolId);
  const rows = await many(pool, `
    SELECT v.head_name, COALESCE(v.period_code, '-') AS month, SUM(v.gross_amount) AS gross, SUM(v.concession) AS concession,
           SUM(v.net_amount) AS net, SUM(v.paid) AS paid, SUM(v.balance) AS balance
      FROM v_due_status v
     WHERE v.school_id = $1 AND v.session_id = $2 AND ($3::uuid IS NULL OR v.class_id = $3)
     GROUP BY v.head_name, v.head_priority, v.period_code, v.period_sort
     ORDER BY v.period_sort NULLS LAST, v.head_priority`, [u.schoolId, q.sessionId, q.classId ?? null]);
  send(res, rows, q.format, 'head-month');
}));

// 8. Concession report
reportsRouter.get('/reports/concessions', h(async (req, res) => {
  const u = me(req); const q = yearQ.parse(req.query);
  await own(pool, 'session', q.sessionId, u.schoolId);
  const rows = await many(pool, `
    SELECT st.adm_no, st.name, c.name AS class, h.name AS head, p.code AS month, sc.source, sc.amount, sc.reason,
           us.full_name AS approved_by, sc.created_at::date AS given_on
      FROM student_concessions sc JOIN student_fee_dues d ON d.id = sc.due_id AND NOT d.is_void
      JOIN fee_enrollments e ON e.id = d.enrollment_id JOIN v_fee_students st ON st.id = e.student_id
      JOIN classes c ON c.id = e.class_id JOIN fee_heads h ON h.id = d.head_id LEFT JOIN fee_periods p ON p.id = d.period_id
      LEFT JOIN v_fee_users us ON us.id = sc.approved_by
     WHERE e.school_id = $1 AND e.session_id = $2 AND sc.is_active AND ($3::uuid IS NULL OR e.class_id = $3)
     ORDER BY ${CLASS_ORDER}, st.name, p.sort_order, h.priority`, [u.schoolId, q.sessionId, q.classId ?? null]);
  send(res, rows, q.format, 'concessions');
}));

// 9. Cheques — pending / returned / cleared
reportsRouter.get('/reports/cheques', h(async (req, res) => {
  const u = me(req);
  const q = chequeRange.parse(req.query);
  const rows = await many(pool, `
    SELECT p.id AS payment_id, p.mode, p.instrument_no, p.instrument_date, b.name AS bank, p.amount, p.status,
           p.cleared_date, p.bounce_date, p.bounce_reason, r.receipt_code, r.receipt_date, st.adm_no, st.name AS student_name
      FROM receipt_payments p JOIN receipts r ON r.id = p.receipt_id LEFT JOIN banks b ON b.id = p.bank_id
      JOIN fee_enrollments e ON e.id = r.enrollment_id JOIN v_fee_students st ON st.id = e.student_id
     WHERE r.school_id = $1 AND p.mode IN ('CHEQUE','DD') AND r.receipt_date BETWEEN $2 AND $3
       AND ($4::text IS NULL OR p.status = $4) AND r.status <> 'CANCELLED'
     ORDER BY r.receipt_date, p.id`, [u.schoolId, q.from, q.to, q.status ?? null]);
  send(res, rows, q.format, 'cheques');
}));

// 10. Cancelled receipts
reportsRouter.get('/reports/cancelled', h(async (req, res) => {
  const u = me(req); const q = range.parse(req.query);
  const rows = await many(pool, `
    SELECT r.receipt_code, r.receipt_date, st.adm_no, st.name AS student_name, r.total_amount, r.cancelled_at,
           cu.full_name AS cancelled_by, r.cancel_reason, col.full_name AS collected_by
      FROM receipts r JOIN fee_enrollments e ON e.id = r.enrollment_id JOIN v_fee_students st ON st.id = e.student_id
      LEFT JOIN v_fee_users cu ON cu.id = r.cancelled_by LEFT JOIN v_fee_users col ON col.id = r.collected_by
     WHERE r.school_id = $1 AND r.status = 'CANCELLED' AND r.receipt_date BETWEEN $2 AND $3 ORDER BY r.cancelled_at`, [u.schoolId, q.from, q.to]);
  send(res, rows, q.format, 'cancelled-receipts');
}));

// 11. Transport — students by route and stop with transport dues
reportsRouter.get('/reports/transport', h(async (req, res) => {
  const u = me(req); const q = yearQ.parse(req.query);
  await own(pool, 'session', q.sessionId, u.schoolId);
  const rows = await many(pool, `
    SELECT b.bus_no, r.name AS route, ts.name AS stop, ts.monthly_fare, st.adm_no, st.name, c.name AS class,
           fp.code AS from_month, tp.code AS to_month,
           (SELECT COALESCE(SUM(v.net_amount),0) FROM v_due_status v WHERE v.enrollment_id = e.id AND v.head_type = 'TRANSPORT') AS transport_due,
           (SELECT COALESCE(SUM(v.paid),0) FROM v_due_status v WHERE v.enrollment_id = e.id AND v.head_type = 'TRANSPORT') AS transport_paid
      FROM student_transport t JOIN fee_enrollments e ON e.id = t.enrollment_id JOIN v_fee_students st ON st.id = e.student_id
      JOIN classes c ON c.id = e.class_id JOIN transport_stops ts ON ts.id = t.stop_id JOIN transport_routes r ON r.id = ts.route_id
      LEFT JOIN buses b ON b.id = r.bus_id JOIN fee_periods fp ON fp.id = t.from_period_id LEFT JOIN fee_periods tp ON tp.id = t.to_period_id
     WHERE e.school_id = $1 AND e.session_id = $2
     ORDER BY b.bus_no, r.name, ts.name, st.name`, [u.schoolId, q.sessionId]);
  send(res, rows, q.format, 'transport');
}));

// 12. Data checks — every list should be empty
reportsRouter.get('/reports/health', h(async (req, res) => {
  const u = me(req); const q = z.object({ sessionId: uuid }).parse(req.query);
  await own(pool, 'session', q.sessionId, u.schoolId);
  const p = [u.schoolId, q.sessionId];
  ok(res, {
    overpaidDues: await many(pool, `SELECT due_id, student_id, head_code, period_code, net_amount, paid FROM v_due_status
                                    WHERE school_id = $1 AND session_id = $2 AND paid > net_amount`, p),
    receiptTotalMismatch: await many(pool, `
      SELECT r.id, r.receipt_code, r.total_amount,
             (SELECT COALESCE(SUM(amount),0) FROM receipt_items WHERE receipt_id = r.id) AS items_sum,
             (SELECT COALESCE(SUM(amount),0) FROM receipt_payments WHERE receipt_id = r.id) AS payments_sum
        FROM receipts r WHERE r.school_id = $1 AND r.session_id = $2
         AND (r.total_amount <> (SELECT COALESCE(SUM(amount),0) FROM receipt_items WHERE receipt_id = r.id)
           OR r.total_amount <> (SELECT COALESCE(SUM(amount),0) FROM receipt_payments WHERE receipt_id = r.id))`, p),
    receiptNumberGaps: await many(pool, `
      SELECT g AS missing_no FROM generate_series(1, (SELECT COALESCE(MAX(receipt_no),0) FROM receipts WHERE school_id = $1 AND session_id = $2)) g
       WHERE NOT EXISTS (SELECT 1 FROM receipts WHERE school_id = $1 AND session_id = $2 AND receipt_no = g)`, p),
    overRefunded: await many(pool, `SELECT due_id, head_code, paid, refunded FROM v_due_status WHERE school_id = $1 AND session_id = $2 AND refunded > paid`, p),
    studentsWithoutDues: await many(pool, `
      SELECT st.adm_no, st.name FROM fee_enrollments e JOIN v_fee_students st ON st.id = e.student_id
       WHERE e.school_id = $1 AND e.session_id = $2 AND e.exit_status IS NULL
         AND NOT EXISTS (SELECT 1 FROM student_fee_dues d WHERE d.enrollment_id = e.id AND NOT d.is_void)`, p),
    studentsNotEnrolled: await many(pool, `
      SELECT st.adm_no, st.name FROM v_fee_students st
       WHERE st.school_id = $1 AND st.is_active AND st.current_class_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM fee_enrollments e WHERE e.student_id = st.id AND e.session_id = $2)
         AND NOT EXISTS (SELECT 1 FROM fee_enrollments ex WHERE ex.student_id = st.id AND ex.school_id = $1 AND ex.exit_status = 'PASSED_OUT')
         AND $2::uuid IS NOT NULL`, p),
  });
}));

// Fee dashboard summary
reportsRouter.get('/reports/dashboard', h(async (req, res) => {
  const u = me(req); const sid = uuid.parse(req.query.sessionId);
  await own(pool, 'session', sid, u.schoolId);
  const t = today();
  ok(res, {
    today: await one(pool, `SELECT COALESCE(SUM(total_amount),0) AS amount, count(*)::int AS receipts FROM receipts WHERE school_id = $1 AND status = 'ACTIVE' AND receipt_date = $2`, [u.schoolId, t]),
    month: await one(pool, `SELECT COALESCE(SUM(total_amount),0) AS amount, count(*)::int AS receipts FROM receipts
                            WHERE school_id = $1 AND status = 'ACTIVE' AND date_trunc('month', receipt_date) = date_trunc('month', $2::date)`, [u.schoolId, t]),
    session: await one(pool, `SELECT COALESCE(SUM(net),0) AS net, COALESCE(SUM(paid),0) AS paid, COALESCE(SUM(balance),0) AS balance, count(*)::int AS students
                              FROM v_student_balance WHERE school_id = $1 AND session_id = $2`, [u.schoolId, sid]),
    overdue: await one(pool, `SELECT COALESCE(SUM(balance),0) AS amount, count(DISTINCT student_id)::int AS students FROM v_due_status
                              WHERE school_id = $1 AND collect_session_id = $2 AND due_date <= $3 AND balance > 0`, [u.schoolId, sid, t]),
    pendingCheques: await one(pool, `SELECT count(*)::int AS n, COALESCE(SUM(p.amount),0) AS amount FROM receipt_payments p JOIN receipts r ON r.id = p.receipt_id
                                     WHERE r.school_id = $1 AND r.status = 'ACTIVE' AND p.status = 'PENDING'`, [u.schoolId]),
    onlineReview: await one(pool, `SELECT count(*)::int AS n FROM payment_orders WHERE school_id = $1 AND status = 'REVIEW'`, [u.schoolId]),
  });
}));
