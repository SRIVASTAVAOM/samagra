-- =====================================================================
-- 043: Marks Entry
--
-- * exam_marks       one row per student, test and scholastic subject that has
--                    a value: marks (whole or .5) or AB (absent). A blank cell
--                    has no row.
-- * exam_term_data   per student and term: attendance (manual terms), remark
--                    and co-scholastic grades ({subject_key: grade})
-- * exam_locks       a class + test locked by the admin: nobody else can change
--                    its marks until unlocked
-- * exam_entry_logs  who changed what and when (marks, term data, lock, import)
--
-- Test, term and subject keys come from the class group's structure
-- (exam_groups.structure); they never change once marks exist.
-- =====================================================================

CREATE TABLE IF NOT EXISTS exam_marks (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id    UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_id   UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  group_id     BIGINT NOT NULL REFERENCES exam_groups(id) ON DELETE RESTRICT,
  class_id     UUID NOT NULL REFERENCES classes(id),
  section_id   UUID REFERENCES sections(id),
  student_id   UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  term_key     VARCHAR(40) NOT NULL,
  test_key     VARCHAR(40) NOT NULL,
  subject_key  VARCHAR(40) NOT NULL,
  marks        NUMERIC(6,1),
  is_absent    BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT exam_marks_value CHECK (
    (is_absent AND marks IS NULL) OR
    (NOT is_absent AND marks IS NOT NULL AND marks >= 0 AND marks * 2 = trunc(marks * 2))
  ),
  CONSTRAINT exam_marks_one UNIQUE (session_id, student_id, test_key, subject_key)
);
CREATE INDEX IF NOT EXISTS ix_exam_marks_sheet ON exam_marks (session_id, class_id, test_key);
CREATE INDEX IF NOT EXISTS ix_exam_marks_group ON exam_marks (group_id);

CREATE TABLE IF NOT EXISTS exam_term_data (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id     UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_id    UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  group_id      BIGINT NOT NULL REFERENCES exam_groups(id) ON DELETE RESTRICT,
  class_id      UUID NOT NULL REFERENCES classes(id),
  section_id    UUID REFERENCES sections(id),
  student_id    UUID NOT NULL REFERENCES student_profiles(id) ON DELETE CASCADE,
  term_key      VARCHAR(40) NOT NULL,
  days_present  NUMERIC(5,1),
  working_days  NUMERIC(5,1),
  remark        TEXT,
  grades        JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT exam_term_data_days CHECK (
    (days_present IS NULL OR days_present >= 0) AND (working_days IS NULL OR working_days > 0)
    AND (days_present IS NULL OR working_days IS NULL OR days_present <= working_days)
  ),
  CONSTRAINT exam_term_data_one UNIQUE (session_id, student_id, term_key)
);
CREATE INDEX IF NOT EXISTS ix_exam_term_data_sheet ON exam_term_data (session_id, class_id, term_key);
CREATE INDEX IF NOT EXISTS ix_exam_term_data_group ON exam_term_data (group_id);

CREATE TABLE IF NOT EXISTS exam_locks (
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_id  UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  class_id    UUID NOT NULL REFERENCES classes(id),
  test_key    VARCHAR(40) NOT NULL,
  locked_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  locked_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, class_id, test_key)
);

CREATE TABLE IF NOT EXISTS exam_entry_logs (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id   UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  session_id  UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
  class_id    UUID REFERENCES classes(id),
  section_id  UUID REFERENCES sections(id),
  action      VARCHAR(20) NOT NULL,
  message     TEXT NOT NULL,
  changed_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_exam_entry_logs ON exam_entry_logs (session_id, class_id, changed_at DESC);
