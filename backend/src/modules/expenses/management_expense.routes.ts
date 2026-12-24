/**
 * Daily Expense for the Management login, web and app (/api/v1/management-expenses). View only.
 *
 *   GET  /today            today's total and heads, and whether the evening popup is due
 *   POST /popup-seen       the popup was shown: not again today, on web or app
 *   GET  /?from&to&headId  ledger: totals by head and by day, with the entries
 */
import { Router } from 'express';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { feeErrorHandler, feePool as pool, h, ok, one, today } from '../fees/fee.lib';
import { hourNow, popupDue, rangeQuery, rowsBetween, summarize, userOf } from './expense.lib';

const router = Router();
router.use(authenticateToken, requireRole(['MANAGEMENT']));

router.get('/today', h(async (req, res) => {
  const u = userOf(req), date = today();
  const [rows, seen] = await Promise.all([
    rowsBetween(pool, u.schoolId, date, date),
    one(pool, 'SELECT 1 AS seen FROM expense_popup_seen WHERE user_id = $1 AND seen_date = $2', [u.userId, date]),
  ]);
  const s = summarize(rows);
  ok(res, { date, total: s.total, count: s.count, heads: s.heads, popup: popupDue(hourNow(), s.total, !!seen) });
}));

router.post('/popup-seen', h(async (req, res) => {
  await pool.query('INSERT INTO expense_popup_seen (user_id, seen_date) VALUES ($1, $2) ON CONFLICT DO NOTHING', [userOf(req).userId, today()]);
  ok(res, { seen: true });
}));

router.get('/', h(async (req, res) => {
  const u = userOf(req), q = rangeQuery.parse(req.query);
  const rows = (await rowsBetween(pool, u.schoolId, q.from, q.to, q.headId)).filter((r) => !r.is_cancelled);
  ok(res, { from: q.from, to: q.to, ...summarize(rows), rows });
}));

router.use(feeErrorHandler);
export default router;
