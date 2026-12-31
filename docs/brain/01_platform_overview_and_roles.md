# 01 — SAMAGRA Platform Overview & Role Architecture

> **Source of truth:** Verified against the live codebase on `2026-12-31` (`backend/`, `web-admin/`, `mobile/`, `web-mobile/`).  
> **Security rule:** This knowledge base contains **zero** secret values, passwords, tokens, or credentialed URLs.

---

## 1. Repository Layout

```text
samagra/
├── backend/                     # Node.js 22 + Express 4.21 + TypeScript 5.7 + PostgreSQL (pg)
│   ├── src/
│   │   ├── app.ts               # Express app, middleware pipeline, all /api/v1 mounts
│   │   ├── config/              # env, db, cors, cloudinary, s3 shim, modules.registry, security
│   │   ├── db/
│   │   │   ├── migrate.ts       # Transactional idempotent SQL migration runner
│   │   │   ├── migrations/      # 63 raw SQL files (001–063; duplicate 008, missing 011)
│   │   │   ├── seed.ts          # Idempotent demo/dev seed script (runs in startCommand!)
│   │   │   └── setup-super-admins.ts
│   │   ├── middlewares/         # auth, rbac, scope, rateLimit
│   │   ├── modules/             # 35 domain modules
│   │   ├── services/            # cloudinary.service.ts, s3.service.ts (shim/fallback)
│   │   └── utils/               # authCookie, logger (pino), fileValidation, errorResponse, etc.
│   └── tests/                   # 55 Jest + Supertest test files
├── web-admin/                   # Next.js 16.4.6 (--webpack) + React 19.3.0 + Tailwind 4
│   ├── src/app/
│   │   ├── (auth)/              # /login, /super-admin/login
│   │   ├── (admin)/             # School Admin routes + /super-admin/* + /website
│   │   ├── (management)/        # /management/* read-only oversight portal
│   │   └── (public pages)       # /, /fee-receipt, /pay, /privacy
│   ├── src/components/          # AdminShell, Super Admin panels, shared UI
│   ├── src/context/             # TenantContext.tsx
│   └── src/lib/                 # api, navConfig, menuAccess, schoolModules, feeApi, docApi
├── mobile/                      # Flutter 3.x / Dart 3.12+ (BLoC, Dio, GoRouter)
│   ├── lib/
│   │   ├── core/                # network, router, storage, theme, utils, widgets
│   │   └── features/            # 13 feature directories
│   └── test/                    # 26 *_test.dart files
├── web-mobile/                  # Generated Flutter Web static output + vercel.json
├── docs/
│   ├── brain/                   # THIS unified, secret-free knowledge base (6 files)
│   ├── BRAND_GUIDELINES.md      # Brand colors, logo variants, icon specs (canonical)
│   └── SAMAGRA_CHATGPT_CONTEXT.md # Marketing/AI prompt context (canonical)
├── .agent/rules/samagra-guardrails.md # Antigravity strict execution & safety rules
├── AGENTS.md                    # Repo-level agent instructions
├── render.yaml                  # Render blueprint (oregon, school-erp-backend)
└── render.samagra.yaml          # Render blueprint (singapore, samagra-backend)
```

---

## 2. Product & Role Hierarchy Matrix

SAMAGRA is a multi-tenant K-12 School ERP SaaS platform. All active role checks are **server-enforced** from live PostgreSQL `users`, `user_roles`, and `roles` rows (never trusted from JWT claims alone).

| Role | Who | Creation Path | Primary Surfaces | Key Permissions & Scope |
| :--- | :--- | :--- | :--- | :--- |
| `SUPER_ADMIN` | Samagra platform owners / founders | Provisioned via `backend/src/db/setup-super-admins.ts` (never self-signup) | Web: `/super-admin/login`, `/super-admin`, `/super-admin/document-templates` | Global platform scope (no `school_id`). Onboards schools, toggles `enabled_modules`, updates plans/status/config, manages platform support tickets, creates/manages `MANAGEMENT` users (`/api/v1/super-admin/management-users` `[UNVERIFIED mount path — see 02]`). Explicitly **blocked** from dedicated school custom domains (e.g., `dlsc.dlintschool.info`). |
| `ADMIN` | School owner / principal / sub-admins | Created during school onboarding (`POST /api/v1/super-admin/schools`) or by full-access `ADMIN` via `/settings/users` (`POST /api/v1/admin-users`) | Web: `(admin)/*` shell | Scoped strictly to `req.user.schoolId`. Full-access admins manage all enabled modules and sub-admins. Limited sub-admins (`admin_user_profiles.full_access = false`) are further restricted server-side by `menuAccessGuard` using `menu_access` keys. Upper ceiling for all school users is `schools.enabled_modules`. |
| `MANAGEMENT` | School trustees / directors (oversight) | Created via Super Admin `management_users.routes.ts` (`POST`) — stored in `management_profiles` (migration `055`) | Web: `(management)/management/*`; Mobile: `features/management/` | School-scoped read/status oversight: dashboard, fee collection/dues/defaulters, student/staff/admin lists & status toggles, daily expense oversight (`GET /api/v1/management-expenses`), activity logs, and leave approvals. |
| `TEACHER` | Faculty / class & subject teachers | Created by `ADMIN` via `/staff` or CSV bulk upload | Mobile: `features/teacher/` (+ shared modules); Web: restricted to `/academics/marks-entry`, `/academics/activity` (if `activities` enabled), and `/profile` (`isTeacherOnly` in `navConfig.ts`) | Scoped to `req.user.schoolId` and active class/section/subject allocations. Attendance marking, homework, study materials, log diary, exam marks, leave requests, timetable, notices. |
| `STUDENT` | Students & parents (shared account) | Created by `ADMIN` via `/students`, `/students/admission`, or bulk upload | Mobile: `features/student/` (+ shared modules); Web: blocked from admin shell; public pay link at `/pay?token=...` | Scoped strictly to own `student_id = req.user.profileId` and enrolled `class_id` / `section_id`. Views attendance, homework, study materials, notices, timetable, exam results, own fees/receipts, complaints/feedback, leaves. |

### Linked School Websites
- Schools can store a linked public website URL in `schools.website_url` (added in migration `063_school_website.sql`).
- Public, unauthenticated endpoints exist specifically for external school websites:
  - `GET /api/v1/public/activities/:schoolCode` (photos where `on_website = TRUE` and `activities` module enabled).
  - `GET /api/v1/public/gallery/:schoolCode` (flat gallery feed, max 120 photos).
  - `POST /api/v1/public/enquiries` (strict origin-to-school-code map `WEBSITE_SCHOOLS`, currently mapping `dlintschool.info` / `www.dlintschool.info` → `DLSC`).
- **Known gap:** `super_admin` backend supports `websiteUrl` / `website_url`, and `/website` reads it from `TenantContext`, **but** `web-admin/src/app/(admin)/super-admin/page.tsx` does not yet render a `websiteUrl` input field.

---

## 3. Multi-Tenant Subdomain, Custom Domain & Isolation Flow

Isolation is enforced across **four layers** so a client can never spoof another school's tenant identity:

1. **Frontend host detection (`web-admin/src/context/TenantContext.tsx`):**
   - `CUSTOM_DOMAIN_SCHOOL_CODES` maps dedicated school domains (`'dlsc.dlintschool.info': 'DLSC'`).
   - Wildcard subdomains match `/^([a-z0-9-]+)\.samagraerp\.in$/i`, excluding `RESERVED_SUBDOMAINS` (`www`, `admin`, `hq`, `superadmin`).
   - On mount/refresh, if the logged-in user is `SUPER_ADMIN` or their `user.school.code` disagrees with the subdomain/custom domain, `clearSession()` runs and redirects to `/login`.
   - `SUPER_ADMIN` gets a synthetic `platform-hq` (`code: 'HQ'`) tenant context.
   - Regular school users fetch live config via `GET /api/v1/admin/tenant-config` and sync `branding` + `websiteUrl`.
2. **Backend domain pinning (`backend/src/middlewares/auth.middleware.ts`):**
   - `resolveRequestSchoolCode(req)` inspects `Origin` (preferred) or `Referer` hostname against `CUSTOM_DOMAIN_SCHOOL_CODES` (`'dlsc.dlintschool.info': 'DLSC'`).
   - On a pinned custom domain:
     - `SUPER_ADMIN` tokens are rejected with `403`.
     - Any non-matching school's token is rejected with `403`.
3. **Authoritative JWT + live DB check (`authenticateToken`):**
   - Reads Bearer header or `HttpOnly` cookie via `extractAuthToken(req)`.
   - Enforces CSRF origin/referer + `X-Requested-With` check on cookie-authenticated state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`).
   - Verifies JWT signature (`HS256`, `env.JWT_SECRET` ≥ 32 chars outside `test`).
   - Re-checks `users.is_active`, `users.school_id`, `users.token_version`, and `roles` via a 30s in-memory cache (`userStatusCache`).
   - Checks `schools.status === 'ACTIVE'` and loads `schools.enabled_modules` onto `req.schoolEnabledModules`.
   - Sets `req.user.schoolId` (camelCase!) from authoritative DB state.
4. **Route-level scope enforcement (`backend/src/middlewares/scope.middleware.ts`):**
   - `enforceTenantScope('schoolId')`: rejects any request param/body/query `schoolId !== req.user.schoolId` (except `SUPER_ADMIN`).
   - `enforceWingScope('wingId')`: verifies wing belongs to `req.user.schoolId` and matches `req.user.wingId` for non-admins.
   - `enforceStudentScope('studentId')`: verifies `req.user.profileId === requestedStudentId` for `STUDENT`.

---

## 4. Canonical Companion References (Do Not Duplicate)

- Brand palette, logo variants, mobile/web icon specs → [docs/BRAND_GUIDELINES.md](file:///Users/omsrivastava/Desktop/samagra/docs/BRAND_GUIDELINES.md)
- Product positioning, personas & AI prompt pack → [docs/SAMAGRA_CHATGPT_CONTEXT.md](file:///Users/omsrivastava/Desktop/samagra/docs/SAMAGRA_CHATGPT_CONTEXT.md)
- Strict agent editing & verification rules → [.agent/rules/samagra-guardrails.md](file:///Users/omsrivastava/Desktop/samagra/.agent/rules/samagra-guardrails.md)
- Repository-level agent rules → [AGENTS.md](file:///Users/omsrivastava/Desktop/samagra/AGENTS.md)
- Next.js 16 local warning (auto-managed by `next dev`) → [web-admin/AGENTS.md](file:///Users/omsrivastava/Desktop/samagra/web-admin/AGENTS.md)
