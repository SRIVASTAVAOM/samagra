/**
 * Flat public photo gallery for a school's website: GET /api/v1/public/gallery/:schoolCode
 *
 * No login required. Returns only photos marked "Show on website" (on_website = TRUE)
 * when the school is ACTIVE and has the "activities" module enabled.
 * Private fields (public_id, uploaded_by) are never exposed.
 */
import { Router } from 'express';
import cors from 'cors';
import { feeErrorHandler, feePool as pool, h, many, notFound, ok, one } from '../fees/fee.lib';
import { isModuleEnabled, normalizeEnabledModules } from '../../config/modules.registry';

const MAX_PHOTOS = 120;
const router = Router();
router.use(cors({ origin: '*', credentials: false, methods: ['GET'] }));

router.get('/:schoolCode', h(async (req, res) => {
  const code = String(req.params.schoolCode).toUpperCase();
  if (!/^[A-Z0-9_-]{2,30}$/.test(code)) throw notFound('School');

  const school = await one<{ id: string; enabled_modules: Record<string, unknown> | null }>(
    pool,
    "SELECT id, enabled_modules FROM schools WHERE UPPER(code) = $1 AND COALESCE(status, 'ACTIVE') = 'ACTIVE' LIMIT 1",
    [code]
  );
  if (!school || !isModuleEnabled(normalizeEnabledModules(school.enabled_modules), 'activities')) {
    throw notFound('School');
  }

  const rows = await many(
    pool,
    `SELECT p.id, p.url, p.caption, a.name AS activity_name, a.start_date
       FROM activity_photos p
       JOIN school_activities a ON a.id = p.activity_id
      WHERE a.school_id = $1 AND p.on_website = TRUE
      ORDER BY a.start_date DESC, p.id DESC
      LIMIT ${MAX_PHOTOS}`,
    [school.id]
  );

  res.setHeader('Cache-Control', 'public, max-age=60');
  ok(res, rows);
}));

router.use(feeErrorHandler);
export default router;
