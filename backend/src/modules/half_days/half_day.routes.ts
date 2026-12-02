import { Router, Response, NextFunction } from 'express';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { AuthenticatedRequest } from '../../types/auth.types';
import { HalfDayService, createHalfDaySchema } from './half_day.service';

const router = Router();

router.use(authenticateToken, requireRole(['ADMIN']));

/** GET /half-days?date=YYYY-MM-DD&type=STUDENT|STAFF&search= — gate passes of one day (default today, IST). */
router.get('/', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const data = await HalfDayService.list(req.user!, {
      date: typeof req.query.date === 'string' ? req.query.date : undefined,
      type: typeof req.query.type === 'string' ? req.query.type : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
    });
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

/** POST /half-days — record a half day and issue its gate pass. */
router.post('/', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = createHalfDaySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid half day entry', details: parsed.error.issues });
      return;
    }
    const data = await HalfDayService.create(req.user!, parsed.data);
    res.status(201).json({ success: true, data });
  } catch (error: any) {
    if (error?.statusCode === 404) {
      res.status(404).json({ success: false, error: error.message });
      return;
    }
    next(error);
  }
});

export default router;
