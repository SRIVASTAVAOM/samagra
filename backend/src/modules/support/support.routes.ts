import { Router } from 'express';
import { SupportController } from './support.controller';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';

const router = Router();

router.use(authenticateToken);

// School Admin platform support tickets
router.post('/platform-tickets', requireRole(['ADMIN']), SupportController.createPlatformTicket);
router.get('/platform-tickets/my-school', requireRole(['ADMIN']), SupportController.getMySchoolPlatformTickets);
router.post('/platform-tickets/:id/feedback', requireRole(['ADMIN']), SupportController.submitPlatformTicketFeedback);

// Complaints endpoints
router.get('/complaints', requireRole(['STUDENT']), SupportController.getStudentComplaints);
router.post('/complaints', requireRole(['STUDENT']), SupportController.submitComplaint);

// Feedback endpoints
router.get('/feedback', requireRole(['STUDENT']), SupportController.getStudentFeedback);
router.post('/feedback', requireRole(['STUDENT']), SupportController.submitFeedback);

export default router;
