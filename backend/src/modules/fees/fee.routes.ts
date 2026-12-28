/**
 * Fee module routes, mounted at /api/v1/fees.
 *
 *   Student app      GET  /my-fees, /my-receipts                   (STUDENT)
 *   Parents          /public/orders/...                            (pay-link token, no login)
 *   School office    setup, students, dues, counter, online, reminders, reports, promotion, sessions (ADMIN)
 *
 * The Razorpay webhook needs the raw request body and is mounted separately
 * in app.ts, before the JSON parser (see feeWebhookRouter).
 */
import { Router } from 'express';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { feeErrorHandler } from './fee.lib';
import { studentFeeRouter } from './student.routes';
import { mastersRouter } from './masters.routes';
import { enrollmentRouter } from './enrollment.routes';
import { duesRouter } from './dues.routes';
import { collectionRouter } from './collection.routes';
import { onlineRouter, publicPayRouter, webhookRouter } from './online.routes';
import { remindersRouter } from './reminders.routes';
import { reportsRouter } from './reports.routes';
import { promotionRouter } from './promotion.routes';
import { sessionsRouter } from './sessions.routes';
import { feeDetailsUploadRouter } from './fee_details_upload.routes';
import { paymentUploadRouter } from './payment_upload.routes';

const router = Router();

router.use(publicPayRouter);

router.use(studentFeeRouter);

const office = Router();
office.use(authenticateToken, requireRole(['ADMIN']));
office.use(mastersRouter, enrollmentRouter, duesRouter, collectionRouter, onlineRouter, remindersRouter, reportsRouter, promotionRouter, sessionsRouter, feeDetailsUploadRouter, paymentUploadRouter);
router.use(office);

router.use(feeErrorHandler);

export const feeWebhookRouter = Router();
feeWebhookRouter.use(webhookRouter);
feeWebhookRouter.use(feeErrorHandler);

export default router;
