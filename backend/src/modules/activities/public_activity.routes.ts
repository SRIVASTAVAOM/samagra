/**
 * Activity photos for a school's public website: GET /api/v1/public/activities/:schoolCode
 *
 * No login, so it returns only the photos an admin ticked with "Show on website", and only when the
 * school has the module. Everything else about the activity (classes, uploader) stays private.
 * Any website may read it, because the same photos are already public on the school's site.
 */
import { Router } from 'express';
import cors from 'cors';
import { feeErrorHandler, feePool as pool, h, many, notFound, ok, one } from '../fees/fee.lib';
import { isModuleEnabled, normalizeEnabledModules } from '../../config/modules.registry';

const MAX_ACTIVITIES = 60;
const router = Router();
router.use(cors({ origin: '*', credentials: false, methods: ['GET'] }));

router.get('/:schoolCode', h(async (req, res) => {
  const code = String(req.params.schoolCode).toUpperCase();
  if (!/^[A-Z0-9_-]{2,30}$/.test(code)) throw notFound('School');
  const school = await one<{ id: string; enabled_modules: Record<string, unknown> | null }>(pool,
    "SELECT id, enabled_modules FROM schools WHERE UPPER(code) = $1 AND COALESCE(status, 'ACTIVE') = 'ACTIVE' LIMIT 1", [code]);
  if (!school || !isModuleEnabled(normalizeEnabledModules(school.enabled_modules), 'activities')) throw notFound('School');
  const rows = await many(pool, `
    SELECT a.id, a.name, a.start_date, a.end_date,
           json_agg(json_build_object('url', p.url, 'caption', p.caption) ORDER BY p.id) AS photos
      FROM school_activities a JOIN activity_photos p ON p.activity_id = a.id AND p.on_website
     WHERE a.school_id = $1
     GROUP BY a.id ORDER BY a.start_date DESC, a.id DESC LIMIT ${MAX_ACTIVITIES}`, [school.id]);
  res.setHeader('Cache-Control', 'public, max-age=60');
  ok(res, rows);
}));

router.use(feeErrorHandler);
export default router;
