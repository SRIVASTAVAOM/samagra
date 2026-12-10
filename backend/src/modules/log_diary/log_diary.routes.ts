import { Router } from 'express';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { schoolModuleGuard } from '../admin_users/access.guard';
import { LogDiaryController } from './log_diary.controller';

const router = Router();

router.use(authenticateToken);
router.use(schoolModuleGuard);

router.get(
  '/',
  requireRole(['ADMIN', 'SUPER_ADMIN', 'TEACHER', 'STUDENT']),
  LogDiaryController.list
);
router.get(
  '/summary',
  requireRole(['ADMIN', 'SUPER_ADMIN', 'TEACHER']),
  LogDiaryController.summary
);
router.post(
  '/',
  requireRole(['ADMIN', 'SUPER_ADMIN', 'TEACHER']),
  LogDiaryController.create
);
router.put(
  '/:id',
  requireRole(['ADMIN', 'SUPER_ADMIN', 'TEACHER']),
  LogDiaryController.update
);
router.patch(
  '/:id',
  requireRole(['ADMIN', 'SUPER_ADMIN', 'TEACHER']),
  LogDiaryController.update
);
router.delete(
  '/:id',
  requireRole(['ADMIN', 'SUPER_ADMIN', 'TEACHER']),
  LogDiaryController.remove
);

export default router;
