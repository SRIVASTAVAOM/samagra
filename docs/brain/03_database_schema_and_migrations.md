# 03 — Database Schema & Migrations Inventory

> **Source of truth:** `backend/src/db/migrate.ts`, `backend/src/db/seed.ts`, and all 63 SQL files under `backend/src/db/migrations/`.

---

## 1. Migration Runner (`backend/src/db/migrate.ts`)

- Tracks executed filenames in `schema_migrations (id, migration_name UNIQUE, executed_at)`.
- Wraps **all** pending SQL files in a **single PostgreSQL transaction** (`BEGIN ... COMMIT`, rolling back on any failure).
- Resolves `migrations/` across 5 candidate paths (works from both `src/` and compiled `dist/src/db/migrations/`, which `npm run build` copies via `fs.cpSync`).
- Executes files in **lexicographic (`sort()`) order** and skips any file whose exact filename already exists in `schema_migrations`.

### Known Numbering Quirks
- **Duplicate `008_` prefix (2 files both execute in alphabetical order):**
  - `008_saas_menu_config_and_leave_docs.sql`
  - `008_staff_management_homework_notifications.sql`
- **Missing `011_` prefix:** jumps directly from `010_streamline_four_roles.sql` to `012_subject_master_enhancements.sql`.
- **Total files:** **63 `.sql` files**, latest is `063_school_website.sql`.

---

## 2. `seed.ts` & `seed:prod` Behavior (Important Production Hazard!)

Both `render.yaml` and `render.samagra.yaml` currently run:
```text
npm run migrate:prod && npm run seed:prod && npm start
```
Verified behavior of `backend/src/db/seed.ts`:
- **Mostly idempotent** (`ON CONFLICT ... DO UPDATE` / `DO NOTHING`), **HOWEVER** running it on every boot in production has **side effects**:
  - Inserts/updates default `roles`, default school, academic years, wings, classes, sections.
  - **Resets password hashes and reactivates (`is_active = TRUE`)** seeded default accounts on `ON CONFLICT (identifier) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = TRUE` (line ~101).
  - Runs `UPDATE users SET is_active = FALSE` (line ~24) and `DELETE FROM user_roles` (line ~28) cleanup statements against legacy accounts.
  - Runs `UPDATE staff_assignments` (line ~178).
  - Inserts mock leaves only when `SEED_MOCK_LEAVES === 'true'`.
  - **Recommendation:** Do **not** run `seed:prod` on every production container restart once real school data is live; run migrations only on boot.

---

## 3. Complete Inventory of All 63 SQL Migrations

| File | Tables Created / Dropped |
| :--- | :--- |
| `001_initial_schema.sql` | + `schools`, `wings`, `academic_years`, `classes`, `sections`, `roles`, `users`, `user_roles`, `staff_profiles`, `student_profiles`, `staff_assignments` |
| `002_academic_master.sql` | + `subjects`, `class_subjects`, `teacher_subject_allocations` |
| `003_attendance_and_leaves.sql` | + `student_attendance_records`, `staff_attendance_records`, `staff_leaves`, `student_leaves` |
| `004_curriculum_homework_materials.sql` | + `curriculum_units`, `curriculum_topics`, `homework_assignments`, `student_homework_completions`, `academic_materials` |
| `005_examinations_and_report_cards.sql` | + `exams`, `exam_datesheets`, `exam_marks`, `exam_marks_audit`, `report_cards` *(later dropped by `035`)* |
| `006_student_dashboard_features.sql` | + `notices`, `student_fees`, `fee_receipts`, `student_complaints`, `school_feedback` |
| `007_timetable_substitutions_online_classes.sql` | + `timetable_slots`, `teacher_substitutions`, `online_class_sessions` |
| `008_saas_menu_config_and_leave_docs.sql` | Schema alter (`menu_config`, leave docs) — **duplicate 008** |
| `008_staff_management_homework_notifications.sql` | Schema alter — **duplicate 008** |
| `009_super_admin_multi_tenant.sql` | Multi-tenant school status/plan columns |
| `010_streamline_four_roles.sql` | Streamlines role model (`SUPER_ADMIN`, `ADMIN`, `TEACHER`, `STUDENT`) |
| `012_subject_master_enhancements.sql` | Alter `subjects` (**no `011_` file exists**) |
| `013_study_materials_enhancements.sql` | Alter `academic_materials` |
| `014_staff_credentials_enhancements.sql` | Alter `staff_profiles` / credentials |
| `015_reactivate_and_ensure_default_accounts.sql` | Account reactivation seed fix |
| `016_student_credentials_and_password_management.sql` | Alter `student_profiles` / password mgmt |
| `017_extended_student_profile_fields.sql` | Extended student profile columns |
| `018_student_profile_document_url.sql` | Adds document URL to student profiles |
| `019_customizable_fee_structure.sql` | + `fee_heads`, `fee_cycles`, `fee_structures`, `fee_structure_items`, `student_fee_concessions`, `transport_route_slabs` |
| `020_fee_heads_slots_and_standard_erp.sql` | + `fee_head_slots`, `transport_head_settings` |
| `021_bulletproof_fee_counter_engine.sql` | + `fee_receipt_items`, `fee_counter_shifts` |
| `022_student_leaves_review_columns.sql` | Alter `student_leaves` |
| `023_profiles_photo_url.sql` | Adds `photo_url` to profiles |
| `024_homework_submissions_and_notice_dismissals.sql` | + `notice_dismissals` |
| `025_student_photo_permissions_and_guardian.sql` | Photo permissions & guardian fields |
| `026_fee_office.sql` | + `fee_audit_logs`, `fee_periods`, `fee_heads`, `fee_structure`, `fee_categories`, `category_concession_rules`, `banks`, `fee_enrollments`, `buses`, `transport_routes`, `transport_stops`, `student_transport`, `fine_rules`, `student_fee_dues`, `student_concessions`, `cashier_shifts`, `receipt_counters`, `receipts`, `receipt_items`, `receipt_payments`, `refunds`, `payment_orders`, `sms_outbox` |
| `027_admission_enquiries.sql` | + `admission_enquiries` |
| `028_visitors.sql` | + `visitors` |
| `029_half_days.sql` | + `half_days` |
| `030_hrm_applicants.sql` | + `job_applicants`, `job_applicant_documents` |
| `031_student_admissions.sql` | + `student_documents` |
| `032_class_promotion.sql` | Promotion columns / alters |
| `033_session_master.sql` | + `session_logs` |
| `034_document_templates.sql` | + `document_assets`, `document_templates`, `document_template_versions`, `document_number_settings`, `document_counters`, `issued_documents` |
| `035_drop_old_exam_module.sql` | **DROP** `exam_marks_audit`, `exam_marks`, `report_cards`, `exam_datesheets`, `exams` |
| `036_exam_masters.sql` | + `exam_grade_scales`, `exam_groups`, `exam_group_classes`, `exam_signatures`, `exam_signature_map`, `exam_remarks` |
| `037_admin_users_menu_access.sql` | + `admin_user_profiles`, `admin_user_logs` |
| `038_session_on_transactions.sql` | Adds session FKs on financial/transaction tables |
| `039_students_into_sessions.sql` | Session-scoping student enrollments |
| `040_one_current_session.sql` | Unique partial index enforcing one current session per school |
| `041_move_test_students_to_2025.sql` | Data fix moving test students to 2025 session |
| `042_class_section_master.sql` | + `class_master_logs` |
| `043_marks_entry.sql` | + `exam_marks`, `exam_term_data`, `exam_locks`, `exam_entry_logs` |
| `044_platform_super_admin_profiles.sql` | Platform super-admin profile alter |
| `045_platform_support_tickets.sql` | + `platform_support_tickets` |
| `046_support_ticket_feedback.sql` | Feedback columns on support tickets |
| `047_school_enabled_modules.sql` | Adds `schools.enabled_modules` JSONB |
| `048_per_school_admission_number.sql` | Admission number unique per school (not global) |
| `049_student_profiles_school_id_trigger.sql` | Trigger keeping `student_profiles.school_id` consistent |
| `050_per_school_employee_code.sql` | Employee code unique per school (not global) |
| `051_log_diary.sql` | + `public.log_diary_entries` |
| `052_clear_plaintext_login_passwords.sql` | Security cleanup clearing plaintext login passwords |
| `053_add_tenant_fk_indexes_and_token_version.sql` | Tenant FK indexes + `users.token_version` |
| `054_payroll.sql` | + `salary_heads`, `staff_salary_structures`, `staff_salary_structure_items`, `payroll_months`, `payroll_lines`, `payroll_line_items`, `payroll_activity_logs` |
| `055_management_role.sql` | + `management_profiles`, `management_activity_logs` |
| `056_staff_details.sql` | Extended staff detail columns |
| `057_timetable_generation.sql` | + `timetable_gen_plans`, `timetable_gen_backups`, `timetable_gen_logs` |
| `058_exam_sitting.sql` | + `exam_sitting_rooms`, `exam_sitting_exams`, `exam_sitting_papers`, `exam_sitting_plans`, `exam_sitting_seats`, `exam_sitting_fixed`, `exam_sitting_duties`, `exam_sitting_logs` |
| `059_books_and_uniform_store.sql` | + `store_book_sets`, `store_book_items`, `store_uniform_items`, `store_uniform_variants`, `store_receipt_counters`, `store_sales`, `store_sale_items`, `store_payments`, `store_audit_logs` |
| `060_daily_expense.sql` | + `expense_heads`, `expenses`, `expense_logs`, `expense_popup_seen` |
| `061_activities.sql` | + `school_activities`, `activity_classes`, `activity_photos` |
| `062_old_receipt_number.sql` | Adds legacy/old receipt number column |
| `063_school_website.sql` | Adds `schools.website_url` |

---

## 4. Tables Grouped by Domain

- **Schools, Tenants & Modules:** `schools` (with `status`, `menu_config`, `branding_config`, `enabled_modules`, `website_url`), `academic_years`, `session_logs`, `schema_migrations`.
- **Users, Auth, RBAC & Wings:** `roles`, `users` (with `is_active`, `token_version`), `user_roles`, `admin_user_profiles` (`full_access`, `menu_access`), `admin_user_logs`, `management_profiles`, `management_activity_logs`, `wings`.
- **Students, Staff & Bulk Import:** `student_profiles` (with `school_id` trigger `049`), `student_documents`, `staff_profiles`, `staff_assignments`.
- **Admissions & Front Desk:** `admission_enquiries`, `visitors`, `half_days`, `job_applicants`, `job_applicant_documents`.
- **Fees, Receipts, Store, Expenses & Payroll:**
  - Legacy/early fee tables (`006`, `019–021`): `student_fees`, `fee_receipts`, `fee_receipt_items`, `fee_counter_shifts`, `fee_cycles`, `fee_structures`, `fee_structure_items`, `fee_head_slots`, `student_fee_concessions`, `transport_route_slabs`, `transport_head_settings`.
  - Fee office engine (`026`): `fee_audit_logs`, `fee_periods`, `fee_heads`, `fee_structure`, `fee_categories`, `category_concession_rules`, `banks`, `fee_enrollments`, `buses`, `transport_routes`, `transport_stops`, `student_transport`, `fine_rules`, `student_fee_dues`, `student_concessions`, `cashier_shifts`, `receipt_counters`, `receipts`, `receipt_items`, `receipt_payments`, `refunds`, `payment_orders`, `sms_outbox`.
  - Store (`059`): `store_book_sets`, `store_book_items`, `store_uniform_items`, `store_uniform_variants`, `store_receipt_counters`, `store_sales`, `store_sale_items`, `store_payments`, `store_audit_logs`.
  - Daily Expense (`060`): `expense_heads`, `expenses`, `expense_logs`, `expense_popup_seen`.
  - Payroll (`054`): `salary_heads`, `staff_salary_structures`, `staff_salary_structure_items`, `payroll_months`, `payroll_lines`, `payroll_line_items`, `payroll_activity_logs`.
- **Academics, Homework, Timetable & Exams:** `classes`, `sections`, `class_master_logs`, `subjects`, `class_subjects`, `teacher_subject_allocations`, `curriculum_units`, `curriculum_topics`, `homework_assignments`, `student_homework_completions`, `academic_materials`, `timetable_slots`, `teacher_substitutions`, `online_class_sessions`, `timetable_gen_plans`, `timetable_gen_backups`, `timetable_gen_logs`, `exam_grade_scales`, `exam_groups`, `exam_group_classes`, `exam_signatures`, `exam_signature_map`, `exam_remarks`, `exam_marks`, `exam_term_data`, `exam_locks`, `exam_entry_logs`, `exam_sitting_rooms`, `exam_sitting_exams`, `exam_sitting_papers`, `exam_sitting_plans`, `exam_sitting_seats`, `exam_sitting_fixed`, `exam_sitting_duties`, `exam_sitting_logs`.
- **Attendance, Leaves, Notices & Log Diary:** `student_attendance_records`, `staff_attendance_records`, `staff_leaves`, `student_leaves`, `notices`, `notice_dismissals`, `public.log_diary_entries`.
- **Activities & Website:** `school_activities`, `activity_classes`, `activity_photos` (with `on_website`).
- **Documents, Support & Feedback:** `document_assets`, `document_templates`, `document_template_versions`, `document_number_settings`, `document_counters`, `issued_documents`, `platform_support_tickets`, `student_complaints`, `school_feedback`.

---

## 5. Destructive-Delete Hazard Tables

- `schools` — root tenant table with `ON DELETE CASCADE` across almost every domain table. **Never hard-delete a live school**; set `status = 'SUSPENDED'` or `'INACTIVE'`.
- `users`, `student_profiles`, `staff_profiles` — parent records for attendance, leaves, receipts, marks, store sales, payroll lines, and audit logs. **Use soft-deactivation (`is_active = FALSE`)**.
- `academic_years` — enforced to one current session per school (`040_one_current_session.sql`); deleting drops or orphans session-bound transactions.
- `classes` / `sections` — referenced by enrollments, attendance, timetable, exams, and store sets. Prefer status toggling via `/class-master`.
- `receipts`, `receipt_items`, `receipt_payments`, `store_sales`, `expenses`, `payroll_months`, `issued_documents` — financial/legal records; use cancellation/refund/unlock workflows (never `DELETE`).
- **Old exam module mismatch:** Migration `035_drop_old_exam_module.sql` dropped `exams`, `exam_datesheets`, `exam_marks_audit`, `report_cards`, and the old `exam_marks`. The legacy `backend/src/modules/exams/` router is still mounted in `app.ts` — use `exam_setup` + `marks_entry` instead.
