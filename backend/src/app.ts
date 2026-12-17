import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import authRoutes from './modules/auth/auth.routes';
import academicsRoutes from './modules/academics/academics.routes';
import profileRoutes from './modules/profiles/profile.routes';
import attendanceRoutes from './modules/attendance/attendance.routes';
import leavesRoutes from './modules/leaves/leaves.routes';
import curriculumRoutes from './modules/curriculum/curriculum.routes';
import homeworkRoutes from './modules/homework/homework.routes';
import logDiaryRoutes from './modules/log_diary/log_diary.routes';
import materialsRoutes from './modules/materials/materials.routes';
import testRbacRoutes from './modules/test_rbac/test_rbac.routes';
import noticeRoutes from './modules/notices/notice.routes';
import feeRoutes, { feeWebhookRouter } from './modules/fees/fee.routes';
import supportRoutes from './modules/support/support.routes';
import scheduleRoutes from './modules/schedule/schedule.routes';
import adminRoutes from './modules/admin/admin.routes';
import superAdminRoutes from './modules/super_admin/super_admin.routes';
import enquiryRoutes from './modules/enquiries/enquiry.routes';
import visitorRoutes from './modules/visitors/visitor.routes';
import halfDayRoutes from './modules/half_days/half_day.routes';
import hrmRoutes from './modules/hrm/hrm.routes';
import admissionRoutes from './modules/admissions/admission.routes';
import documentRoutes from './modules/documents/doc.routes';
import studentReportRoutes from './modules/student_reports/report.routes';
import examSetupRoutes from './modules/exam_setup/setup.routes';
import adminUserRoutes from './modules/admin_users/users.routes';
import classMasterRoutes from './modules/class_master/class.routes';
import marksRoutes from './modules/marks_entry/marks.routes';
import { env } from './config/env.config';
import { sendErrorResponse } from './utils/errorResponse';
import { apiRateLimiter } from './middlewares/rateLimit.middleware';
import { menuAccessGuard, schoolModuleGuard } from './modules/admin_users/access.guard';

const app = express();
const trustProxyHops = /^\d+$/.test(env.TRUST_PROXY) ? Number(env.TRUST_PROXY) : 1;
app.set('trust proxy', trustProxyHops);

// Security and utility middlewares
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
const EXTRA_CORS_ORIGINS = new Set(
  (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
);

const ALLOWED_EXACT_ORIGINS = new Set([
  'https://samagraerp.in',
  'https://admin.samagraerp.in',
  'https://www.samagraerp.in',
  'https://dlsc.dlintschool.info',
]);

const PROD_ORIGIN_PATTERNS: RegExp[] = [
  /^https:\/\/[a-z0-9-]+\.samagraerp\.in$/i,
];

const DEV_LOCAL_ORIGIN_PATTERNS: RegExp[] = [
  /^http:\/\/([a-z0-9-]+\.)?localhost(:\d+)?$/i,
  /^http:\/\/127\.0\.0\.1(:\d+)?$/i,
];

export function isAllowedCorsOrigin(
  origin: string,
  nodeEnv: string = env.NODE_ENV,
  extraOrigins: Set<string> = EXTRA_CORS_ORIGINS
): boolean {
  if (ALLOWED_EXACT_ORIGINS.has(origin) || extraOrigins.has(origin)) {
    return true;
  }
  if (PROD_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin))) {
    return true;
  }
  if (nodeEnv !== 'production' && DEV_LOCAL_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin))) {
    return true;
  }
  return false;
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || isAllowedCorsOrigin(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);
// Every API answer is live data: browsers and proxies must not keep a copy, so opening or
// refreshing a page always shows the data of that moment. A route may still set its own header.
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
app.set('etag', false);
// Payment gateway webhook needs the raw body for signature checks, so it is mounted before the JSON parser
app.use('/api/v1/fees', feeWebhookRouter);
app.use(express.json({ limit: '10mb' }));

// Health check endpoint
app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// API Routes
app.use('/api/v1', apiRateLimiter);
// School-level module guard (ceiling) and admin sub-role menu guard (runs before every API router)
app.use(schoolModuleGuard);
app.use(menuAccessGuard);

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/academics', academicsRoutes);
app.use('/api/v1/profiles', profileRoutes);
app.use('/api/v1/attendance', attendanceRoutes);
app.use('/api/v1/leaves', leavesRoutes);
app.use('/api/v1/curriculum', curriculumRoutes);
app.use('/api/v1/homework', homeworkRoutes);
app.use('/api/v1/log-diary', logDiaryRoutes);
app.use('/api/v1/materials', materialsRoutes);
app.use('/api/v1/notices', noticeRoutes);
app.use('/api/v1/fees', feeRoutes);
app.use('/api/v1/support', supportRoutes);
app.use('/api/v1/schedule', scheduleRoutes);
app.use('/api/v1/admin', adminRoutes);
app.use('/api/v1/super-admin', superAdminRoutes);
app.use('/api/v1/enquiries', enquiryRoutes);
app.use('/api/v1/visitors', visitorRoutes);
app.use('/api/v1/half-days', halfDayRoutes);
app.use('/api/v1/hrm', hrmRoutes);
app.use('/api/v1/admissions', admissionRoutes);
app.use('/api/v1/documents', documentRoutes);
app.use('/api/v1/student-reports', studentReportRoutes);
app.use('/api/v1/exam-setup', examSetupRoutes);
app.use('/api/v1/admin-users', adminUserRoutes);
app.use('/api/v1/class-master', classMasterRoutes);
app.use('/api/v1/marks', marksRoutes);
if (env.NODE_ENV !== 'production') {
  app.use('/api/v1/test-rbac', testRbacRoutes);
}


// Centralized 404 handler
app.use((_req: Request, res: Response) => {
  res.status(404).json({ success: false, error: 'Endpoint not found' });
});

// Centralized error handler
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  sendErrorResponse(res, err, 'Internal server error', { context: 'Unhandled' });
});

export default app;
