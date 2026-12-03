/**
 * Student Reports (read-only), mounted at /api/v1/student-reports.
 *   GET /                 report catalogue with filters and choosable columns
 *   GET /:id?...filters   JSON; &format=xlsx or &format=pdf for a file
 */
import { Router } from 'express';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { feePool as pool, h, ok, me, one, notFound, feeErrorHandler, today } from '../fees/fee.lib';
import { REPORTS, REPORT_MAP } from './report.defs';
import { STUDENT_COLUMNS, CHECKABLE } from './report.base';
import { toExcel, toPdf } from './report.export';

const router = Router();
router.use(authenticateToken, requireRole(['ADMIN']) as any);

router.get('/', h(async (req, res) => {
  me(req);
  ok(res, {
    reports: REPORTS.map(({ id, group, name, description, filters }) => ({ id, group, name, description, filters })),
    columns: { columns: STUDENT_COLUMNS.map(({ key, label, group }) => ({ key, label, group })), fields: Object.entries(CHECKABLE).map(([key, label]) => ({ key, label, group: 'Details' })) },
  });
}));

router.get('/:id', h(async (req, res) => {
  const u = me(req);
  const def = REPORT_MAP.get(String(req.params.id));
  if (!def) throw notFound('Report');
  const p: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.query)) if (typeof v === 'string') p[k] = v.slice(0, 2000);
  const result = await def.run({ db: pool, schoolId: u.schoolId, p });
  const format = p.format;
  if (format === 'xlsx' || format === 'pdf') {
    const school = await one(pool, 'SELECT name FROM schools WHERE id = $1', [u.schoolId]);
    const t = today();
    const name = `${result.title} ${t}`.replace(/[^A-Za-z0-9 _-]/g, '').replace(/\s+/g, ' ').trim();
    if (format === 'xlsx') {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
      res.send(await toExcel(result, school?.name ?? 'School'));
    } else {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${p.download === '1' ? 'attachment' : 'inline'}; filename="${name}.pdf"`);
      res.send(await toPdf(result, school?.name ?? 'School', t.split('-').reverse().join('-')));
    }
    return;
  }
  ok(res, result);
}));

router.use(feeErrorHandler);
export default router;
