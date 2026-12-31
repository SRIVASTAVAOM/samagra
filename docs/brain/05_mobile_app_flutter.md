# 05 — Mobile App (Flutter) & `web-mobile/`

> **Source of truth:** `mobile/pubspec.yaml`, `mobile/android/app/build.gradle*`, `mobile/ios/Runner.xcodeproj/project.pbxproj`, `mobile/lib/**`, `mobile/test/**`, and `web-mobile/vercel.json`.

---

## 1. Architecture & Directory Tree

```text
mobile/
├── lib/
│   ├── main.dart
│   ├── core/
│   │   ├── network/             # api_endpoints.dart, dio_client.dart
│   │   ├── router/              # app_router.dart (GoRouter role-guarded shell)
│   │   ├── storage/             # secure_storage_service.dart
│   │   ├── theme/               # app_colors.dart, app_theme.dart
│   │   ├── utils/               # pdf_downloader (+ stub/web conditional imports)
│   │   └── widgets/             # shared UI cards, avatar, document_picker_bottom_sheet, etc.
│   └── features/                # 13 feature modules
│       ├── academics/
│       ├── admin/
│       ├── attendance/
│       ├── auth/
│       ├── curriculum/
│       ├── homework/
│       ├── leaves/
│       ├── management/
│       ├── materials/
│       ├── profiles/
│       ├── schedule/
│       ├── student/
│       └── teacher/
└── test/                        # 26 *_test.dart files
```

- **State management:** BLoC / Cubit (`academics_bloc`, `attendance_bloc`, `auth_bloc`, `curriculum_bloc`, `exams_bloc`, `homework_bloc`, `leaves_bloc`, `materials_bloc`, `profile_bloc`).
- **Routing:** GoRouter (`mobile/lib/core/router/app_router.dart`).
- **HTTP & storage:** Dio (`dio_client.dart` + `api_endpoints.dart`) and hardware secure storage (`secure_storage_service.dart`).
- **`web-mobile/`:** Generated Flutter Web static output (`flutter build web`). **Always edit source in `mobile/`, never inside `web-mobile/`.** Served on Vercel with `web-mobile/vercel.json`:
  - `cleanUrls: true`
  - SPA rewrite `/(.*) -> /index.html`
  - `Cache-Control: public, max-age=0, must-revalidate` for `index.html`, `manifest.json`, `version.json`, favicons; `max-age=3600` for other assets.

---

## 2. Release & App Identity Metadata (No Keystore Secrets)

| Field | Live Value | Source |
| :--- | :--- | :--- |
| Package name | `mobile` | `mobile/pubspec.yaml` |
| Description | `SAMAGRA - The Complete School Platform` | `mobile/pubspec.yaml` |
| Version | `1.0.5+6` | `mobile/pubspec.yaml` |
| Android `namespace` / `applicationId` | `com.samagrya.schoolerp` | `mobile/android/app/build.gradle*` |
| iOS `PRODUCT_BUNDLE_IDENTIFIER` | `com.schoolerp.mobile` *(mismatch vs Android!)* | `mobile/ios/Runner.xcodeproj/project.pbxproj` |
| Public privacy policy URL | `/privacy` route on `web-admin` | `web-admin/src/app/privacy/page.tsx` |

*(Historical note from `PROJECT_HANDOFF.md`, removed from working tree; preserved in prior Git history: Android Play Store readiness requires keeping `mobile/android/key.properties` out of git and maintaining matching release signing config — never read or print `key.properties`.)*

---

## 3. Auth Flow & Role Coverage

- Login uses `POST /api/v1/auth/login` with Bearer JWT stored in `SecureStorageService`.
- **Roles with mobile feature modules:**
  - `STUDENT` (`features/student/`) — attendance, homework, study materials, timetable, exams/results, notices, fees/receipts, complaints/feedback, leaves, profile.
  - `TEACHER` (`features/teacher/`) — class attendance marking, rosters, homework creation/submissions, study material uploads, timetable/substitutions, leave applications, notices, exams/marks, profile.
  - `MANAGEMENT` (`features/management/`) — management dashboard, fee/student/staff/expense oversight `[UNVERIFIED exact screen parity vs web]`.
  - `ADMIN` (`features/admin/`) — mobile admin utilities `[UNVERIFIED exact screen parity vs web]`.

---

## 4. Feature-to-Backend-API Mapping

| Mobile Feature Dir | Backend API Prefix |
| :--- | :--- |
| `auth` | `/api/v1/auth/*` |
| `academics` | `/api/v1/academics/*`, `/api/v1/exams/*`, `/api/v1/marks/*` |
| `attendance` | `/api/v1/attendance/*` |
| `curriculum` | `/api/v1/curriculum/*` |
| `homework` | `/api/v1/homework/*` |
| `leaves` | `/api/v1/leaves/*` |
| `materials` | `/api/v1/materials/*` |
| `profiles` | `/api/v1/profiles/*` |
| `schedule` | `/api/v1/schedule/*` |
| `student` | `/api/v1/fees/my-*`, `/api/v1/notices/student*`, `/api/v1/support/*` |
| `teacher` | `/api/v1/notices/teacher*`, `/api/v1/homework/*`, `/api/v1/log-diary/*` `[UNVERIFIED log-diary mobile UI]` |
| `management` | `/api/v1/management/*`, `/api/v1/management-expenses/*` |
| `admin` | `/api/v1/admin/*` |

---

## 5. Test Suite Inventory (`mobile/test/` — 26 files)

- **Core/routing/auth:** `api_endpoints_test.dart`, `app_router_test.dart`, `auth_bloc_test.dart`, `login_screen_test.dart`, `profile_bloc_test.dart`
- **Academics/exams/schedule:** `academics_bloc_test.dart`, `academics_views_test.dart`, `curriculum_bloc_test.dart`, `exams_bloc_test.dart`, `exams_views_test.dart`, `schedule_test.dart`
- **Attendance/leaves:** `attendance_bloc_test.dart`, `attendance_leave_views_test.dart`, `leaves_bloc_test.dart`, `teacher_attendance_marking_view_test.dart`
- **Homework/materials:** `homework_bloc_test.dart`, `homework_materials_views_test.dart`, `materials_bloc_test.dart`, `study_materials_flow_test.dart`, `teacher_upload_options_test.dart`, `document_picker_bottom_sheet_test.dart`
- **Role views/filters:** `student_dashboard_view_test.dart`, `student_features_test.dart`, `teacher_dashboard_view_test.dart`, `teacher_roster_views_test.dart`, `date_month_filters_test.dart`

---

## 6. Known UI & Security Checks

- **"Test Accounts" hint on login screen (verified against live source):**
  - Historical report (`testing-report-2026-10-29/evidence/web-login-observation.txt`, removed from working tree; preserved in prior Git history) flagged a visible "Test Accounts" panel on `https://samagra-mobile.vercel.app/#/login`.
  - Live scan of `mobile/lib/features/auth/presentation/login_screen.dart` returned **0 matches** for `test account`, `demo account`, `quick login`, or sample password strings — **the hint has been removed from source** (rebuild/redeploy `web-mobile/` if the live site still reflects an older build `[UNVERIFIED live deployment]`).
- **Known discrepancy:** Android `applicationId` is `com.samagrya.schoolerp` while iOS `PRODUCT_BUNDLE_IDENTIFIER` is still `com.schoolerp.mobile`.
- **Known backend/mobile note:** `backend/src/modules/homework/homework.service.ts` queries `timetable_slots` (lines `28`, `65`, `301`) whereas `curriculum.service.ts` does not — if a school's teacher homework subject dropdown is empty, check `timetable_slots` allocation rows first.
