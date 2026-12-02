import { Router, Response, NextFunction } from 'express';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { AuthenticatedRequest } from '../../types/auth.types';
import { VisitorService, createVisitorSchema } from './visitor.service';

const router = Router();

router.use(authenticateToken, requireRole(['ADMIN']));

/** GET /visitors?date=YYYY-MM-DD&search=&inside=1 — visits of one day (default today, IST). */
router.get('/', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const data = await VisitorService.list(req.user!, {
      date: typeof req.query.date === 'string' ? req.query.date : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      inside: req.query.inside === '1',
    });
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

/** POST /visitors — check a visitor in. Photo is optional. */
router.post('/', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = createVisitorSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid visitor entry', details: parsed.error.issues });
      return;
    }
    const data = await VisitorService.create(req.user!, parsed.data);
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

/** PATCH /visitors/:id/checkout — mark the visitor as gone. */
router.patch('/:id/checkout', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ success: false, error: 'Invalid visitor id' });
      return;
    }
    const data = await VisitorService.checkOut(req.user!, id);
    if (!data) {
      res.status(404).json({ success: false, error: 'Visitor not found or already checked out' });
      return;
    }
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

export default router;
