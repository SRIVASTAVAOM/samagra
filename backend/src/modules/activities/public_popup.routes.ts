/**
 * Public website popup banner for a school: GET /api/v1/public/popup/:schoolCode
 *
 * No login required. Returns 200 { success: true, data: null } when the school
 * does not exist, is inactive, has the "activities" module disabled, or when
 * the popup is missing, disabled, or expired (IST end date).
 * Never exposes image_public_id or internal DB identifiers.
 */
import { Router } from 'express';
import cors from 'cors';
import { feeErrorHandler, feePool as pool, h, notFound, ok, one } from '../fees/fee.lib';
import { isModuleEnabled, normalizeEnabledModules } from '../../config/modules.registry';
import { isPopupExpired, toPublicPopup } from './popup.helpers';

const router = Router();
router.use(cors({ origin: '*', credentials: false, methods: ['GET'] }));

router.get('/:schoolCode', h(async (req, res) => {
  const code = String(req.params.schoolCode).toUpperCase();
  if (!/^[A-Z0-9_-]{2,30}$/.test(code)) throw notFound('School');

  res.setHeader('Cache-Control', 'public, max-age=60');

  const school = await one<{
    popup_config: Record<string, unknown> | null;
    enabled_modules: Record<string, unknown> | null;
  }>(
    pool,
    "SELECT popup_config, enabled_modules FROM schools WHERE UPPER(code) = $1 AND COALESCE(status, 'ACTIVE') = 'ACTIVE' LIMIT 1",
    [code]
  );

  if (!school || !isModuleEnabled(normalizeEnabledModules(school.enabled_modules), 'activities')) {
    ok(res, null);
    return;
  }

  const cfg = school.popup_config;
  if (!cfg || typeof cfg !== 'object' || cfg.enabled !== true) {
    ok(res, null);
    return;
  }

  const expiresAt = typeof cfg.expires_at === 'string' ? cfg.expires_at : null;
  if (isPopupExpired(expiresAt)) {
    ok(res, null);
    return;
  }

  ok(res, toPublicPopup(cfg));
}));

router.use(feeErrorHandler);
export default router;
