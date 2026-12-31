# 06 — Infrastructure, CI/CD & Debugging Playbook

> **Source of truth:** `backend/package.json`, `web-admin/package.json`, `render.yaml`, `render.samagra.yaml`, `backend/.env.example`, `backend/src/config/env.config.ts`, plus historical RCAs from `PROJECT_HANDOFF.md` (removed from working tree; preserved in prior Git history).  
> **Security rule:** Environment variable **KEY NAMES ONLY** — zero values.

---

## 1. Scripts & Validation Commands

- **Root:** There is **no** root `package.json`.
- **Backend (`cd backend`):**
  - `npm run dev` — `ts-node-dev --respawn --transpile-only src/server.ts`
  - `npm run build` — `tsc` + copies `src/db/migrations` → `dist/src/db/migrations`
  - `npm start` — `node dist/src/server.js`
  - `npm run migrate` / `npm run migrate:prod` — runs `migrate.ts` / `migrate.js`
  - `npm run seed` / `npm run seed:prod` — runs `seed.ts` / `seed.js`
  - `npm run db:setup-super-admins` / `npm run db:setup-super-admins:prod`
  - `npm test` — `jest --runInBand --detectOpenHandles`
  - Targeted test: `npm test -- --runTestsByPath tests/<file>.test.ts`
  - Typecheck only: `npx tsc --noEmit`
- **Web Admin (`cd web-admin`):**
  - `npm run dev` — `next dev --webpack`
  - `npm run build` — `next build --webpack`
  - `npm start` — `next start`
  - `npm run lint` — `eslint` (use `npx eslint <paths>` for changed files)
  - Typecheck only: `npx tsc --noEmit`
- **Mobile (`cd mobile`):**
  - `flutter pub get` / `flutter run`
  - `flutter analyze --no-fatal-infos`
  - `flutter test test/<file>_test.dart`
  - Web output rebuild: `flutter build web` (updates `web-mobile/`)
  - Android release bundle: `flutter build appbundle`

---

## 2. Cloud Blueprints & CI/CD Status

- **GitHub Actions / CI:** **No `.github/workflows/` directory exists.** All builds/tests run locally or via Render/Vercel git hooks.
- **Side-by-side Render Blueprints:**

| Setting | `render.yaml` | `render.samagra.yaml` |
| :--- | :--- | :--- |
| Service name | `school-erp-backend` | `samagra-backend` |
| Database name | `school-erp-db` (`school_erp_db`, user `school_admin`) | `samagra-db` (Postgres 16) |
| Region | `oregon` | `singapore` |
| Plan | `free` (cold starts!) | `free` (cold starts!) |
| Root dir | `backend` | repo root (`cd backend && ...`) |
| Build command | `npm install --include=dev && npm run build` | `cd backend && npm install --include=dev && npm run build` |
| Start command | `npm run migrate:prod && npm run seed:prod && npm start` | `cd backend && npm run migrate:prod && npm run seed:prod && npm start` |
| Health check | `/health` | `/health` |
| Legacy env vars to clean up | `AWS_REGION`, `AWS_S3_BUCKET_NAME` | `AWS_REGION`, `AWS_S3_BUCKET_NAME` |
| Extra env vars | `PORT=5001`, `JWT_EXPIRES_IN=8h` | `PORT=5001`, `JWT_EXPIRES_IN=8h`, `SMS_PROVIDER=CONSOLE` |

- **Frontend Hosting:** Vercel hosts both `web-admin/` (Next.js) and `web-mobile/` (Flutter Web static SPA with `web-mobile/vercel.json`).

---

## 3. Environment Variable Keys (KEY NAMES ONLY)

### Backend (`backend/src/config/env.config.ts` & `backend/.env.example`)
- **Runtime & proxy:** `NODE_ENV`, `PORT`, `TRUST_PROXY`, `LOG_LEVEL`, `API_BASE_URL`, `CORS_ORIGINS`
- **Database:** `DATABASE_URL`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`
- **Auth & cookies:** `JWT_SECRET` (must be ≥32 chars outside `test` and distinct from retired dev default), `JWT_EXPIRES_IN`, `JWT_WEB_EXPIRES_IN`, `JWT_MOBILE_EXPIRES_IN`, `COOKIE_SAME_SITE`, `COOKIE_DOMAIN`
- **Storage (Cloudinary — primary):** `CLOUDINARY_URL`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_UPLOAD_PRESET`, `CLOUDINARY_FOLDER`
- **Uploads:** `MAX_UPLOAD_SIZE_BYTES`, `ALLOWED_MIME_TYPES`
- **Legacy S3 (unused shim — remove from blueprints when ready):** `AWS_REGION`, `AWS_S3_BUCKET_NAME`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`
- **Payments:** `PAYMENT_GATEWAY`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- **SMS:** `SMS_PROVIDER`, `SMS_HTTP_URL`, `SMS_HTTP_AUTH_HEADER`, `SMS_SENDER_ID`
- **Optional seed flag:** `SEED_MOCK_LEAVES`

### Web Admin & Mobile
- **Web Admin:** `NEXT_PUBLIC_API_URL` (referenced in deployment docs `[UNVERIFIED other NEXT_PUBLIC_* keys]`).
- **Mobile:** `API_BASE_URL` (via `--dart-define`).

---

## 4. Test Suite Inventory

- **Backend (`backend/tests/` — 55 files):** Covers auth, RBAC, P0/P1/P2 security hotfixes, cookies/logging, password reset, multi-tenant staff/student isolation, `env`, `modules_registry`, `school_module_guard`, `super_admin_modules`, `admin_users`, `class_master`, `sessions`, `session_wise`, `promotion`, `academics`, `attendance`, `leaves`, `curriculum`, `homework`, `log_diary`, `materials`, `schedule`, `timetable_gen_*`, `exams*`, `exam_setup`, `exam_sitting_*`, `marks_entry`, `fee_office`, `fee_upload*`, `fees_bulletproof_counter`, `daily_expense`, `activities`, `documents_tc`, `bulk_import_*`, `bulk_upload_94_fields`, `staff_edit`, `staff_import_rows`, `student_features`, `student_reports`, `students_directory`, `profile`, `data_flow`, `support/`.
- **Mobile (`mobile/test/` — 26 files):** Listed in [05_mobile_app_flutter.md](file:///Users/omsrivastava/Desktop/samagra/docs/brain/05_mobile_app_flutter.md).

---

## 5. Debugging & RCA Playbook

1. **Historical DB Data Loss RCA (`PROJECT_HANDOFF.md`, removed from working tree; preserved in prior Git history):**
   - **Render Free Tier DB expiration:** Free-tier Render PostgreSQL databases expire **30 days** after creation (with a 14-day grace period to upgrade before deletion). Production `DATABASE_URL` must **NOT** rely on a Free Render Postgres DB; **Supabase PostgreSQL** is used instead (note: Supabase free projects can pause after inactivity).
   - Always verify the `DATABASE_URL` target before running migrations or scripts; never run migration/seed scripts as a setup probe against production.
2. **`seed:prod` on every container boot:** Both Render blueprints still run `npm run seed:prod` in `startCommand`. `seed.ts` resets seeded password hashes, reactivates accounts, and runs legacy `UPDATE`/`DELETE` cleanups — remove `seed:prod` from production `startCommand` once real schools are onboarded.
3. **Vercel Subdomain Spoofing Defect (fixed/hardened):** Previously subdomains could spoof school identity. Now both `TenantContext.tsx` and backend `authenticateToken` cross-check `CUSTOM_DOMAIN_SCHOOL_CODES` (`dlsc.dlintschool.info` → `DLSC`) against `users.school_id` and `schools.code`, rejecting mismatches and `SUPER_ADMIN` on school domains with `403`.
4. **Next.js 16 Turbopack/PostCSS Worker Panic:** Keep `--webpack` in `web-admin/package.json` `dev` and `build` scripts until verified fixed upstream.
5. **Public Gallery / Activity CORS Note (verified clean):** `public_gallery.routes.ts` and `public_activity.routes.ts` both use `cors({ origin: '*', credentials: false, methods: ['GET'] })` (NOT `credentials: true`). Keep `credentials: false` on any wildcard public route.
6. **`req.user.schoolId` is camelCase:** Always read `req.user.schoolId` (never `req.user.school_id`) in Express controllers/services; DB column is `school_id` (snake_case).
7. **Migration Number Collision Rule:** Before creating a new migration in `backend/src/db/migrations/`, run `git fetch` and inspect the latest prefix (duplicate `008_*` already exists; latest is `063_school_website.sql`, so next is `064_...`). Never edit an already-applied migration.
8. **Render Free-Tier Cold Starts:** Both blueprints use `plan: free` — first request after idle sleeps can take ~30–60s; check `/health` first before assuming an API outage.
9. **`timetable_slots` Dependency for Homework Subject Dropdown:** `backend/src/modules/homework/homework.service.ts` queries `timetable_slots` (lines `28`, `65`, `301`), while `curriculum.service.ts` does not. Empty dropdowns in Teacher Homework usually mean missing `timetable_slots` rows rather than missing allocations.

---

## 6. Security Cleanup Status

The following **3 legacy docs** containing hardcoded demo/seed passwords have been **deleted from the working tree** (they still exist in prior Git history — **rotate any password reused on active accounts**):
- `DEPLOYMENT_GUIDE.md` (lines `126–130`, deleted)
- `docs/API_CONTRACTS.md` (line `19`, deleted)
- `docs/TEST_STRATEGY.md` (lines `109–118`, deleted)

Other recommended hygiene items:
- Remove unused `AWS_REGION` and `AWS_S3_BUCKET_NAME` from `render.yaml` and `render.samagra.yaml` (Cloudinary is primary).
- Align iOS `PRODUCT_BUNDLE_IDENTIFIER` (`com.schoolerp.mobile`) with Android `applicationId` (`com.samagrya.schoolerp`) before iOS App Store release.
- Add `websiteUrl` input field to `web-admin/src/app/(admin)/super-admin/page.tsx` and add `/website` + `/log-diary` entries to `backend/src/modules/admin_users/menu.catalog.ts` if limited sub-admins need them.
- Rebuild/redeploy `web-mobile/` if the live site still displays the pre-fix login hint.
