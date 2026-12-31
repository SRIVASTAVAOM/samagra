# 02 — Backend API, Middleware & Module Reference

> **Source of truth:** `backend/src/app.ts`, `backend/src/middlewares/*`, `backend/src/modules/*` (35 directories), `backend/src/config/*`, `backend/src/services/*`.

---

## 1. Global Express Pipeline (`backend/src/app.ts`)

Executed in this exact order:

1. `app.set('trust proxy', trustProxyHops)` — derived from `TRUST_PROXY` (defaults to `1`).
2. `helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } })` — security headers.
3. `cookieParser()` — parses `HttpOnly` auth cookies.
4. `httpLogger` (`pino-http`) — structured request logs with sensitive path redaction (`authorization`, `cookie`, `set-cookie`, `password`, `newPassword`, `currentPassword`, `temporaryPassword`, `tempPassword`, `token`).
   - **Observability:** Pino (`pino` + `pino-http`) is installed and active. **Sentry is NOT installed.**
5. `cors({ origin, credentials: true, methods, allowedHeaders })`:
   - Uses `isAllowedCorsOrigin()` in `backend/src/config/cors.config.ts`:
     - Exact origins: `https://samagraerp.in`, `https://admin.samagraerp.in`, `https://www.samagraerp.in`, `https://dlsc.dlintschool.info`, plus `CORS_ORIGINS` env CSV.
     - Production regex: `/^https:\/\/[a-z0-9-]+\.samagraerp\.in$/i`.
     - Dev/test regex: `localhost` and `127.0.0.1` on any port.
   - Allowed headers: `Content-Type`, `Authorization`, `X-Requested-With`, `X-Client-Platform`, `Idempotency-Key`.
6. `Cache-Control: no-store` on all `/api/*` responses + `app.set('etag', false)`.
7. **Raw-body webhook mount BEFORE JSON parser:** `app.use('/api/v1/fees', feeWebhookRouter)` (for Razorpay signature verification).
8. `express.json({ limit: '10mb' })`.
9. Health check: `GET /health` → `{ status: 'ok', timestamp }`.
10. `app.use('/api/v1', apiRateLimiter)` — 300 req / 15 min per IP (`10,000` in `test`).
11. Global guards (mounted before all module routers):
    - `schoolModuleGuard` — enforces `schools.enabled_modules` ceiling (`403 MODULE_DISABLED`).
    - `menuAccessGuard` — enforces `admin_user_profiles.menu_access` for limited `ADMIN` users (`403 NO_MENU_ACCESS`).
12. All 35 module routers mounted under `/api/v1/*` (plus `GET/etc. /api/v1/test-rbac` only when `NODE_ENV !== 'production'`).
13. Centralized 404 JSON `{ success: false, error: 'Endpoint not found' }`.
14. Centralized error handler via `sendErrorResponse(res, err, 'Internal server error', { context: 'Unhandled' })`.

### Rate Limiters (`backend/src/middlewares/rateLimit.middleware.ts`)
| Limiter | Window | Max (non-test) | Notes |
| :--- | :--- | ---: | :--- |
| `apiRateLimiter` | 15 min | 300 | Applied globally to `/api/v1` |
| `loginRateLimiter` | 15 min | 30 | `skipSuccessfulRequests: true`, on `POST /auth/login` |
| `forgotPasswordRateLimiter` | 15 min | 5 | On `/auth/forgot-password/*` |
| `publicPaymentRateLimiter` | 15 min | 30 | On `/fees/public/orders/*` |
| `websiteEnquiryLimiter` | 15 min | 20 | Local in `public_enquiry.routes.ts` |

---

## 2. Auth, RBAC, Scope & Module Middleware Chain

| Middleware | File | What It Enforces |
| :--- | :--- | :--- |
| `schoolModuleGuard` | `modules/admin_users/access.guard.ts` | Resolves longest-prefix module from `MODULES_REGISTRY` (`config/modules.registry.ts`). Core modules always allowed; `SUPER_ADMIN` bypasses. Checks `schools.enabled_modules` in DB; returns `403 { code: 'MODULE_DISABLED', module }`. |
| `menuAccessGuard` | `modules/admin_users/access.guard.ts` | Only applies to `ADMIN` users (not `SUPER_ADMIN`) with `admin_user_profiles.full_access = false`. Uses 30s in-memory cache (`clearAccessCache`). Returns `403 { code: 'NO_MENU_ACCESS' }`. Store routes (`/api/v1/store`) bypass this guard and enforce fine-grained `requireStorePermission()`. |
| `authenticateToken` | `middlewares/auth.middleware.ts` | Extracts Bearer or cookie token; enforces CSRF on cookie writes; verifies `HS256` JWT; checks live DB `is_active`, `school_id`, `token_version` (30s cache, returns `401 SESSION_REVOKED` on mismatch), authoritative `roles`, `schools.status === 'ACTIVE'`, and custom-domain pinning (`CUSTOM_DOMAIN_SCHOOL_CODES`). Sets `req.user.schoolId` (camelCase). |
| `requireRole(roles)` | `middlewares/rbac.middleware.ts` | Requires at least one matching role in `req.user.roles`; else `403`. |
| `enforceTenantScope(param)` | `middlewares/scope.middleware.ts` | Rejects cross-school `schoolId` in params/body/query (except `SUPER_ADMIN`). |
| `enforceWingScope(param)` | `middlewares/scope.middleware.ts` | Verifies UUID & wing belongs to `req.user.schoolId`; non-admins must match `req.user.wingId`. |
| `enforceStudentScope(param)` | `middlewares/scope.middleware.ts` | Students can only access where `req.user.profileId === requestedStudentId`. |

---

## 3. All 35 Backend Modules (`backend/src/modules/`)

| # | Module | Mount Base Path | Route File(s) | Key Endpoints & Notes |
| ---: | :--- | :--- | :--- | :--- |
| 1 | `auth` | `/api/v1/auth` | `auth.routes.ts` | `GET /school-branding` (pub), `POST /login` (rate-limited), `POST /logout`, `GET /me` (auth), `GET/POST /forgot-password/requirements`, `POST /forgot-password/verify`, `POST /forgot-password/reset`, `POST /change-password` (auth). |
| 2 | `super_admin` | `/api/v1/super-admin` | `super_admin.routes.ts`, `management_users.routes.ts` | `GET /metrics`, `GET /modules`, `GET /tickets`, `PATCH /tickets/:id`, `GET /schools`, `GET /schools/:id`, `POST /schools`, `PATCH /schools/:id/{status,plan,config}`, `POST /restore-credentials`. `management_users.routes.ts` (`GET/POST /`, `PUT /:id`, `PATCH /:id/status`, `POST /:id/reset-password`) `[UNVERIFIED mount sub-path]`. |
| 3 | `admin` | `/api/v1/admin` | `admin.routes.ts` | 44 routes: `GET/PATCH /tenant-config`, `GET /dashboard/summary`, `/dashboard/{student,teacher}-inspect/:id`, `/timetable/{grid,teacher/:id,substitutions}`, `POST /upload/photo`, `/students` (+ `bulk-upload`, `status`, `photo`, `reset-password`, `username`), `/staff` (+ `bulk-upload`, `photo`, `reset-password`, `edit-details`, `DELETE`), `/academics/allocations`, `/homework`, `/feedback`, `PATCH /complaints/:id`, `/materials`. |
| 4 | `admin_users` | `/api/v1/admin-users` | `users.routes.ts` | `GET /me`, `GET /menu`, `GET/POST /`, `PUT /:id`, `PATCH /:id/status`, `POST /:id/reset-password`, `GET /logs`. |
| 5 | `management` | `/api/v1/management` | `management.routes.ts` | `GET /me`, `/classes`, `/dashboard`, `/fees/{collection,dues,defaulters}`, `/students/summary`, `GET /students`, `PATCH /students/:id/status`, `GET /staff`, `PATCH /staff/:id/status`, `GET /admins`, `PATCH /admins/:id/status`, `GET /logs`. |
| 6 | `academics` | `/api/v1/academics` | `academics.routes.ts` | `GET /classes`, `GET /subjects`, `GET /subjects/master`, `POST/PATCH/DELETE /subjects` (`ADMIN`/`SUPER_ADMIN`), `GET /class-roster/:classId/:sectionId`, `GET /my-roster`, `GET /my-allocations`, `GET /subject-teachers` (`STUDENT`), `GET /classmates-birthdays` (`STUDENT`/`TEACHER`). |
| 7 | `class_master` | `/api/v1/class-master` | `class.routes.ts` | `GET/POST /`, `PUT /order`, `PUT /:id`, `PATCH /:id/status`, `POST /:id/sections`, `PUT /sections/:sid`, `PATCH /sections/:sid/status`. |
| 8 | `profiles` | `/api/v1/profiles` | `profile.routes.ts` | `GET/PATCH /student`, `POST /student/photo` (`STUDENT`), `PATCH /student/:studentId/by-teacher`, `GET/PATCH /staff`, `POST /staff/photo`. |
| 9 | `attendance` | `/api/v1/attendance` | `attendance.routes.ts` | `POST /student`, `GET /student/class/:classId/:sectionId`, `GET /student/my-history`, `GET /staff/my-history`, `GET /staff/wing/:wingId`, `GET /staff/management-overview`, `POST /staff`. |
| 10 | `leaves` | `/api/v1/leaves` | `leaves.routes.ts` | `POST /attachment-upload`, `POST /staff`, `GET /staff/{my-leaves,wing-leaves,management-queue}`, `PATCH /staff/:id/{recommend,decide}`, `POST /student`, `GET /student/{my-leaves,pending-approvals,class-requests}`, `PATCH /student/:id/status`. |
| 11 | `curriculum` | `/api/v1/curriculum` | `curriculum.routes.ts` | `GET /units`, `POST /units`, `POST /topics` (`TEACHER`/`ADMIN`/`SUPER_ADMIN`). |
| 12 | `homework` | `/api/v1/homework` | `homework.routes.ts` | `POST /attachment-upload`, `POST /`, `PATCH /:id`, `GET /teacher/my-assigned`, `GET /student/my-class`, `POST /:id/{submit,completion}`, `GET /class/:classId/:sectionId`, `GET /:id/attachment-download`, `GET /:id/submissions`, `GET /:id`. |
| 13 | `log_diary` | `/api/v1/log-diary` | `log_diary.routes.ts` | `GET /`, `GET /summary`, `POST /`, `PUT/PATCH/DELETE /:id`. |
| 14 | `materials` | `/api/v1/materials` | `materials.routes.ts` | `PUT/POST /storage-upload`, `PUT /mock-s3-upload`, `GET /mock-s3-download`, `POST /upload`, `POST /presigned-upload-url`, `POST /:id/verify-upload`, `GET /class/:classId/:subjectId`, `GET /:id/download-url`, `/admin/{list,POST,PATCH,DELETE}`. |
| 15 | `schedule` | `/api/v1/schedule` | `schedule.routes.ts` | `GET /timetable/{my-teacher,my-student,student}`, `GET /substitutions/my-teacher`, `GET/POST/DELETE /online-classes`. |
| 16 | `timetable_gen` | `/api/v1/timetable-generation` | `timetable_gen.routes.ts` | `GET /context`, `GET/POST /plans`, `GET/PUT/DELETE /plans/:id`, `POST /plans/:id/{publish-check,publish}`, `GET /backups`, `POST /backups/:id/restore`, `GET/POST /cover`, `GET /cover/suggest`, `GET /logs`. |
| 17 | `exams` | `/api/v1/exams` | `exams.routes.ts` | Legacy M6 exam router (note migration `035` dropped old exam tables!): `GET/POST /`, `GET /:id`, `PATCH /:id/publish`, `GET/POST /:id/datesheets`, marks-roster/marks/summary/verify-marks, report cards, `GET /:id/results/me`. |
| 18 | `exam_setup` | `/api/v1/exam-setup` | `setup.routes.ts` | `GET /context`, CRUD for `/scales`, `/groups` (+ `/copy`), `/signatures`, `/signature-map`, `/remarks`. |
| 19 | `exam_sitting` | `/api/v1/exam-sitting` | `exam_sitting.routes.ts` | `GET /context`, CRUD `/rooms`, `/exams`, `PUT /exams/:id/papers`, `/need`, `/generate`, `/plans/:id` (+ `/move`, `/fix`), `/exams/:id/duties` (+ `/generate`), `GET/PUT /roll-numbers`, `GET /logs`. |
| 20 | `marks_entry` | `/api/v1/marks` | `marks.routes.ts` | `GET /my-results` (`STUDENT`), `GET /context`, `GET/PUT /sheet`, `GET/POST /excel`, `GET/PUT /term`, `POST /lock`, `GET /status`, `GET /logs`. |
| 21 | `notices` | `/api/v1/notices` | `notice.routes.ts` | `GET /student`, `GET/POST /teacher`, `POST /student/{:id/dismiss,dismiss-all,restore}`, `GET/POST /`, `DELETE /:id` (`ADMIN`/`SUPER_ADMIN`). |
| 22 | `fees` | `/api/v1/fees` | `fee.routes.ts` + 11 sub-routers | Mounted groups: `publicPayRouter` (no login, pay-link token), `studentFeeRouter` (`STUDENT`: `/my-fees`, `/my-receipts`), `office` (`ADMIN`): `masters`, `enrollment`, `dues`, `collection`, `online`, `reminders`, `reports`, `promotion`, `sessions`, `fee_details_upload`, `payment_upload`. Raw-body `feeWebhookRouter` mounted separately before JSON parser. |
| 23 | `store` | `/api/v1/store` | `store.routes.ts` | Fine-grained `requireStorePermission()`. Books: `/books/sets`, `/books/applicable/:studentId`, `/books/items/:itemId`, `/books/copy-session`. Uniforms: `/uniforms/items`, `/uniforms/applicable/:studentId`, `/uniforms/variants/:variantId`, `/uniforms/copy-session`. Both: `POST/GET /:prefix/sales`, `/:saleId`, `/payments`, `/cancel`, `/receipt.pdf`. Reports: `/reports/{books,uniforms,combined}`. |
| 24 | `expenses` | `/api/v1/expenses`, `/api/v1/management-expenses` | `expense.routes.ts`, `management_expense.routes.ts` | Admin: `GET /context`, `/heads` (+ `/common`), `POST /bill`, `GET/POST /`, `PUT /:id`, `POST /:id/cancel`, `GET /:id/history`. Management: `GET /today`, `POST /popup-seen`, `GET /`. |
| 25 | `payroll` | `/api/v1/payroll` | `payroll.routes.ts` | `GET/POST /heads` (+ `/defaults`, `PATCH`), `GET /staff`, `GET /staff/:staffId/structures`, `PUT /staff/:staffId/salary`, `GET /months`, `GET /months/:month`, `POST /months/:month/{generate,finalize,unlock}`, `PATCH /lines/:id/{days,items/:headId,payment}` (+ `/auto`), `GET /logs`. |
| 26 | `admissions` | `/api/v1/admissions` | `admission.routes.ts` | `GET /fields`, `/classes`, `/next-number`, `/check-number`, `/recent`, `/import-template`, `POST /import`, `POST /`, `GET /:id`, `GET /:id/documents/:docId`. |
| 27 | `enquiries` | `/api/v1/enquiries`, `/api/v1/public/enquiries` | `enquiry.routes.ts`, `public_enquiry.routes.ts` | Admin: `GET/POST /`, `PATCH /:id/status`. Public: `POST /` (origin-pinned via `WEBSITE_SCHOOLS`, honeypot `website` field, rate-limited 20/15m, `credentials: false`). |
| 28 | `visitors` | `/api/v1/visitors` | `visitor.routes.ts` | `GET/POST /`, `PATCH /:id/checkout`. |
| 29 | `half_days` | `/api/v1/half-days` | `half_day.routes.ts` | `GET/POST /`. |
| 30 | `hrm` | `/api/v1/hrm` | `hrm.routes.ts` | `GET/POST /applicants`, `PATCH /applicants/:id/status`, `GET /applicants/:id/documents/:docId`. |
| 31 | `documents` | `/api/v1/documents` | `doc.routes.ts` | `GET /types`, `/templates/:type` (+ `/default`, `/versions/:id`, `POST`, `/preview`), `/assets` (+ `/:id/file`, `POST`), `/tc/{number-settings,prefill/:studentId,students,preview,issue,issued,issued/:id/pdf,issued/:id/cancel}`. |
| 32 | `student_reports` | `/api/v1/student-reports` | `report.routes.ts` | `GET /`, `GET /:id`. |
| 33 | `activities` | `/api/v1/activities`, `/api/v1/public/activities`, `/api/v1/public/gallery` | `activity.routes.ts`, `public_activity.routes.ts`, `public_gallery.routes.ts` | Admin/Teacher: `GET /context`, `GET /photos`, `GET/POST /`, `POST /bulk`, `GET/PUT/DELETE /:id`, `POST /:id/photos`, `PATCH/DELETE /photos/:photoId`. Public (both `cors({ origin: '*', credentials: false, methods: ['GET'] })`): `GET /:schoolCode`. |
| 34 | `support` | `/api/v1/support` | `support.routes.ts` | `ADMIN`: `POST /platform-tickets`, `GET /platform-tickets/my-school`, `POST /platform-tickets/:id/feedback`. `STUDENT`: `GET/POST /complaints`, `GET/POST /feedback`. |
| 35 | `test_rbac` | `/api/v1/test-rbac` | `test_rbac.routes.ts` | **Dev/test only** (`NODE_ENV !== 'production'`). Zones for student/teacher/admin/super-admin/student-profile. |

---

## 4. Storage & Shared Services

- **Primary Object Storage:** **Cloudinary** (`cloudinary: ^2.11.0`, `backend/src/config/cloudinary.config.ts`, `backend/src/services/cloudinary.service.ts`).
  - Default folder: `CLOUDINARY_FOLDER` (defaults to `school_erp`), photos stored under `${CLOUDINARY_FOLDER}/${subfolder || 'photos'}`.
  - Configured via `CLOUDINARY_URL` OR (`CLOUDINARY_CLOUD_NAME` + `CLOUDINARY_API_KEY` + `CLOUDINARY_API_SECRET`).
  - Falls back to safe local simulation if credentials are absent.
- **Legacy S3 Shim:** `backend/src/config/s3.config.ts` is a 3-line backward-compatible shim re-exporting Cloudinary (`isS3Configured = isCloudinaryConfigured`, `s3Client = null`). **No `@aws-sdk` package exists** in `backend/package.json`.
- **Upload Validation & Limits:** `multer: ^2.5.0`, `MAX_UPLOAD_SIZE_BYTES` default `10485760` (10 MB), `ALLOWED_MIME_TYPES` default `application/pdf,image/jpeg,image/png`. Helpers in `backend/src/utils/fileValidation.ts`.
- **PDF & Excel:** `pdf-lib: ^1.17.1` (receipts, TCs, document templates), `exceljs: ^4.4.0` (bulk import/export, marks entry Excel).
- **SMS / Payments:** Env keys exist in `backend/.env.example` for `SMS_PROVIDER` / `SMS_HTTP_URL` / `SMS_SENDER_ID` and `PAYMENT_GATEWAY` / `RAZORPAY_*`. `sms_outbox` table exists (migration `026`).
- **Absent Infrastructure (verified in `backend/package.json`):** No Redis, no Bull/BullMQ job queue, no email SMTP SDK (Nodemailer), no Sentry, no Firebase Admin SDK.
