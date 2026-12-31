# 04 — Web Admin & Super Admin Portal (`web-admin/`)

> **Source of truth:** `web-admin/package.json`, `web-admin/src/app/**`, `web-admin/src/context/TenantContext.tsx`, `web-admin/src/lib/{navConfig,menuAccess,schoolModules}.ts`, and backend `modules.registry.ts` / `menu.catalog.ts`.

---

## 1. Framework & Build Configuration

- **Framework:** Next.js `16.4.6` (App Router), React `19.3.0`, TypeScript `5.x`, Tailwind CSS `4` (`@tailwindcss/postcss` `4.3.5`).
- **Why `--webpack` is used in `dev` and `build`:** Preserved RCA from historical handoff (`PROJECT_HANDOFF.md`, removed from working tree; preserved in prior Git history) — Next.js 16 Turbopack hit a PostCSS worker panic during builds in this repo. Both `npm run dev` (`next dev --webpack`) and `npm run build` (`next build --webpack`) intentionally pin Webpack mode.
- **Next.js 16 local guidance:** Read `web-admin/AGENTS.md` (auto-managed by `next dev`; points to `node_modules/next/dist/docs/`).
- **ESLint baseline note:** Historical snapshot (`testing-report-2026-10-29/evidence/read-only-checks.txt`, removed from working tree; preserved in prior Git history) reported `265` errors / `111` warnings across the repo on `npm run lint`; use targeted `npx eslint <paths>` for changed files.

---

## 2. Complete Route Map (`web-admin/src/app/`)

### `(auth)` Routes
- `/login` — School / staff / admin login
- `/super-admin/login` — Platform Super Admin login

### `(admin)` Routes (shared `web-admin/src/app/(admin)/layout.tsx` → `<AdminShell>`)
- **Core / Home:** `/dashboard`, `/profile`, `/settings`, `/settings/users`
- **Super Admin (NO separate `layout.tsx`!):**
  - `/super-admin` — Multi-tenant schools console, metrics, onboarding, module toggles, management users modal, platform tickets
  - `/super-admin/document-templates` — Global document templates
- **Front Desk:** `/front-desk/admission-query`, `/front-desk/add-visitor`, `/front-desk/half-day`, `/front-desk/hrm`
- **Students:** `/students`, `/students/admission`, `/students/promote`, `/students/tc`, `/students/reports`
- **Fees & Store:** `/fees`, `/fees/receipts`, `/fees/setup`, `/fees/upload`, `/fees/reports`, `/fees/books`, `/fees/uniforms`, `/fees/store-reports`
- **Expenses:** `/expenses`
- **Attendance & Leaves:** `/attendance/students`, `/attendance/staff`, `/leaves/staff`
- **Academics:** `/timetable`, `/homework`, `/log-diary`, `/subjects`, `/allocations`, `/academics/allocations`, `/academics/subjects`, `/academics/study-material`, `/academics/timetable-generation`, `/academics/exam-sitting`, `/academics/exam-setup`, `/academics/marks-entry`, `/academics/activity`, `/academics/uploads`
- **Communication:** `/notices`, `/notifications`, `/feedback`
- **Staff:** `/staff`, `/staff/payroll`
- **Masters:** `/masters/session`, `/masters/classes`, `/masters/document-templates`
- **Reports:** `/reports/daily-transactions`
- **Website:** `/website`

### `(management)` Routes
- `/management`, `/management/admins`, `/management/expenses`, `/management/fees`, `/management/logs`, `/management/staff`, `/management/students`

### Public Routes
- `/` — Landing / redirect entry
- `/fee-receipt` — Public receipt view
- `/pay` — Parent online fee pay link
- `/privacy` — Public privacy policy (required for Google Play Store)

---

## 3. Super Admin vs School Admin Isolation Check

- **Layout coupling (real structural note):** `web-admin/src/app/(admin)/super-admin/` does **NOT** have its own `layout.tsx`. It inherits `web-admin/src/app/(admin)/layout.tsx` → `<AdminShell>`. Navigation switches via `superAdminNav` in `navConfig.ts`, and `TenantContext` injects a synthetic `platform-hq` (`code: 'HQ'`) tenant for `SUPER_ADMIN`.
- **Server-side enforcement (authoritative):** All `/api/v1/super-admin/*` endpoints require `SUPER_ADMIN`, and `authenticateToken` blocks `SUPER_ADMIN` from accessing dedicated school custom domains (`dlsc.dlintschool.info`).
- **Super Admin UI vs Backend Gap:** Backend `super_admin.controller.ts` & `super_admin.service.ts` accept `websiteUrl` / `website_url` on school config updates and persist to `schools.website_url` (migration `063`), **but** `web-admin/src/app/(admin)/super-admin/page.tsx` does **not** currently expose a `websiteUrl` input field.

---

## 4. Navigation, Module Ceiling & Permission Gating

Two layers govern what a school user can see and hit:

1. **Upper Ceiling — School Enabled Modules (`schools.enabled_modules`):**
   - Backend single source of truth: `backend/src/config/modules.registry.ts` (enforced by `schoolModuleGuard`).
   - Web mirror: `web-admin/src/lib/schoolModules.ts` (refreshes from `GET /api/v1/auth/me` via `syncSchoolEnabledModules()` so Super Admin toggles apply without re-login).
   - **Core modules (always ON):** `dashboard`, `settings`, `admin_users`, `profile`, `support`, `students`, `staff`.
   - **Opt-in modules (OFF by default until Super Admin enables):** `timetable_generation`, `exam_sitting`, `book_store`, `uniform_store`, `daily_expense`, `activities`.
   - All other modules default ON unless explicitly set `false`.
2. **User Sub-Role Menu Access (`admin_user_profiles.menu_access`):**
   - Backend catalog: `backend/src/modules/admin_users/menu.catalog.ts` (enforced by `menuAccessGuard`).
   - Web helper: `web-admin/src/lib/menuAccess.ts` (`filterNav`, `canOpenHref`, `canOpenPath`, loads from `GET /api/v1/admin-users/me`).
   - Store menus use fine-grained keys (`store:book:*`, `store:uniform:*`).
3. **Menu Registry Drift / Gaps (verified!):**
   - `/website`: present in `navConfig.ts` and mapped to `activities` in `schoolModules.ts`, **NOT** present in `backend/src/modules/admin_users/menu.catalog.ts` and **NOT** present in `backend/src/config/modules.registry.ts`.
   - `/log-diary`: present in `navConfig.ts`, `schoolModules.ts`, and `modules.registry.ts`, **NOT** present in `backend/src/modules/admin_users/menu.catalog.ts`.
   - Teacher web access (`isTeacherOnly` in `navConfig.ts`): Teachers see only `/academics/marks-entry`, `/academics/activity` (when `activities` module enabled), and `/profile`.

---

## 5. `TenantContext`, API Client & Cookie/Token Handling

- **State & branding:** `web-admin/src/context/TenantContext.tsx` resolves subdomain / `CUSTOM_DOMAIN_SCHOOL_CODES`, verifies `user.school.code` match, calls `GET /api/v1/admin/tenant-config`, and caches user metadata in `localStorage` under `school_erp_user` (plus menu access under `samagra_menu_access`).
- **Auth transport:** Cookie-based (`HttpOnly`, `credentials: 'include'`) + `X-Requested-With: XMLHttpRequest` header for CSRF verification on cookie writes (see `schoolModules.ts` and `api.ts`).
- **Web lib modules (`web-admin/src/lib/`):** `api.ts`, `feeApi.ts`, `docApi.ts`, `imageUpload.ts`, `menuAccess.ts`, `navConfig.ts`, `schoolModules.ts`, `types.ts`, `ascImport.ts`, `staffCsv.ts`, `rollNumbers.ts`, `timetableEngine.ts`, `timetableMoves.ts`.
