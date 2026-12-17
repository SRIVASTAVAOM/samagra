-- Migration 053: Add token_version revocation column and multi-tenant / FK composite indexes
--
-- NOTE ON LOCKING:
-- backend/src/db/migrate.ts executes each migration inside a single BEGIN...COMMIT transaction block,
-- so PostgreSQL prohibits CREATE INDEX CONCURRENTLY here. CREATE INDEX acquires a SHARE lock
-- (concurrent reads proceed; concurrent writes wait briefly while the index builds).
-- Schedule production deployment during a low-traffic maintenance window if tables are large.

-- 1. Session/JWT revocation support on users
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;

-- 2. Staff & Leaves indexes
CREATE INDEX IF NOT EXISTS idx_staff_assignments_class_sec
  ON staff_assignments(class_id, section_id);

CREATE INDEX IF NOT EXISTS idx_staff_leaves_school_status
  ON staff_leaves(school_id, status);

CREATE INDEX IF NOT EXISTS idx_staff_leaves_school_staff
  ON staff_leaves(school_id, staff_id);

-- 3. Attendance tenant-leading composite indexes
CREATE INDEX IF NOT EXISTS idx_student_attendance_school_date_cls_sec
  ON student_attendance_records(school_id, attendance_date, class_id, section_id);

CREATE INDEX IF NOT EXISTS idx_student_attendance_school_student_date
  ON student_attendance_records(school_id, student_id, attendance_date);

CREATE INDEX IF NOT EXISTS idx_staff_attendance_school_date
  ON staff_attendance_records(school_id, attendance_date);

CREATE INDEX IF NOT EXISTS idx_staff_attendance_school_staff_date
  ON staff_attendance_records(school_id, staff_id, attendance_date);

-- 4. Academics: curriculum, homework, materials
CREATE INDEX IF NOT EXISTS idx_curriculum_units_school_cls_subj_yr
  ON curriculum_units(school_id, class_id, subject_id, academic_year_id);

CREATE INDEX IF NOT EXISTS idx_homework_school_cls_sec_date
  ON homework_assignments(school_id, class_id, section_id, assigned_date);

CREATE INDEX IF NOT EXISTS idx_academic_materials_school_cls_subj
  ON academic_materials(school_id, class_id, subject_id);

CREATE INDEX IF NOT EXISTS idx_academic_materials_school_created
  ON academic_materials(school_id, created_at DESC);

-- 5. Student & Issued Documents
CREATE INDEX IF NOT EXISTS idx_student_documents_school_student
  ON student_documents(school_id, student_id);

CREATE INDEX IF NOT EXISTS idx_issued_documents_school_session
  ON issued_documents(school_id, session_id);

CREATE INDEX IF NOT EXISTS idx_issued_documents_enrollment
  ON issued_documents(enrollment_id);

-- 6. Exam setup & Marks Entry tenant-leading indexes
CREATE INDEX IF NOT EXISTS idx_exam_signature_map_school_class
  ON exam_signature_map(school_id, class_id);

CREATE INDEX IF NOT EXISTS idx_exam_marks_school_sess_cls_key
  ON exam_marks(school_id, session_id, class_id, test_key);

CREATE INDEX IF NOT EXISTS idx_exam_marks_school_student_sess
  ON exam_marks(school_id, student_id, session_id);

CREATE INDEX IF NOT EXISTS idx_exam_term_data_school_sess_cls_term
  ON exam_term_data(school_id, session_id, class_id, term_key);

CREATE INDEX IF NOT EXISTS idx_exam_term_data_school_student_sess
  ON exam_term_data(school_id, student_id, session_id);

CREATE INDEX IF NOT EXISTS idx_exam_locks_school_sess_cls
  ON exam_locks(school_id, session_id, class_id);

CREATE INDEX IF NOT EXISTS idx_exam_entry_logs_school_sess_cls_changed
  ON exam_entry_logs(school_id, session_id, class_id, changed_at DESC);
