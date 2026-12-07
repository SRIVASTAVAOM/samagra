/**
 * Student / parent endpoints used by the mobile app.
 * The response shapes match the earlier fee module so the app keeps working
 * without changes; the data now comes from the fee engine.
 */
import { Router } from 'express';
import { z } from 'zod';
import { feePool as pool, many, one, h, ok, AppError, notFound } from './fee.lib';
import { AuthenticatedRequest } from '../../types/auth.types';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { getReceipt } from './collection.engine';

export const studentFeeRouter = Router();
const asStudent = [authenticateToken, requireRole(['STUDENT'])];

function studentOf(req: AuthenticatedRequest) {
  const u = req.user;
  if (!u?.profileId) throw new AppError(404, 'PROFILE_NOT_FOUND', 'Student profile not found');
  return { studentId: u.profileId, schoolId: u.schoolId };
}

studentFeeRouter.get('/my-fees', ...asStudent, h(async (req, res) => {
  const s = studentOf(req);
  const rows = await many(pool, `
    SELECT v.due_id::text AS id,
           v.head_name || COALESCE(' - ' || p.name, '') AS fee_title,
           v.due_date::text AS due_date,
           v.net_amount::float AS amount,
           v.paid::float AS amount_paid,
           CASE WHEN v.balance <= 0 THEN 'PAID' WHEN v.paid > 0 THEN 'PARTIAL' ELSE 'PENDING' END AS status,
           d.created_at,
           v.head_id::text AS fee_head_id,
           v.period_id::text AS fee_cycle_id,
           0::float AS fine_amount,
           v.concession::float AS discount_amount,
           v.head_name, v.head_type, p.name AS cycle_name,
           y.label AS academic_year
      FROM v_due_status v JOIN student_fee_dues d ON d.id = v.due_id
      JOIN academic_years y ON y.id = v.session_id LEFT JOIN fee_periods p ON p.id = v.period_id
     WHERE v.student_id = $1 AND v.school_id = $2 AND v.net_amount > 0
     ORDER BY v.due_date NULLS LAST, v.period_sort NULLS LAST, v.head_priority`, [s.studentId, s.schoolId]);
  let totalDues = 0, totalPaid = 0;
  for (const f of rows) { totalDues += Number(f.amount); totalPaid += Number(f.amount_paid); }
  ok(res, {
    fees: rows,
    summary: {
      total_dues: Math.round(totalDues * 100) / 100,
      total_paid: Math.round(totalPaid * 100) / 100,
      total_outstanding: Math.max(0, Math.round((totalDues - totalPaid) * 100) / 100),
    },
  });
}));

studentFeeRouter.get('/my-receipts', ...asStudent, h(async (req, res) => {
  const s = studentOf(req);
  ok(res, await many(pool, `
    SELECT r.id::text AS id, r.receipt_code AS receipt_number, r.receipt_date::text AS payment_date,
           r.total_amount::float AS amount_paid,
           (SELECT string_agg(DISTINCT p.mode, ' + ') FROM receipt_payments p WHERE p.receipt_id = r.id) AS payment_mode,
           (SELECT string_agg(p.instrument_no, ', ') FROM receipt_payments p WHERE p.receipt_id = r.id AND p.instrument_no IS NOT NULL) AS transaction_reference,
           r.remarks,
           (SELECT string_agg(DISTINCT h.name, ', ') FROM receipt_items ri JOIN student_fee_dues d ON d.id = ri.due_id
              JOIN fee_heads h ON h.id = d.head_id WHERE ri.receipt_id = r.id) AS fee_title,
           r.created_at
      FROM receipts r JOIN fee_enrollments e ON e.id = r.enrollment_id
     WHERE e.student_id = $1 AND r.school_id = $2 AND r.status = 'ACTIVE'
     ORDER BY r.receipt_date DESC, r.receipt_no DESC`, [s.studentId, s.schoolId]));
}));

studentFeeRouter.get('/my-receipts/:id', ...asStudent, h(async (req, res) => {
  const s = studentOf(req);
  const receiptId = z.coerce.number().int().positive().parse(req.params.id);
  const receipt = await one<{ id: number }>(pool, `
    SELECT r.id
      FROM receipts r
      JOIN fee_enrollments e ON e.id = r.enrollment_id
     WHERE r.id = $1 AND r.school_id = $2 AND e.student_id = $3`,
    [receiptId, s.schoolId, s.studentId]);
  if (!receipt) throw notFound('Receipt');

  ok(res, await getReceipt(pool, s.schoolId, receipt.id));
}));
