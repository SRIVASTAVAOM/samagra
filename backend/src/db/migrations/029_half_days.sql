-- =====================================================================
-- 029: Front Desk — Half day gate passes
--
-- One row per half-day exit, for a student or a staff member. Each row is
-- a printable gate pass (GP-2026-0001, per school and year) with a space
-- for the approving signatory. Students record who picked them up.
-- Names and class/designation are copied at the time of the pass so the
-- printed record stays the same even if the profile changes later.
-- =====================================================================

CREATE TABLE IF NOT EXISTS half_days (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id          UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  pass_no            VARCHAR(20) NOT NULL,

  person_type        VARCHAR(10) NOT NULL CHECK (person_type IN ('STUDENT', 'STAFF')),
  student_id         UUID REFERENCES student_profiles(id) ON DELETE SET NULL,
  staff_id           UUID REFERENCES staff_profiles(id) ON DELETE SET NULL,
  person_name        VARCHAR(120) NOT NULL,
  ref_no             VARCHAR(40),          -- admission no. or employee code
  class_or_designation VARCHAR(80),        -- "Class 5 - A" or "PGT Maths"

  reason             VARCHAR(300) NOT NULL,
  leave_at           TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  return_time        VARCHAR(40),          -- staff: "Not returning" or a time

  picked_by_name     VARCHAR(120),         -- students only
  picked_by_relation VARCHAR(40),
  picked_by_mobile   VARCHAR(15),

  approved_by        VARCHAR(120),
  remarks            TEXT,

  created_by         UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at         TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (school_id, pass_no)
);

CREATE INDEX IF NOT EXISTS idx_half_days_school_leave ON half_days (school_id, leave_at DESC);
