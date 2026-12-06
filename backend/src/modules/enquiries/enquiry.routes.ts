import { Router, Response, NextFunction } from 'express';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { AuthenticatedRequest } from '../../types/auth.types';
import { EnquiryService, createEnquirySchema, updateStatusSchema } from './enquiry.service';

const router = Router();

router.use(authenticateToken, requireRole(['ADMIN']));

/** GET /enquiries?status=NEW&search=rahul — this school's admission enquiries, newest first. */
router.get('/', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const data = await EnquiryService.list(req.user!, {
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
    });
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

/** POST /enquiries — new admission enquiry from the front desk. */
router.post('/', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = createEnquirySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid enquiry', details: parsed.error.issues });
      return;
    }
    const data = await EnquiryService.create(req.user!, parsed.data);
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

/** PATCH /enquiries/:id/status — follow-up, visited, admitted or closed. */
router.patch('/:id/status', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ success: false, error: 'Invalid enquiry id' });
      return;
    }
    const parsed = updateStatusSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid status' });
      return;
    }
    const data = await EnquiryService.updateStatus(req.user!, id, parsed.data);
    if (!data) {
      res.status(404).json({ success: false, error: 'Enquiry not found' });
      return;
    }
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

export default router;
